/**
 * Items a starting-kit group may offer: every position of the Arsenal that is an item of its own
 * (author decision 2026-12-03: a group without a category takes any fitting Arsenal item,
 * weapons and armour included). Patterns are not items (they change a base weapon) and are
 * left out. Values are taken as written; a rarity that is not a plain number stays null (such
 * an item cannot be picked by a numeric ceiling) and a mass without a known unit keeps only its
 * text. Pure: no file system, no UI.
 */
import type { ArsenalDataset } from './arsenal.js';
import { parseRarity, type GearDataset } from './gear.js';
import type { KitCandidate } from './starting-kit.js';
import { ammunitionId, type Quality } from './weapon-mods.js';

export type KitItemKind = 'weapon' | 'armour' | 'field' | 'attachment' | 'ammunition' | 'gear';

export interface KitCatalogItem extends KitCandidate {
  readonly kind: KitItemKind;
  readonly group: string | null;
  /** Mass in kg when the source gives a number with a known unit; null otherwise. */
  readonly massKg: number | null;
  /** Mass as written (empty when the source has none). */
  readonly massText: string;
}

/** «0,5 кг» / «200 г» / «1 т» → kg; a bare number or any other text → null (unit unknown). */
function massWithUnit(text: string): number | null {
  const m = /^(\d+(?:[.,]\d+)?)\s*(кг|г|т)\.?$/i.exec(text.trim());
  if (!m) return null;
  const v = Number(m[1]!.replace(',', '.'));
  const unit = m[2]!.toLowerCase();
  return unit === 'т' ? v * 1000 : unit === 'г' ? v / 1000 : v;
}

export const ATTACHMENTS_SHEET = 'Дополнения к оружию';
export const FIELDS_SHEET = 'Силовые поля';

/** All items of the Arsenal and of «Инструменты и снаряжение» / «Химия» / «Аугметика». */
export function kitCatalog(arsenal: ArsenalDataset, gear: GearDataset): KitCatalogItem[] {
  const out: KitCatalogItem[] = [];
  for (const w of arsenal.weapons)
    out.push({
      id: w.id,
      kind: 'weapon',
      name: w.name,
      sheet: w.sheet,
      group: w.group,
      rarity: w.rarity,
      massKg: w.mass.kg,
      massText: w.mass.text,
    });
  for (const a of arsenal.armour)
    out.push({
      id: a.id,
      kind: 'armour',
      name: a.name,
      sheet: a.sheet,
      group: a.group ?? null,
      rarity: parseRarity(a.rarity ?? ''),
      massKg: a.mass.kg,
      massText: a.mass.text,
    });
  for (const f of arsenal.fields)
    out.push({
      id: f.id,
      kind: 'field',
      name: f.name,
      sheet: FIELDS_SHEET,
      group: null,
      rarity: parseRarity(f.rarity ?? ''),
      massKg: f.mass.kg,
      massText: f.mass.text,
    });
  for (const x of arsenal.attachments)
    out.push({
      id: `${ATTACHMENTS_SHEET}:${x.weaponType}:${x.name}`,
      kind: 'attachment',
      name: x.name,
      sheet: ATTACHMENTS_SHEET,
      group: x.weaponType,
      rarity: x.rarity,
      massKg: massWithUnit(x.mass ?? ''),
      massText: x.mass ?? '',
    });
  for (const x of arsenal.ammunition)
    out.push({
      id: ammunitionId(x),
      kind: 'ammunition',
      name: x.name,
      sheet: x.sheet,
      group: x.kind === 'battery' ? 'Батареи' : 'Снаряды',
      rarity: x.rarity,
      massKg: massWithUnit(x.mass ?? ''),
      massText: x.mass ?? '',
    });
  for (const g of gear.items)
    out.push({
      id: g.id,
      kind: 'gear',
      name: g.variant ? `${g.name} (вариант ${g.variant})` : g.name,
      sheet: g.sheet,
      group: g.group,
      rarity: g.rarity.value,
      massKg: g.mass?.kg ?? null,
      massText: g.mass?.text ?? '',
    });
  return out;
}

const norm = (s: string) =>
  s.replace(/\s+/g, ' ').trim().toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
const QUALITY_WORDS: Record<string, Quality> = {
  низкого: 'Низкое',
  обычного: 'Обычное',
  хорошего: 'Хорошее',
  лучшего: 'Лучшее',
};

export interface NamedKitItem {
  /** The named item as written in the line. */
  readonly text: string;
  /** Name without a trailing «… качества». */
  readonly name: string;
  /** Quality written after the name («Пустотная броня Родичей обычного качества»); else null. */
  readonly quality: Quality | null;
  /** The one catalog item whose name equals `name`; null — none or more than one (not guessed). */
  readonly item: KitCatalogItem | null;
}

/** A named item of a kit line matched to the catalog by its exact name (case, spaces, ё aside). */
export function resolveNamedItem(catalog: readonly KitCatalogItem[], text: string): NamedKitItem {
  const m = /^(.*?)\s+(низкого|обычного|хорошего|лучшего)\s+качества$/i.exec(text.trim());
  const name = (m ? m[1]! : text).trim();
  const quality = m ? QUALITY_WORDS[m[2]!.toLowerCase()]! : null;
  const hits = catalog.filter((c) => norm(c.name) === norm(name));
  return { text, name, quality, item: hits.length === 1 ? hits[0]! : null };
}
