/**
 * Starting equipment of a race (лист «Кадат (Персонаж)», строка «Снаряжение»): reading the line
 * and checking one group of picks. Pure functions; author decisions of 2026-12-03:
 *
 * - every named item of the line is given automatically, beyond the picks (commas and order do
 *   not matter: «Вокс-бусина» of A37 and of A64 alike);
 * - each group is checked on its own wording; there is no limit over all the equipment;
 * - «N предметов» without a category: any fitting item of the Arsenal (`categories: null`);
 * - the rarity ceiling is checked inclusively on the BASE rarity, before the group's upgrades:
 *   a good / best quality given by the group is applied after admission and the raised rarity
 *   is never compared with the ceiling again;
 * - an item picked at once in «Низкое» quality is admitted by its lowered rarity (2 − 1 = 1)
 *   and stays «Низкое»;
 * - upgrade places are not moved between qualities (an unused «лучшее» does not become a
 *   second «хорошее»).
 *
 * NOT confirmed by the author, reported separately: an item admitted only through «Низкое» and
 * then given a good or best place (`low-then-upgrade-unconfirmed`).
 */
import type { GearItem } from './gear.js';
import { qualityRarity, type Quality } from './weapon-mods.js';

export interface StartingKitGroup {
  /** «5 предметов»: how many items the player picks in this group. */
  readonly count: number;
  /** «редкости до 1 включительно»: the base-rarity ceiling, inclusive. */
  readonly maxRarity: number;
  /** «Из них 2 хорошего качества, 1 лучшего»: places of raised quality inside the group. */
  readonly upgrades: { readonly Хорошее: number; readonly Лучшее: number };
  /** Arsenal sheets the group may take from; null — not limited by the wording (any item). */
  readonly categories: readonly string[] | null;
  /** A note of the group kept as written («адаптированы под размер огрина»): no effect. */
  readonly note: string | null;
  /** The wording of the group as written. */
  readonly text: string;
}

export interface StartingKit {
  /** Named items, given beyond every group. */
  readonly named: readonly string[];
  readonly groups: readonly StartingKitGroup[];
  /** Fragments that look like a choice but are not read (left for the author/GM). */
  readonly unparsed: readonly string[];
  readonly text: string;
}

const GROUP =
  /(\d+)\s+предмет(?:а|ов)?\s+редкости\s+до\s+(-?\d+)\s+(?:включительно|вкл)\.?(?:\s*Из них\s+([^.]*)\.?)?/i;
const UPGRADE = /^(\d+)\s+(хорошего|лучшего)(?:\s+качества)?$/i;

/** Reads a race «Снаряжение» line of «Кадат (Персонаж)» into named items and groups. */
export function parseStartingKit(text: string): StartingKit {
  const named: string[] = [];
  const groups: StartingKitGroup[] = [];
  const unparsed: string[] = [];
  let rest = text.replace(/\s+/g, ' ').trim();
  for (let m = GROUP.exec(rest); m; m = GROUP.exec(rest)) {
    const upgrades = { Хорошее: 0, Лучшее: 0 };
    let note: string | null = null;
    for (const part of (m[3] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)) {
      const u = UPGRADE.exec(part);
      if (u) upgrades[u[2]!.toLowerCase() === 'лучшего' ? 'Лучшее' : 'Хорошее'] += Number(u[1]);
      else if (/^[а-яё]/.test(part)) note = note ? `${note}, ${part}` : part;
      else named.push(part);
    }
    groups.push({
      count: Number(m[1]),
      maxRarity: Number(m[2]),
      upgrades,
      categories: null,
      note,
      text: m[0].trim(),
    });
    rest = `${rest.slice(0, m.index)} , ${rest.slice(m.index + m[0].length)}`;
  }
  for (const part of rest
    .split(/[,.]/)
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (/\d.*редкост|редкост.*\d/i.test(part)) unparsed.push(part);
    else named.push(part);
  }
  return { named, groups, unparsed, text };
}

/** An item offered for a group: any Arsenal position with its base rarity (null — not set). */
export interface KitCandidate {
  readonly id: string;
  readonly name: string;
  /** Arsenal sheet, for groups limited by category. */
  readonly sheet: string;
  readonly rarity: number | null;
}

/** A position of «Инструменты и снаряжение» / «Химия» / «Аугметика» as a candidate. */
export function gearCandidate(item: GearItem): KitCandidate {
  return { id: item.id, name: item.name, sheet: item.sheet, rarity: item.rarity.value };
}

export interface KitPick {
  readonly item: KitCandidate;
  /** The quality the player gives the item (default «Обычное»). */
  readonly quality: Quality;
}

export type KitProblemCode =
  | 'count'
  | 'category'
  | 'rarity-undefined'
  | 'over-ceiling'
  | 'upgrades-exceeded'
  | 'low-then-upgrade-unconfirmed';

export interface KitProblem {
  readonly code: KitProblemCode;
  /** Index of the pick, when the problem is about one item. */
  readonly index?: number;
  readonly message: string;
}

export interface KitPickResult {
  readonly item: KitCandidate;
  readonly quality: Quality;
  /** Rarity compared with the ceiling: base, or base − 1 for «Низкое». */
  readonly admissionRarity: number | null;
  /** Rarity after the quality, shown only — never compared with the ceiling again. */
  readonly finalRarity: number | null;
  readonly admitted: boolean;
}

export interface KitGroupCheck {
  readonly ok: boolean;
  readonly picks: readonly KitPickResult[];
  readonly problems: readonly KitProblem[];
}

/**
 * Qualities in which an item may enter the group: every quality when its base rarity fits;
 * only «Низкое» when just the lowered rarity fits; none when the rarity is not a number.
 * (Places of good / best quality are counted by `checkKitGroup`.)
 */
export function admissibleQualities(group: StartingKitGroup, item: KitCandidate): Quality[] {
  if (item.rarity === null) return [];
  if (group.categories && !group.categories.includes(item.sheet)) return [];
  if (item.rarity <= group.maxRarity) return ['Низкое', 'Обычное', 'Хорошее', 'Лучшее'];
  if (item.rarity + qualityRarity.Низкое <= group.maxRarity) return ['Низкое'];
  return [];
}

/** Checks the picks of one group by its own wording. Named items are not part of it. */
export function checkKitGroup(group: StartingKitGroup, picks: readonly KitPick[]): KitGroupCheck {
  const problems: KitProblem[] = [];
  if (picks.length !== group.count)
    problems.push({
      code: 'count',
      message: `Выбрано ${picks.length} из ${group.count} («${group.text}»)`,
    });
  const results = picks.map(({ item, quality }, index): KitPickResult => {
    const base = item.rarity;
    if (group.categories && !group.categories.includes(item.sheet)) {
      problems.push({
        code: 'category',
        index,
        message: `${item.name}: лист «${item.sheet}» не входит в группу`,
      });
    }
    if (base === null) {
      problems.push({
        code: 'rarity-undefined',
        index,
        message: `${item.name}: редкость не определена — выбор по потолку невозможен`,
      });
      return { item, quality, admissionRarity: null, finalRarity: null, admitted: false };
    }
    const admissionRarity = quality === 'Низкое' ? base + qualityRarity.Низкое : base;
    const finalRarity = base + qualityRarity[quality];
    let admitted = admissionRarity <= group.maxRarity;
    if (!admitted) {
      const viaLow =
        (quality === 'Хорошее' || quality === 'Лучшее') &&
        base + qualityRarity.Низкое <= group.maxRarity;
      problems.push(
        viaLow
          ? {
              code: 'low-then-upgrade-unconfirmed',
              index,
              message: `${item.name}: базовая редкость ${base} проходит потолок ${group.maxRarity} только в низком качестве; улучшение такого предмета автором не подтверждено`,
            }
          : {
              code: 'over-ceiling',
              index,
              message: `${item.name}: редкость ${base}${quality === 'Низкое' ? ` − 1 = ${admissionRarity}` : ''} выше потолка ${group.maxRarity}`,
            },
      );
    }
    if (group.categories && !group.categories.includes(item.sheet)) admitted = false;
    return { item, quality, admissionRarity, finalRarity, admitted };
  });
  for (const q of ['Хорошее', 'Лучшее'] as const) {
    const used = picks.filter((p) => p.quality === q).length;
    if (used > group.upgrades[q])
      problems.push({
        code: 'upgrades-exceeded',
        message: `Качество «${q}»: ${used} при ${group.upgrades[q]} местах группы`,
      });
  }
  return { ok: problems.length === 0, picks: results, problems };
}
