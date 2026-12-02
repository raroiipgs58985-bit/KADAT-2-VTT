// Bundle entry for the character generator's weapon workshop (ruling 194): the Arsenal and the
// workshop rules as one plain script, `window.KadatWorkshop` (apps/generator is not built).
import { arsenal, searchArsenal, underbarrelGrenades, weaponById } from '../src/game/arsenal';
import { weaponProblem } from '../src/game/combatants';
import {
  attachmentsFor,
  buildWeapon,
  patternId,
  patternsFor,
  ammunitionFor,
  ammunitionId,
  QUALITIES,
  qualityRarity,
  type Quality,
} from '../../../packages/canonical-data/src/weapon-mods';

const usable = arsenal.weapons.filter((w) => !weaponProblem(w));
(window as unknown as { KadatWorkshop: unknown }).KadatWorkshop = {
  source: arsenal.source,
  search: (query: string, limit = 40) => searchArsenal(usable, query, limit),
  weaponById,
  attachmentsFor: (w: Parameters<typeof attachmentsFor>[1]) => attachmentsFor(arsenal, w),
  patternsFor: (w: Parameters<typeof patternsFor>[1]) => patternsFor(arsenal, w),
  patternId,
  // «Подствольный гранатомёт» (ruling 197): the grenades it fires.
  underbarrelGrenades: () => underbarrelGrenades().map((g) => ({ id: g.id, name: g.name })),
  // Batteries and bolt shells (ruling 202).
  ammunitionFor: (w: Parameters<typeof ammunitionFor>[1]) =>
    ammunitionFor(arsenal, w).map((a) => ({ ...a, id: ammunitionId(a) })),
  qualities: QUALITIES,
  qualityRarity,
  build: (
    w: Parameters<typeof buildWeapon>[1],
    mods: string[],
    pattern: string | null,
    quality: Quality = 'Обычное',
    cartridge: string | null = null,
  ) => buildWeapon(arsenal, w, mods, pattern, quality, cartridge),
};
