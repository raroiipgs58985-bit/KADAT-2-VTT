/**
 * Points of the «Универсальное крепление» (Арсенал, «Дополнения к оружию», строка 8): «Крепление
 * можно разместить под стволом, по бокам и сверху ствольной коробки. Можно установить не более
 * 4 креплений. Замена модуля, установленного на универсальное крепление занимает 2 ОД».
 *
 * Only what the catalog states is used (author, 2026-12-03):
 * - a point takes a «модуль» — a row whose «Тип оружия» says «модуль»;
 * - «Верх» — optics: the modules of the section «Прицелы»;
 * - «Низ» — «под стволом»: the modules of the section «Подствольные модули»;
 * - «Левая» / «Правая» — «по бокам»: the catalog names no module for them.
 *
 * Author's addition (not a catalog statement): «боковые под другие модули по типу ЛЦУ» and «если
 * игровой ЛЦУ подходит и вниз, и сбоку, игрок сам выбирает» — so «ЛЦУ» may also take «Низ»,
 * «Левая» and «Правая» (AUTHOR_EXTRA_POINTS). No other side module is invented.
 *
 * «Омни-прицел» (строка 37): «Совмещает эффекты: ЛЦУ, Оптического прицела, Ночного прицела,
 * Баллистического вычислителя, Вид-передатчика» — those separate attachments are duplicates of
 * it (ЛЦУ confirmed by the author).
 */
import type { ArsenalAttachment } from './arsenal.js';

export const MOUNT_POINTS = ['top', 'bottom', 'left', 'right'] as const;
export type MountPoint = (typeof MOUNT_POINTS)[number];
export const mountPointName: Readonly<Record<MountPoint, string>> = {
  top: 'Верх',
  bottom: 'Низ',
  left: 'Левая',
  right: 'Правая',
};
export const UNIVERSAL_MOUNT = 'Универсальное крепление';
/** «Можно установить не более 4 креплений». */
export const MAX_MOUNTS = 4;
/** «Замена модуля, установленного на универсальное крепление занимает 2 ОД». */
export const MODULE_SWAP_OD = 2;

/** True when the catalog marks the row as a module («Дист, ОС/ТО/СТ, модуль»). */
export const isModule = (a: Pick<ArsenalAttachment, 'weaponType'>) =>
  /(^|[\s,])модуль([\s,.]|$)/i.test(a.weaponType);

/** Extra points granted by the author's decision, on top of the catalog ones. */
export const AUTHOR_EXTRA_POINTS: Readonly<Record<string, readonly MountPoint[]>> = {
  ЛЦУ: ['bottom', 'left', 'right'],
};

/** Points by the catalog alone: «Прицелы» → «Верх», «Подствольные модули» → «Низ». */
export function catalogMountPointsOf(
  a: Pick<ArsenalAttachment, 'group' | 'weaponType'>,
): MountPoint[] {
  if (!isModule(a)) return [];
  if (a.group === 'Прицелы') return ['top'];
  if (a.group === 'Подствольные модули') return ['bottom'];
  return [];
}

/**
 * Points an attachment may take on a universal mount (catalog plus the author's additions);
 * empty — not a universal module. Whether the weapon takes the attachment at all is decided
 * by the Arsenal compatibility, not here.
 */
export function mountPointsOf(
  a: Pick<ArsenalAttachment, 'name' | 'group' | 'weaponType'>,
): MountPoint[] {
  const base = catalogMountPointsOf(a);
  const extra = isModule(a) ? (AUTHOR_EXTRA_POINTS[a.name] ?? []) : [];
  return MOUNT_POINTS.filter((p) => base.includes(p) || extra.includes(p));
}

export const OMNI_SIGHT = 'Омни-прицел';
/** The attachments «Омни-прицел» already includes, with the phrase of its effect text. */
export const OMNI_INCLUDES: readonly { readonly name: string; readonly phrase: string }[] = [
  { name: 'ЛЦУ', phrase: 'ЛЦУ' },
  { name: 'Оптический прицел', phrase: 'Оптического прицела' },
  { name: 'Ночной прицел', phrase: 'Ночного прицела' },
  { name: 'Баллистический вычислитель', phrase: 'Баллистического вычислителя' },
  { name: 'Вид-передатчик', phrase: 'Вид-передатчика' },
];
const OMNI_NAMES = new Set(OMNI_INCLUDES.map((x) => x.name));
/** True when the separate attachment is already part of «Омни-прицел». */
export const coveredByOmni = (name: string) => OMNI_NAMES.has(name);

/**
 * Separate duplicates installed together with «Омни-прицел» (in any order). Empty when there
 * is no omni sight or no duplicate: nothing to resolve.
 */
export function omniDuplicates(mods: readonly string[]): string[] {
  return mods.includes(OMNI_SIGHT) ? mods.filter((m) => coveredByOmni(m)) : [];
}
