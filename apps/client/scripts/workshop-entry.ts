// Bundle entry for the character generator's weapon workshop (ruling 194): the Arsenal and the
// workshop rules as one plain script, `window.KadatWorkshop` (apps/generator is not built).
import {
  arsenal,
  oneShotWeapon,
  searchArsenal,
  underbarrelGrenades,
  underWeapon,
  weaponById,
  type UnderWeaponChoice,
} from '../src/game/arsenal';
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
  ONE_SHOT_MODULE,
  oneShotPistolProblem,
  UNDERBARREL_WEAPON,
  UNDER_COMPACT,
  underWeaponProblem,
  type Quality,
} from '../../../packages/canonical-data/src/weapon-mods';
import {
  MAX_MOUNTS,
  MODULE_SWAP_OD,
  MOUNT_POINTS,
  OMNI_INCLUDES,
  OMNI_SIGHT,
  UNIVERSAL_MOUNT,
  coveredByOmni,
  mountPointName,
  mountPointsOf,
  omniDuplicates,
} from '../../../packages/canonical-data/src/weapon-mounts';
import { powerModeTable } from '../../../packages/canonical-data/src/power-mode-table';
import {
  MAG,
  MAG_OFF,
  magSources,
  withoutMag,
} from '../../../packages/canonical-data/src/mag-power';
import gearDataset from '../../../packages/canonical-data/dataset/arsenal-gear.json';
import type { GearDataset } from '../../../packages/canonical-data/src/gear';
import {
  kitCatalog,
  resolveNamedItem,
  type KitCatalogItem,
} from '../../../packages/canonical-data/src/kit-catalog';
import { raceStartingKit } from '../../../packages/canonical-data/src/race-kits';
import {
  admissibleQualities,
  checkKitGroup,
  type StartingKitGroup,
} from '../../../packages/canonical-data/src/starting-kit';

const usable = arsenal.weapons.filter((w) => !weaponProblem(w));
(window as unknown as { KadatWorkshop: unknown }).KadatWorkshop = {
  source: arsenal.source,
  search: (query: string, limit = 40) => searchArsenal(usable, query, limit),
  /** Power modes of the current build for the card (null — the weapon has none). */
  powerTable: (
    base: Parameters<typeof powerModeTable>[1],
    built: Parameters<typeof powerModeTable>[2],
    mods: string[],
    pattern: string | null,
    off: Parameters<typeof powerModeTable>[2] | null = null,
    magSource: string | null = null,
  ) =>
    powerModeTable(arsenal, base, built, mods, pattern, {
      ...(off ? { off } : {}),
      magSource,
    }),
  // «Маг-ускорение» power (author's ruling): sources, «Выкл.» and the build without it.
  mag: {
    name: MAG,
    off: MAG_OFF,
    sources: () => magSources(arsenal),
    without: (mods: string[]) => withoutMag(mods),
  },
  /** Every weapon the workshop can build, in the Arsenal order (for the browsable catalog). */
  list: () => usable,
  weaponById,
  attachmentsFor: (w: Parameters<typeof attachmentsFor>[1]) => attachmentsFor(arsenal, w),
  patternsFor: (w: Parameters<typeof patternsFor>[1]) => patternsFor(arsenal, w),
  patternId,
  // «Подствольный гранатомёт» (ruling 197): the grenades it fires.
  underbarrelGrenades: () => underbarrelGrenades().map((g) => ({ id: g.id, name: g.name })),
  // «Подствольное оружие» (F45): pistols and ОС of the Arsenal that may go under the barrel
  // (an ОС only with «Компактная версия»), the reason a choice is refused, the built weapon.
  under: {
    name: UNDERBARREL_WEAPON,
    compact: UNDER_COMPACT,
    candidates: () =>
      usable
        .filter((w) => w.weaponClass === 'П' || w.weaponClass === 'ОС')
        .map((w) => ({ id: w.id, name: w.name, weaponClass: w.weaponClass })),
    problem: (ref: string, mods: string[] = []) => {
      const w = weaponById(ref);
      return w ? underWeaponProblem(w, mods) : `Нет в Арсенале: ${ref}`;
    },
    build: (choice: UnderWeaponChoice) => underWeapon(choice),
  },
  // «Модуль одного выстрела» (F53): the bolt and stub pistols it takes and the module profile.
  oneShot: {
    name: ONE_SHOT_MODULE,
    candidates: () =>
      usable
        .filter((w) => !oneShotPistolProblem(w))
        .map((w) => ({ id: w.id, name: w.name, sheet: w.sheet })),
    build: (ref: string) => oneShotWeapon(ref),
  },
  // Batteries and bolt shells (ruling 202).
  ammunitionFor: (w: Parameters<typeof ammunitionFor>[1]) =>
    ammunitionFor(arsenal, w).map((a) => ({ ...a, id: ammunitionId(a) })),
  qualities: QUALITIES,
  qualityRarity,
  // Точки «Универсального крепления» и дубликаты «Омни-прицела» (каталог, строки 8 и 37).
  mounts: {
    points: MOUNT_POINTS,
    names: mountPointName,
    universal: UNIVERSAL_MOUNT,
    max: MAX_MOUNTS,
    swapOd: MODULE_SWAP_OD,
    pointsOf: (a: Parameters<typeof mountPointsOf>[0]) => mountPointsOf(a),
    omni: OMNI_SIGHT,
    omniIncludes: OMNI_INCLUDES.map((x) => x.name),
    coveredByOmni,
    omniDuplicates: (mods: string[]) => omniDuplicates(mods),
  },
  build: (
    w: Parameters<typeof buildWeapon>[1],
    mods: string[],
    pattern: string | null,
    quality: Quality = 'Обычное',
    cartridge: string | null = null,
    under: UnderWeaponChoice | null = null,
  ) =>
    buildWeapon(
      arsenal,
      w,
      mods,
      pattern,
      quality,
      cartridge,
      under && mods.includes(UNDERBARREL_WEAPON) ? underWeapon(under) : null,
    ),
};

// Стартовое снаряжение расы (решения автора 2026-12-03): строка «Снаряжение» листа
// «Кадат (Персонаж)», предметы Арсенала и проверка группы общим модулем правил.
const catalog = kitCatalog(arsenal, gearDataset as unknown as GearDataset);
const itemById = new Map(catalog.map((c) => [c.id, c]));
const missingCount = (group: StartingKitGroup, picks: readonly unknown[]) =>
  picks.length === group.count
    ? null
    : { code: 'count', message: `Выбрано ${picks.length} из ${group.count} («${group.text}»)` };
const withQualities = (group: StartingKitGroup, item: KitCatalogItem) => ({
  ...item,
  qualities: admissibleQualities(group, item),
});
(window as unknown as { KadatStartingKit: unknown }).KadatStartingKit = {
  forRace: (race: string) => raceStartingKit(race),
  byId: (id: string) => itemById.get(id) ?? null,
  search: (group: StartingKitGroup, query: string, limit = 30) =>
    searchArsenal(catalog, query, limit).map((c) => withQualities(group, c)),
  admissible: (group: StartingKitGroup, id: string) => {
    const item = itemById.get(id);
    return item ? admissibleQualities(group, item) : [];
  },
  named: (text: string) => resolveNamedItem(catalog, text),
  /** Picks by id; an id missing from the catalog is reported, never dropped. */
  check: (group: StartingKitGroup, picks: readonly { id: string; quality: Quality }[]) => {
    const known = picks.filter((p) => itemById.has(p.id));
    const r = checkKitGroup(
      group,
      known.map((p) => ({ item: itemById.get(p.id)!, quality: p.quality })),
    );
    // The count is of every pick, known or not; an unknown id is a problem of its own.
    const problems: { code: string; index?: number; message: string }[] = [
      ...(missingCount(group, picks) ? [missingCount(group, picks)!] : []),
      ...r.problems.filter((x) => x.code !== 'count'),
      ...picks
        .filter((p) => !itemById.has(p.id))
        .map((p) => ({ code: 'unknown-item', message: `Нет в Арсенале: ${p.id}` })),
    ];
    return { ok: problems.length === 0, picks: r.picks, problems };
  },
};
