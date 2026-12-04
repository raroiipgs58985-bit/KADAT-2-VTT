/**
 * Table of power modes for the workshop card (author, 2026-12-04): the modes of the current
 * build (weapon + attachments + pattern) exactly as the VTT computes them (`powerModes`,
 * `applyPowerMode`), only the parameters that differ between the modes, the sources, and the
 * gaps of the canon — nothing is invented or unified.
 *
 * Sources: «Свойства оружия» row 70 (РМ) and row 71 (РМП); «Дополнения к оружию» rows 18–19
 * («Маг-ускорение»); pattern rows of «Лаз»/«Плазма» that change the modes (`PATTERN_RULES`).
 */
import type { ArsenalDataset, ArsenalWeapon } from './arsenal.js';
import { applyPowerMode, attachmentRow, PATTERN_RULES, powerModes } from './weapon-mods.js';
import { MAG, MAG_OFF, magCost, magShots, magSources, type MagSource } from './mag-power.js';

export interface PowerModeRow {
  readonly name: string;
  /** Charges per shot relative to the weapon's own shot (×1 — as in the profile). */
  readonly ammo: number;
  readonly range: string;
  readonly rof: string;
  readonly damage: string;
  readonly penetration: string;
  /** Traits gained (+) or lost (−) against the mode without changes. */
  readonly traits: readonly string[];
}
export type PowerModeColumn = 'range' | 'rof' | 'damage' | 'penetration' | 'ammo' | 'traits';
export interface PowerModeTable {
  readonly rows: readonly PowerModeRow[];
  /** The build's profile without a mode, when none of the modes equals it; else null. */
  readonly reference: PowerModeRow | null;
  /** Columns whose values differ between the modes; the rest is the same as the profile. */
  readonly columns: readonly PowerModeColumn[];
  /** Where the modes come from, with the rows of the source. */
  readonly sources: readonly string[];
  /** Modes of the bare weapon (no pattern, no attachments) when the build changes them. */
  readonly baseModes: readonly string[] | null;
  /** What the canon leaves open or what the calculation does not follow yet, with rows. */
  readonly gaps: readonly string[];
  /** Values of the item's own profile that override the general rule, with rows. */
  readonly notes: readonly string[];
  /** «Маг-ускорение» power (author's ruling); null — not this module. */
  readonly mag: MagPower | null;
}

const dash = (v: number | null) => (v === null ? '-' : String(v));
const rofText = (w: ArsenalWeapon) =>
  w.rof ? `${dash(w.rof.single)}/${dash(w.rof.short)}/${dash(w.rof.long)}` : '—';
const fmt = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',');

/** Profile values that override the general rule for this item (resolved, shown as a note). */
function notesFor(w: ArsenalWeapon): string[] {
  const raw = w.properties.find((p) => /^РМП?\s*\(Макс:/.test(p.raw))?.raw;
  return raw
    ? [
        `Профиль предмета (${w.sheet}, строка ${w.source.row}): «${raw}» — важнее общего правила (решение автора): р/о максимального режима взят из профиля, остальное — по общему РМП (Свойства оружия, строка 71).`,
      ]
    : [];
}
/** Gaps of the canon for a weapon, by the rows of the source (shown, never filled in). */
function gapsFor(w: ArsenalWeapon, pattern: string | null): string[] {
  const out: string[] = [];
  if (w.sheet === 'Лаз' && /хот-?шот/i.test(w.name))
    out.push(
      `Хот-шот (Лаз, строка ${w.source.row}): отдельной ячейки нет (решение автора). Возможны силовой ранец («Силовой блок», Лаз, строка 59: 250 зарядов для хот-шота), малый силовой ранец (строка 58: «30 зарядов для хэл оружия») или стандартная батарея (строка 56). Какой источник у какого паттерна, не подтверждено; таблица его не назначает. Расход — множитель к «Заряду» профиля.`,
    );
  if (pattern === 'Плазма:Солнечная ярость Марса')
    out.push(
      '«Солнечная ярость Марса» (Плазма, строка 20): «РМП +2к10 урон» — расчёт читает как +1к10 сверх максимального режима РМП (итого +2к10); другое прочтение не подтверждено.',
    );
  return out;
}

export interface MagPower {
  /** Charges of the source per shot (per round in a burst): 12 (П/ОС) or 20 (ТО/СТ). */
  readonly cost: number;
  /** The connected source; null — none, the modes cannot be used (only «Выкл.»). */
  readonly source: (MagSource & { readonly shots: number; readonly rest: number }) | null;
  /** Every allowed source with its shots at this cost. */
  readonly sources: readonly (MagSource & { readonly shots: number; readonly rest: number })[];
}

export function powerModeTable(
  dataset: Pick<
    ArsenalDataset,
    'properties' | 'attachments' | 'armourTraits' | 'patterns' | 'ammunition' | 'weapons'
  >,
  base: ArsenalWeapon,
  built: ArsenalWeapon,
  mods: readonly string[] = [],
  pattern: string | null = null,
  /** «Маг-ускорение»: the build without it (the «Выкл.» row) and the connected source. */
  options: { readonly off?: ArsenalWeapon; readonly magSource?: string | null } = {},
): PowerModeTable | null {
  const modes = powerModes(base, mods, pattern);
  if (!modes.length) return null;
  const weapons = modes.map((m) => (m.ops.length ? applyPowerMode(dataset, built, m) : built));
  const plain = weapons[modes.findIndex((m) => !m.ops.length)] ?? built;
  const traitsOf = (w: ArsenalWeapon) => w.properties.map((p) => p.raw);
  const was = traitsOf(plain);
  const rowOf = (name: string, ammo: number, w: ArsenalWeapon): PowerModeRow => {
    const now = traitsOf(w);
    return {
      name,
      ammo,
      range: w.range?.meters != null ? `${fmt(w.range.meters)} м` : (w.range?.text ?? '—'),
      rof: rofText(w),
      damage: w.damageText,
      penetration: w.penetration === null ? '—' : String(w.penetration),
      traits: [
        ...now.filter((t) => !was.includes(t)).map((t) => `+${t}`),
        ...was.filter((t) => !now.includes(t)).map((t) => `−${t}`),
      ],
    };
  };
  const rows = modes.map((m, i) => rowOf(m.name, m.ammo, weapons[i]!));
  // No mode equals the profile (e.g. «Люций»: only the maximal one): the profile is shown as
  // the reference row, so the change of the only mode stays visible.
  // «Маг-ускорение»: the reference is «Выкл.» — the build without the module (author).
  const isMag = mods.includes(MAG);
  const reference =
    isMag && options.off
      ? rowOf(MAG_OFF, 1, options.off)
      : modes.some((m) => !m.ops.length)
        ? null
        : rowOf('Профиль', 1, built);
  const all = reference ? [reference, ...rows] : rows;
  const cols: PowerModeColumn[] = ['range', 'rof', 'damage', 'penetration', 'ammo'];
  const columns = cols.filter((c) => new Set(all.map((r) => String(r[c]))).size > 1);
  if (rows.some((r) => r.traits.length)) columns.push('traits');

  const sources: string[] = [];
  const notes = notesFor(base);
  const mag = mods.includes('Маг-ускорение');
  if (mag) {
    const row = attachmentRow(dataset, 'Маг-ускорение', base);
    sources.push(`«Маг-ускорение» — Дополнения к оружию, строка ${row?.source.row ?? '?'}`);
    // The part of the row outside the modes acts all the time; the build already has it.
    const always = row?.effect
      .split(/Режимы мощности:/)[0]
      ?.trim()
      .replace(/[.,]$/, '');
    if (always)
      notes.push(
        `Постоянно, вне режимов («Маг-ускорение», строка ${row!.source.row}): «${always}» — уже в итоговом профиле.`,
      );
  } else {
    const prop = base.properties.some((p) => p.property === 'Регулировка мощности плазмы')
      ? 'Регулировка мощности плазмы'
      : 'Регулировка мощности';
    const src = dataset.properties.find((p) => p.name === prop)?.source;
    const row = src && 'row' in src ? src.row : undefined;
    sources.push(`«${prop}» — Свойства оружия, строка ${row ?? '?'}`);
    if (prop === 'Регулировка мощности') sources.push('штатный режим — минимальный (там же)');
  }
  if (pattern && PATTERN_RULES[pattern]?.modes) {
    const p = dataset.patterns.find((x) => `${x.sheet}:${x.name}` === pattern);
    sources.push(
      `паттерн «${p?.name ?? pattern}» — ${p?.sheet ?? ''}, строка ${p?.source.row ?? '?'}`,
    );
  }
  let magPower: MagPower | null = null;
  if (isMag) {
    const cost = magCost(base);
    const withShots = (x: MagSource) => ({ ...x, ...magShots(x.capacity, cost) });
    const all = magSources(dataset).map(withShots);
    magPower = {
      cost,
      source: all.find((x) => x.id === options.magSource) ?? null,
      sources: all,
    };
  }
  const bare = powerModes(base, [], null).map((m) => `${m.name} ×${fmt(m.ammo)}`);
  const now = modes.map((m) => `${m.name} ×${fmt(m.ammo)}`);
  return {
    rows,
    reference,
    columns,
    sources,
    baseModes: bare.join('|') === now.join('|') ? null : bare,
    gaps: gapsFor(base, pattern),
    notes,
    mag: magPower,
  };
}
