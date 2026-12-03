import { attachmentsFor } from '../../../../packages/canonical-data/src/weapon-mods';
import {
  MOUNT_POINTS,
  mountPointsOf,
  type MountPoint,
} from '../../../../packages/canonical-data/src/weapon-mounts';
import { arsenal, weaponById } from './arsenal';
import type { CharacterDocument } from './character';

type Weapon = CharacterDocument['weapons'][number];

/**
 * Out-of-combat move of a module already placed on the «Универсальное крепление»: the empty
 * points it may take by the same data as the workshop (`attachmentsFor` of the weapon and
 * `mountPointsOf` of the attachment). Occupied and incompatible points are never offered; a
 * weapon without a layout (older files and builds) gets nothing — no position is guessed.
 */
export function mountMoveTargets(w: Weapon, from: MountPoint): MountPoint[] {
  const name = w.mounts?.[from];
  const base = w.ref ? weaponById(w.ref) : undefined;
  if (!name || !base) return [];
  const attachment = attachmentsFor(arsenal, base).find((a) => a.name === name);
  if (!attachment) return [];
  const allowed = mountPointsOf(attachment);
  return MOUNT_POINTS.filter((p) => p !== from && !w.mounts?.[p] && allowed.includes(p));
}

/**
 * The weapon with the module moved from one point to another empty compatible point. The
 * list of modules (and so every effect) stays exactly as it was; no swap, no removal.
 */
export function moveMountedModule(w: Weapon, from: MountPoint, to: MountPoint): Weapon {
  if (!mountMoveTargets(w, from).includes(to))
    throw new Error(`Модуль нельзя переставить: точка «${to}» занята или не подходит`);
  const name = w.mounts![from]!;
  const next = { ...w.mounts, [to]: name };
  delete next[from];
  // Fixed point order: the same layout always saves the same bytes.
  const mounts = Object.fromEntries(
    MOUNT_POINTS.filter((p) => next[p]).map((p) => [p, next[p]]),
  ) as Partial<Record<MountPoint, string>>;
  return { ...w, mounts };
}
