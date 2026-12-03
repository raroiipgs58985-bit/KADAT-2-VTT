/**
 * Import of the Arsenal sheets «Инструменты и снаряжение», «Химия» and «Аугметика» (ADR 0002:
 * source snapshot → import/validation → dataset). Pure: no file system, no Excel.
 *
 * Values are taken as written. Rarity keeps its source text; a number is read only when the
 * cell holds a plain number. An empty or text rarity («Редкость вещества (яда, токсина) +1»)
 * stays `null` and is reported — never guessed. No game effects are read from the text.
 */
import type { Cell, SourceRef } from './arsenal.js';

export const GEAR_SHEETS = ['Инструменты и снаряжение', 'Химия', 'Аугметика'] as const;
export type GearSheet = (typeof GEAR_SHEETS)[number];

export interface GearSnapshot {
  readonly source: {
    readonly file: string;
    readonly sha256: string;
    readonly extracted: string;
    readonly method: string;
    readonly sheets: readonly string[];
  };
  readonly sheets: Readonly<Record<string, readonly (readonly Cell[])[]>>;
}

export interface GearItem {
  readonly id: string;
  /** For a nameless variant row: the name of the item above it (the parent position). */
  readonly name: string;
  readonly sheet: GearSheet;
  /** The section heading above the item («Анальгетики», «Внутренние органы» …). */
  readonly group: string | null;
  /**
   * 1-based number of the variant inside its parent position: a nameless row under a named one
   * (Инфо-планшет rows 30–32) is a variant with its own properties, mass and rarity. Null when
   * the position has one row only.
   */
  readonly variant: number | null;
  readonly description: string;
  /** Every other column as written, by its header («Свойства», «Эффект», «Хорошее» …). */
  readonly fields: Readonly<Record<string, string>>;
  readonly mass: { readonly kg: number | null; readonly text: string } | null;
  /** Rarity as written; `value` only for a plain number (−3 … 6), otherwise null. */
  readonly rarity: { readonly value: number | null; readonly text: string };
  readonly source: SourceRef;
}

export interface GearIssue {
  readonly sheet: string;
  readonly row: number;
  readonly message: string;
}

export interface GearDataset {
  readonly format: 'kadat-arsenal-gear';
  readonly version: 1;
  readonly source: GearSnapshot['source'];
  readonly items: readonly GearItem[];
  readonly issues: readonly GearIssue[];
}

const str = (c: Cell | undefined) => (c === undefined ? '' : String(c)).replace(/\s+/g, ' ').trim();

/** «2.0», «-1», «0» → number; anything else (empty, «-», text) → null. */
export function parseRarity(text: string): number | null {
  const t = text.trim();
  if (!/^-?\d+(?:[.,]0+)?$/.test(t)) return null;
  return Number(t.replace(',', '.'));
}

/** Mass by the column header: «Масса, кг» → kg; «Масса, грамм» → kg / 1000; «15 кг» as written. */
export function parseGearMass(text: string, header: string): number | null {
  const t = text.trim().replace(',', '.');
  let m = /^(\d+(?:\.\d+)?)$/.exec(t);
  if (m) return /грамм/i.test(header) ? Number(m[1]) / 1000 : Number(m[1]);
  m = /^(\d+(?:\.\d+)?)\s*(кг|т|г)\.?$/i.exec(t);
  if (!m) return null;
  const v = Number(m[1]);
  const unit = m[2]!.toLowerCase();
  return unit === 'т' ? v * 1000 : unit === 'г' ? v / 1000 : v;
}

interface Columns {
  readonly name: number;
  readonly description: number;
  readonly rarity: number;
  readonly mass: number | null;
  readonly massHeader: string;
  readonly others: readonly { readonly index: number; readonly header: string }[];
}

/** A header row: «Название»/«Аугметика»/«Комплекс имплантов» … with «Редкость» further right. */
function headerColumns(row: readonly Cell[]): Columns | null {
  const cells = row.map((c) => str(c));
  const rarity = cells.findIndex((c) => /^Редкость$/i.test(c));
  const description = cells.findIndex((c) => /^Описание$/i.test(c));
  if (rarity < 0 || description < 0 || !cells[0]) return null;
  const mass = cells.findIndex((c) => /^Масса/i.test(c));
  const others = cells
    .map((header, index) => ({ index, header }))
    .filter(
      ({ index, header }) =>
        header && index !== 0 && index !== description && index !== rarity && index !== mass,
    );
  return {
    name: 0,
    description,
    rarity,
    mass: mass < 0 ? null : mass,
    massHeader: mass < 0 ? '' : cells[mass]!,
    others,
  };
}

/** Empty, dots-only or one-letter alphabet placeholders («У», «Ц» with «.» beside them). */
function placeholder(cells: readonly string[]): boolean {
  const filled = cells.filter(Boolean);
  if (!filled.length) return true;
  if (filled.every((c) => /^\.+$/.test(c))) return true;
  return /^[А-ЯЁ]$/.test(cells[0] ?? '') && filled.slice(1).every((c) => /^\.+$/.test(c));
}

const slug = (s: string) =>
  s
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export function importGear(snapshot: GearSnapshot): GearDataset {
  const items: GearItem[] = [];
  const issues: GearIssue[] = [];
  for (const sheet of GEAR_SHEETS) {
    const rows = snapshot.sheets[sheet];
    if (!rows) {
      issues.push({ sheet, row: 0, message: 'Лист отсутствует в снимке' });
      continue;
    }
    let cols: Columns | null = null;
    let group: string | null = null;
    /** The last named item: parent of the nameless variant rows below it. */
    let parent: { name: string; first: GearItem; count: number } | null = null;
    /** The last item read (mutable until the sheet is done): continuation lines go there. */
    let last: { fields: Record<string, string> } | null = null;
    rows.forEach((row, i) => {
      const r = i + 1;
      const cells = row.map((c) => str(c));
      const header = headerColumns(row);
      if (header) {
        cols = header;
        parent = null;
        return;
      }
      if (placeholder(cells)) return;
      const onlyFirst = cells[0] && cells.slice(1).every((c) => !c);
      if (onlyFirst) {
        // A section heading (short) or its explanation (long text): not an item.
        if (cells[0]!.length <= 60) group = cells[0]!;
        parent = null;
        return;
      }
      if (!cols) return;
      const c: Columns = cols;
      const rarityText = cells[c.rarity] ?? '';
      const named = Boolean(cells[c.name]);
      if (!named && !parent) {
        issues.push({ sheet, row: r, message: 'Строка без названия и без позиции выше' });
        return;
      }
      if (!named && !rarityText) {
        // A continuation line of the item above (options «1) Прислуга …»): not a variant —
        // its text is added to the same column of that item.
        for (const { index, header: h } of c.others)
          if (cells[index])
            last!.fields[h] = [last!.fields[h], cells[index]].filter(Boolean).join('\n');
        return;
      }
      const fields: Record<string, string> = {};
      for (const { index, header: h } of c.others) if (cells[index]) fields[h] = cells[index]!;
      const massText = c.mass === null ? '' : (cells[c.mass] ?? '');
      const rarityValue = parseRarity(rarityText);
      if (rarityValue === null)
        issues.push({
          sheet,
          row: r,
          message: rarityText
            ? `Редкость не числом: «${rarityText}» — не выбирается по числовому потолку`
            : 'Редкость не указана — не выбирается по числовому потолку',
        });
      const name = named ? cells[c.name]! : parent!.name;
      if (!named) parent!.count += 1;
      const variant = named ? null : parent!.count;
      const item: GearItem = {
        id: `${slug(sheet)}:${slug(name)}${variant ? `:${variant}` : ''}`,
        name,
        sheet,
        group,
        variant,
        description: named ? (cells[c.description] ?? '') : parent!.first.description,
        fields,
        mass:
          c.mass === null ? null : { kg: parseGearMass(massText, c.massHeader), text: massText },
        rarity: { value: rarityValue, text: rarityText },
        source: { sheet, row: r },
      };
      items.push(item);
      last = { fields };
      if (named) parent = { name, first: item, count: 1 };
    });
  }
  // A position with variants: its first row is variant 1.
  const withVariants = new Set(items.filter((i) => i.variant).map((i) => `${i.sheet}:${i.name}`));
  const result = items.map((i) =>
    i.variant === null && withVariants.has(`${i.sheet}:${i.name}`)
      ? { ...i, id: `${i.id}:1`, variant: 1 }
      : i,
  );
  const ids = new Set<string>();
  for (const i of result) {
    if (ids.has(i.id))
      issues.push({ sheet: i.sheet, row: i.source.row, message: `Повтор id «${i.id}»` });
    ids.add(i.id);
  }
  return {
    format: 'kadat-arsenal-gear',
    version: 1,
    source: snapshot.source,
    items: result,
    issues,
  };
}
