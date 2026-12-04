/**
 * Power of «Маг-ускорение» (Дополнения к оружию, rows 18–19), by the author's ruling of
 * 2026-12-04 for this module only:
 * - its own power source — one of the existing lasgun batteries or power packs (Лаз, rows
 *   55–61 without «Вспышка» and «Бласт-модуль»), with the capacity it has for a lasgun;
 * - a full standard lasgun battery (60, Лаз row 56) gives 5 shots of the П/ОС version and 3 of
 *   the ТО/СТ version: 12 or 20 charges of that source per shot, in a burst per round, on top
 *   of the weapon's own ammunition; any other source — its charge divided by that, rounded
 *   down, the rest stays;
 * - «Выкл.»: the module stays installed, but neither its constant effects nor its modes act
 *   and it spends nothing; the weapon fires by its profile without the module.
 * The general trait «Батарея (Х)» (Свойства оружия, row 2: «число полных перезарядок») is not
 * changed by this.
 */
import type { ArsenalDataset, ArsenalWeapon } from './arsenal.js';
import { AMMO_RULES, ammunitionId } from './weapon-mods.js';

export const MAG = 'Маг-ускорение';
/** The power choice that keeps the module installed but switched off. */
export const MAG_OFF = 'Выкл.';
/** Charges of a full standard lasgun battery (Лаз, row 56) the author's ruling counts from. */
const STANDARD_CHARGES = 60;
/** Shots per full standard battery: П/ОС version 5, ТО/СТ version 3 (author's ruling). */
const shotsPerStandard = (w: Pick<ArsenalWeapon, 'weaponClass'>) =>
  w.weaponClass === 'ТО' || w.weaponClass === 'СТ' ? 3 : 5;
/** Charges of the accelerator's source spent per shot (per round in a burst): 12 or 20. */
export const magCost = (w: Pick<ArsenalWeapon, 'weaponClass'>) =>
  STANDARD_CHARGES / shotsPerStandard(w);

/** Sources the author allowed: lasgun batteries and power packs (`ammunitionId`). */
export const MAG_SOURCE_IDS = [
  'Лаз:Стандартная',
  'Лаз:Укреплённая',
  'Лаз:Увеличенная',
  'Лаз:Батарея Святого Олания',
  'Лаз:Одноразовая',
  'Лаз:Малый силовой блок',
  'Лаз:Силовой блок',
] as const;

export interface MagSource {
  readonly id: string;
  readonly name: string;
  readonly row: number | null;
  /** Charges it holds — as for a lasgun (the capacity rules of the battery rows). */
  readonly capacity: number;
}

export function magSources(dataset: Pick<ArsenalDataset, 'ammunition' | 'weapons'>): MagSource[] {
  const lasgun = dataset.weapons.find((w) => w.id === 'Лаз:Лазган');
  if (!lasgun) return [];
  return MAG_SOURCE_IDS.flatMap((id) => {
    const a = dataset.ammunition.find((x) => ammunitionId(x) === id);
    const capacity = AMMO_RULES[id]?.capacity?.(lasgun);
    if (!a || capacity === undefined) return [];
    return [{ id, name: a.name, row: a.source.row, capacity }];
  });
}
export const magSource = (
  dataset: Pick<ArsenalDataset, 'ammunition' | 'weapons'>,
  id: string | null | undefined,
) => (id ? (magSources(dataset).find((s) => s.id === id) ?? null) : null);

/** Shots a charge gives at this cost, and the rest that stays in the source. */
export const magShots = (charge: number, cost: number) => ({
  shots: Math.floor(charge / cost),
  rest: charge % cost,
});

/** The attachments without the accelerator — the build for «Выкл.». */
export const withoutMag = (mods: readonly string[]) => mods.filter((m) => m !== MAG);
