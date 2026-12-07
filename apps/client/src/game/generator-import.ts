import { canonicalTalents } from './talents';
import {
  MOUNT_POINTS,
  type MountPoint,
} from '../../../../packages/canonical-data/src/weapon-mounts';
import { MAG, MAG_SOURCE_IDS } from '../../../../packages/canonical-data/src/mag-power';
import {
  CHARACTERISTICS,
  CHARACTER_LIMITS,
  emptyCharacter,
  ITEM_QUALITIES,
  splitProfileList,
  validMounts,
  type CharacterDocument,
  type InventoryItem,
  type ItemQuality,
} from './character';
import {
  armourById,
  matchArmourByName,
  matchWeaponByName,
  oneShotWeapon,
  underbarrelLauncher,
  underWeapon,
  weaponById,
  withArmourFromItems,
  workshop,
} from './arsenal';
import { weaponProblem } from './combatants';
import {
  ONE_SHOT_MODULE,
  oneShotPistolProblem,
  UNDERBARREL_WEAPON,
  underWeaponProblem,
} from '../../../../packages/canonical-data/src/weapon-mods';

/**
 * A character handed over by the character generator (apps/generator, «В KADAT VTT»). The
 * generator writes its dossier as is into the browser storage of the same address; the VTT
 * turns it into a combat sheet here.
 */
export interface GeneratorCharacter {
  readonly format: 'kadat-generator-character';
  readonly version: 1;
  readonly exportedAt: string;
  readonly name: string;
  readonly gender: string | null;
  readonly race: { readonly id: string | null; readonly name: string; readonly traits: string[] };
  readonly world: { readonly id: string | null; readonly name: string };
  readonly specialty: { readonly id: string | null; readonly name: string };
  readonly stats: Readonly<Record<string, number>>;
  readonly skills: readonly { readonly name: string; readonly bonus: number }[];
  readonly talents: readonly string[];
  readonly wounds: number;
  readonly equipment: readonly string[];
  /** Weapons of the generator's workshop (ruling 194): Arsenal base, attachments, pattern. */
  readonly weapons?: readonly {
    readonly name: string;
    readonly ref: string;
    readonly mods: readonly string[];
    /** Layout of the universal-mount points (point → module), when the workshop gave one. */
    readonly mounts?: Readonly<Record<string, string>>;
    readonly pattern?: string;
    readonly quality?: string;
    readonly underbarrel?: string;
    /** «Подствольное оружие» (F45): the weapon under the barrel and its attachments. */
    readonly underWeapon?: { readonly ref: string; readonly mods?: readonly string[] };
    /** «Модуль одного выстрела» (F53): the bolt or stub pistol built in. */
    readonly oneShotPistol?: string;
    readonly cartridge?: string;
    readonly magSource?: string;
  }[];
  /** Starting kit of the race (generator, 2026-12): named items beyond the picks, the picks. */
  readonly startingKit?: GeneratorStartingKit;
  readonly traits: readonly string[];
  readonly rules: readonly string[];
}
/** One position of the kit as the generator hands it over; unknown fields stay null. */
export interface GeneratorKitEntry {
  readonly id: string | null;
  readonly kind: string | null;
  readonly name: string;
  readonly sheet: string | null;
  readonly quality: string | null;
  readonly rarity?: number | null;
  readonly finalRarity?: number | null;
  readonly massKg: number | null;
  readonly massText: string;
  readonly text?: string;
  readonly group?: number;
}
export interface GeneratorStartingKit {
  readonly race: string;
  /** «Кадат (Персонаж) A37». */
  readonly source: string;
  readonly text: string;
  readonly named: readonly GeneratorKitEntry[];
  readonly items: readonly GeneratorKitEntry[];
  /** Messages of the group check (count, places of quality …), kept for the GM. */
  readonly problems: readonly string[];
  readonly unparsed?: readonly string[];
}
export const GENERATOR_OUTBOX = 'kadat.generator-outbox.v1';

export function isGeneratorCharacter(v: unknown): v is GeneratorCharacter {
  const c = v as GeneratorCharacter;
  return (
    !!c &&
    c.format === 'kadat-generator-character' &&
    c.version === 1 &&
    typeof c.name === 'string' &&
    typeof c.wounds === 'number' &&
    !!c.stats &&
    Array.isArray(c.skills) &&
    Array.isArray(c.talents) &&
    Array.isArray(c.equipment) &&
    !!c.race &&
    Array.isArray(c.race.traits)
  );
}

/** «СверхСЛ (+2)» in the traits → Super 2 for СЛ. */
function supers(traits: readonly string[]): Partial<Record<string, number>> {
  const out: Partial<Record<string, number>> = {};
  for (const t of traits) {
    const m = /Сверх\s*([А-ЯЁ]{2})\s*\(\s*\+?(\d+)\s*\)/.exec(t);
    if (m) out[m[1]!] = (out[m[1]!] ?? 0) + Number(m[2]);
  }
  return out;
}

/**
 * Combat sheet from a generator character. СКР = бЛВ + Размер, or 0,5 m when that is
 * zero or less («Общая механика» A25). Equipment whose name equals one Arsenal record becomes a
 * weapon or an armour item; the rest is kept in the notes. Armour ОБ is left at 0 for the GM
 * («Взять ОБ из брони» in the editor).
 */
export function characterFromGenerator(g: GeneratorCharacter, id: string): CharacterDocument {
  const base = emptyCharacter(id, g.name.trim() || 'Персонаж генератора');
  const allTraits = [...g.race.traits, ...g.traits];
  const sup = supers(allTraits);
  const characteristics = Object.fromEntries(
    CHARACTERISTICS.map((k) => [
      k,
      { value: Math.max(0, Math.round(g.stats[k] ?? 0)), super: sup[k] ?? 0 },
    ]),
  ) as CharacterDocument['characteristics'];
  const sizeMatch = allTraits
    .map((t) => /Размер\s*\((-?\d+)\)/.exec(t))
    .find((m): m is RegExpExecArray => m !== null);
  const size = sizeMatch ? Number(sizeMatch[1]) : 0;
  const skr = Math.floor(characteristics.ЛВ.value / 10) + size;
  const weapons: {
    name: string;
    ref: string | null;
    mods?: readonly string[];
    mounts?: Partial<Record<MountPoint, string>>;
    pattern?: string;
    quality?: 'Низкое' | 'Обычное' | 'Хорошее' | 'Лучшее';
    underbarrel?: string;
    underWeapon?: { ref: string; mods?: readonly string[] };
    oneShotPistol?: string;
    cartridge?: string;
    magSource?: string;
  }[] = [];
  const armourItems: { name: string; ref: string | null }[] = [];
  const unmatched: string[] = [];
  for (const item of g.equipment.flatMap((e) => splitProfileList(e))) {
    const w = matchWeaponByName(item);
    const a = w ? null : matchArmourByName(item);
    if (w) weapons.push({ name: w.name, ref: w.id });
    else if (a) armourItems.push({ name: a.name, ref: a.id });
    else unmatched.push(item);
  }
  // Workshop weapons: kept only when the Arsenal still has the base and the build holds.
  for (const w of Array.isArray(g.weapons) ? g.weapons.slice(0, 20) : []) {
    const base = typeof w?.ref === 'string' ? weaponById(w.ref) : undefined;
    const mods = Array.isArray(w?.mods)
      ? (w.mods as unknown[]).filter((m): m is string => typeof m === 'string').slice(0, 20)
      : [];
    // The layout is carried exactly as the workshop saved it; a layout that does not fit the
    // modules of the build is dropped whole (the modules stay), never repaired or guessed.
    const mounts =
      w?.mounts !== undefined && validMounts(w.mounts, mods)
        ? (Object.fromEntries(
            MOUNT_POINTS.filter((p) => typeof w.mounts?.[p] === 'string').map((p) => [
              p,
              w.mounts![p],
            ]),
          ) as Partial<Record<MountPoint, string>>)
        : undefined;
    if (w?.mounts !== undefined && !mounts)
      unmatched.push(
        `${String(w?.name ?? '?')} (раскладка креплений не совпадает с модулями — не перенесена)`,
      );
    const pattern = typeof w?.pattern === 'string' ? w.pattern : undefined;
    const quality = (['Низкое', 'Хорошее', 'Лучшее'] as const).find((q) => q === w?.quality);
    const cartridge = typeof w?.cartridge === 'string' ? w.cartridge : undefined;
    // «Маг-ускорение» source (author): only a listed source and only with the module.
    const magSource =
      typeof w?.magSource === 'string' &&
      (MAG_SOURCE_IDS as readonly string[]).includes(w.magSource) &&
      mods.includes(MAG)
        ? w.magSource
        : undefined;
    const underbarrel =
      typeof w?.underbarrel === 'string' && underbarrelLauncher(w.underbarrel)
        ? w.underbarrel
        : undefined;
    // «Подствольное оружие» (F45): carried only with the attachment and only when the weapon
    // under the barrel is allowed by the row; otherwise reported, never swapped or repaired.
    const under = importUnderWeapon(w?.underWeapon, mods);
    if (under.problem) unmatched.push(`${String(w?.name ?? '?')} (${under.problem})`);
    const underChoice = under.choice;
    // «Модуль одного выстрела» (F53): only with the attachment and a bolt or stub pistol.
    const oneShot = importOneShot(w?.oneShotPistol, mods);
    if (oneShot.problem) unmatched.push(`${String(w?.name ?? '?')} (${oneShot.problem})`);
    try {
      if (!base) throw new Error('нет в Арсенале');
      workshop(base, {
        mods,
        ...(pattern ? { pattern } : {}),
        ...(quality ? { quality } : {}),
        ...(cartridge ? { cartridge } : {}),
        ...(underChoice ? { underWeapon: underChoice } : {}),
      });
      weapons.push({
        name: String(w.name || base.name).slice(0, 200),
        ref: base.id,
        ...(mods.length ? { mods } : {}),
        ...(mounts ? { mounts } : {}),
        ...(pattern ? { pattern } : {}),
        ...(quality ? { quality } : {}),
        ...(underbarrel ? { underbarrel } : {}),
        ...(underChoice ? { underWeapon: underChoice } : {}),
        ...(oneShot.ref ? { oneShotPistol: oneShot.ref } : {}),
        ...(cartridge ? { cartridge } : {}),
        ...(magSource ? { magSource } : {}),
      });
    } catch (e) {
      unmatched.push(`${String(w?.name ?? '?')} (мастерская: ${(e as Error).message})`);
    }
  }
  const kit = startingKit(g.startingKit);
  weapons.push(...kit.weapons);
  armourItems.push(...kit.armourItems);
  unmatched.push(...kit.unmatched);
  const skills = g.skills
    .map((s) => ({ name: s.name.trim(), bonus: Math.max(0, Math.min(60, s.bonus | 0)) }))
    .filter((s, i, all) => s.name && all.findIndex((x) => x.name === s.name) === i);
  return withArmourFromItems({
    ...base,
    description: `Из генератора: ${g.race.name}, ${g.world.name}, ${g.specialty.name}.`,
    characteristics,
    wounds: Math.max(1, Math.round(g.wounds)),
    size: Math.max(-4, Math.min(6, size)),
    movement: { options: [{ label: 'бЛВ + Размер', skr: skr > 0 ? skr : 0.5 }], current: 0 },
    skills,
    // Typos and old names of the generator catalogs → names of the sheet «Таланты».
    talents: canonicalTalents(g.talents.map((t) => t.trim()).filter(Boolean)),
    weapons,
    armourItems,
    ...(kit.inventory.length ? { inventory: kit.inventory } : {}),
    traits: allTraits.join('\n'),
    notes: [
      `Снаряжение по генератору: ${g.equipment.join(', ') || '—'}`,
      ...kit.notes,
      unmatched.length ? `Не найдено в Арсенале однозначно: ${unmatched.join(', ')}` : '',
      g.rules.length ? `Особые правила специальности: ${g.rules.join('; ')}` : '',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 4000),
  });
}

const str = (v: unknown, max: number = CHARACTER_LIMITS.maxItemText) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const qualityOf = (v: unknown): ItemQuality | undefined => ITEM_QUALITIES.find((q) => q === v);
/** Quality kept on the sheet: «Обычное» is the default and is not written. */
const marked = (q: ItemQuality | undefined) => (q && q !== 'Обычное' ? { quality: q } : {});

/**
 * The race starting kit: named items (beyond the picks) and picked items. A weapon or armour
 * of the Arsenal goes to its list (weapon quality as in the workshop; armour quality is a mark
 * only); everything else goes to the inventory with quantity, mass and quality where the
 * generator gave them. A named item without an Arsenal position is kept by its name only.
 * Nothing is dropped: a position that cannot be read is written to the notes.
 */
function startingKit(raw: GeneratorStartingKit | undefined) {
  const weapons: { name: string; ref: string; quality?: ItemQuality }[] = [];
  const armourItems: { name: string; ref: string; quality?: ItemQuality }[] = [];
  const inventory: InventoryItem[] = [];
  const unmatched: string[] = [];
  const notes: string[] = [];
  if (!raw || typeof raw !== 'object') return { weapons, armourItems, inventory, unmatched, notes };
  const list = (v: unknown) => (Array.isArray(v) ? (v as unknown[]).slice(0, 80) : []);
  const add = (item: InventoryItem) => {
    const same = inventory.find(
      (x) =>
        x.ref === item.ref &&
        x.name === item.name &&
        x.quality === item.quality &&
        x.origin === item.origin,
    );
    if (same) (same as { quantity: number }).quantity = Math.min(999, same.quantity + 1);
    else if (inventory.length < CHARACTER_LIMITS.maxListItems) inventory.push(item);
    else unmatched.push(`${item.name} (инвентарь заполнен)`);
  };
  const take = (e: Partial<GeneratorKitEntry> | null, origin: string) => {
    const id = str(e?.id) || null;
    const name = str(e?.name) || id;
    if (!e || typeof e !== 'object' || !name) {
      unmatched.push(`позиция стартового набора без названия (${origin})`);
      return;
    }
    const quality = qualityOf(e.quality);
    const weapon = e.kind === 'weapon' && id ? weaponById(id) : undefined;
    const armour = e.kind === 'armour' && id ? armourById(id) : undefined;
    // A named item the generator did not find: the same exact-name match as the equipment.
    const byName = !id ? (matchWeaponByName(name) ?? null) : null;
    const armourByName = !id && !byName ? matchArmourByName(name) : null;
    if (weapon) weapons.push({ name: weapon.name, ref: weapon.id, ...marked(quality) });
    else if (byName) weapons.push({ name: byName.name, ref: byName.id, ...marked(quality) });
    else if (armour) armourItems.push({ name: armour.name, ref: armour.id, ...marked(quality) });
    else if (armourByName)
      armourItems.push({ name: armourByName.name, ref: armourByName.id, ...marked(quality) });
    else {
      const massKg =
        typeof e.massKg === 'number' && Number.isFinite(e.massKg) && e.massKg >= 0
          ? e.massKg
          : undefined;
      const massText = str(e.massText);
      const sheet = str(e.sheet);
      add({
        name,
        ref: id,
        ...(sheet ? { sheet } : {}),
        quantity: 1,
        ...(quality ? { quality } : {}),
        ...(massKg !== undefined ? { massKg } : {}),
        ...(massText ? { massText } : {}),
        origin,
      });
    }
  };
  for (const e of list(raw.named)) take(e as GeneratorKitEntry, 'Именная выдача');
  for (const e of list(raw.items)) take(e as GeneratorKitEntry, 'Стартовый выбор');
  const source = str(raw.source) || 'генератор';
  const problems = list(raw.problems)
    .map((p) => str(p))
    .filter(Boolean);
  const unparsed = list(raw.unparsed)
    .map((p) => str(p))
    .filter(Boolean);
  notes.push(`Стартовые предметы расы (${source}): ${str(raw.text, 400) || '—'}`);
  if (problems.length) notes.push(`Замечания стартового набора: ${problems.join('; ')}`);
  if (unparsed.length) notes.push(`Не разобрано в строке набора: ${unparsed.join('; ')}`);
  return { weapons, armourItems, inventory, unmatched, notes };
}

/** Characters waiting in the generator outbox of this browser (newest first). */
export function readGeneratorOutbox(): GeneratorCharacter[] {
  try {
    const list = JSON.parse(localStorage.getItem(GENERATOR_OUTBOX) ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter(isGeneratorCharacter) : [];
  } catch {
    return [];
  }
}
export function removeFromGeneratorOutbox(name: string) {
  try {
    const list = readGeneratorOutbox().filter((c) => c.name !== name);
    localStorage.setItem(GENERATOR_OUTBOX, JSON.stringify(list));
  } catch {
    /* the outbox is a convenience; nothing to do */
  }
}

/** The weapon under the barrel of a generator build (F45): kept as given, or the reason not. */
function importUnderWeapon(
  raw: unknown,
  mods: readonly string[],
): { choice?: { ref: string; mods?: readonly string[] }; problem?: string } {
  if (raw === undefined) return {};
  const v = raw as { ref?: unknown; mods?: unknown };
  const ref = typeof v?.ref === 'string' ? v.ref : null;
  const under = Array.isArray(v?.mods)
    ? (v.mods as unknown[]).filter((m): m is string => typeof m === 'string').slice(0, 4)
    : [];
  const base = ref ? weaponById(ref) : undefined;
  const why = !mods.includes(UNDERBARREL_WEAPON)
    ? `без «${UNDERBARREL_WEAPON}»`
    : !base
      ? 'нет в Арсенале'
      : (underWeaponProblem(base, under) ??
        (weaponProblem(base) || !underWeapon({ ref: base.id, mods: under })
          ? 'не годится для боя'
          : null));
  return why
    ? { problem: `оружие под стволом не перенесено: ${why}` }
    : { choice: { ref: base!.id, ...(under.length ? { mods: under } : {}) } };
}

/** The pistol of «Модуль одного выстрела» in a generator build (F53): kept, or the reason not. */
function importOneShot(raw: unknown, mods: readonly string[]): { ref?: string; problem?: string } {
  if (raw === undefined) return {};
  const base = typeof raw === 'string' ? weaponById(raw) : undefined;
  const why = !mods.includes(ONE_SHOT_MODULE)
    ? `без «${ONE_SHOT_MODULE}»`
    : !base
      ? 'нет в Арсенале'
      : (oneShotPistolProblem(base) ??
        (weaponProblem(base) || !oneShotWeapon(base.id) ? 'не годится для боя' : null));
  return why ? { problem: `пистолет модуля не перенесён: ${why}` } : { ref: base!.id };
}
