import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ArsenalDataset } from '../src/arsenal.js';
import { parseRarity, type GearDataset } from '../src/gear.js';
import {
  admissibleQualities,
  checkKitGroup,
  gearCandidate,
  parseStartingKit,
  type KitCandidate,
  type KitPick,
  type StartingKitGroup,
} from '../src/starting-kit.js';
import type { Quality } from '../src/weapon-mods.js';

const gear = JSON.parse(
  readFileSync(new URL('../dataset/arsenal-gear.json', import.meta.url), 'utf8'),
) as GearDataset;
const arsenal = JSON.parse(
  readFileSync(new URL('../dataset/arsenal.json', import.meta.url), 'utf8'),
) as ArsenalDataset;
const item = (name: string): KitCandidate => {
  const found = gear.items.find((i) => i.name === name);
  if (!found) throw new Error(`нет предмета ${name}`);
  return gearCandidate(found);
};
const pick = (name: string, quality: Quality = 'Обычное'): KitPick => ({
  item: item(name),
  quality,
});

// «Профили персонажей» → «Кадат (Персонаж)», строки «Снаряжение» (как в таблице).
const HUMAN_A37 =
  '5 предметов редкости до 1 включительно. Из них 2 хорошего качества, 1 лучшего. Вокс-бусина. ';
const BEASTMAN_A64 =
  '3 предмета редкости до 1 вкл. Из них 1 хорошего качества, 1 лучшего, Вокс-бусина. ';
const ASTARTES_F37 =
  'Ячеистая форма ордена, Болтер и болт-пистолет Астартес, боевой нож астартес, 8 предметов редкости до 2 вкл. Из них 2 хорошего качества, 1 лучшего. Вокс-бусина. ';
const OGRYN_P64 =
  '5 предметов редкости до 1 вкл. Из них 2 хорошего качества, 1 лучшего, адаптированы под размер огрина. Вокс-бусина. ';
const MUTANT_U64 = '5 предметов редкости до 0 вкл. Из них 1 хорошего качества';

/** A group with ceiling 1 and one good + one best place, for the author's regressions. */
const ceiling1: StartingKitGroup = {
  count: 1,
  maxRarity: 1,
  upgrades: { Хорошее: 1, Лучшее: 1 },
  categories: null,
  note: null,
  text: 'тест: 1 предмет редкости до 1',
};

describe('Starting kit line («Кадат (Персонаж)», «Снаряжение»)', () => {
  it('Человек A37: five picks up to rarity 1, 2 good + 1 best; «Вокс-бусина» given beyond', () => {
    const kit = parseStartingKit(HUMAN_A37);
    expect(kit.named).toEqual(['Вокс-бусина']);
    expect(kit.unparsed).toEqual([]);
    expect(kit.groups).toEqual([
      expect.objectContaining({
        count: 5,
        maxRarity: 1,
        upgrades: { Хорошее: 2, Лучшее: 1 },
        categories: null,
        note: null,
      }),
    ]);
  });
  it('Зверолюд A64: «Вокс-бусина» after a comma is still beyond the three picks', () => {
    const kit = parseStartingKit(BEASTMAN_A64);
    expect(kit.named).toEqual(['Вокс-бусина']);
    expect(kit.groups).toHaveLength(1);
    expect(kit.groups[0]).toMatchObject({
      count: 3,
      maxRarity: 1,
      upgrades: { Хорошее: 1, Лучшее: 1 },
    });
  });
  it('Астартес F37: named items before the group are given beyond its eight picks', () => {
    const kit = parseStartingKit(ASTARTES_F37);
    expect(kit.named).toEqual([
      'Ячеистая форма ордена',
      'Болтер и болт-пистолет Астартес',
      'боевой нож астартес',
      'Вокс-бусина',
    ]);
    expect(kit.groups[0]).toMatchObject({ count: 8, maxRarity: 2 });
  });
  it('Огрин P64: «адаптированы под размер огрина» is a note of the group, not an item', () => {
    const kit = parseStartingKit(OGRYN_P64);
    expect(kit.named).toEqual(['Вокс-бусина']);
    expect(kit.groups[0]?.note).toBe('адаптированы под размер огрина');
  });
  it('Мутант U64: ceiling 0, one good place and no best place', () => {
    const kit = parseStartingKit(MUTANT_U64);
    expect(kit.named).toEqual([]);
    expect(kit.groups[0]).toMatchObject({
      count: 5,
      maxRarity: 0,
      upgrades: { Хорошее: 1, Лучшее: 0 },
    });
  });
});

describe('One group check (ceiling on base rarity, before the group upgrades)', () => {
  it('regression 1: base 2 fails in «Обычное», passes picked at once in «Низкое» as 2 − 1 = 1', () => {
    expect(item('Генератор помех').rarity).toBe(2);
    const normal = checkKitGroup(ceiling1, [pick('Генератор помех')]);
    expect(normal.ok).toBe(false);
    expect(normal.problems.map((p) => p.code)).toEqual(['over-ceiling']);
    const low = checkKitGroup(ceiling1, [pick('Генератор помех', 'Низкое')]);
    expect(low.ok).toBe(true);
    expect(low.picks[0]).toMatchObject({
      quality: 'Низкое',
      admissionRarity: 1,
      finalRarity: 1,
      admitted: true,
    });
    expect(admissibleQualities(ceiling1, item('Генератор помех'))).toEqual(['Низкое']);
  });
  it('regression 2: base 1 passes, then a group upgrade gives good (2) or best (3) — not re-checked', () => {
    expect(item('Гравишют').rarity).toBe(1);
    const good = checkKitGroup(ceiling1, [pick('Гравишют', 'Хорошее')]);
    expect(good.ok).toBe(true);
    expect(good.picks[0]).toMatchObject({ admissionRarity: 1, finalRarity: 2, admitted: true });
    const best = checkKitGroup(ceiling1, [pick('Гравишют', 'Лучшее')]);
    expect(best.ok).toBe(true);
    expect(best.picks[0]).toMatchObject({ admissionRarity: 1, finalRarity: 3, admitted: true });
  });
  it('NOT confirmed by the author: admitted only through «Низкое», then upgraded — reported apart', () => {
    for (const q of ['Хорошее', 'Лучшее'] as const) {
      const r = checkKitGroup(ceiling1, [pick('Генератор помех', q)]);
      expect(r.ok).toBe(false);
      expect(r.problems.map((p) => p.code)).toEqual(['low-then-upgrade-unconfirmed']);
      expect(r.picks[0]?.admitted).toBe(false);
    }
  });
  it('an empty or text rarity is never taken against a numeric ceiling', () => {
    for (const name of ['Слух хищника', 'Антидот', 'Дар Неприкосаемых']) {
      expect(admissibleQualities(ceiling1, item(name))).toEqual([]);
      const r = checkKitGroup(ceiling1, [pick(name, 'Низкое')]);
      expect(r.problems.map((p) => p.code)).toEqual(['rarity-undefined']);
    }
  });
});

describe('Человек A37 as written: five picks, 1 best + 2 good, «Вокс-бусина» apart', () => {
  const kit = parseStartingKit(HUMAN_A37);
  const group = kit.groups[0]!;
  const picks = [
    pick('Гравишют', 'Лучшее'),
    pick('Аварийный набор', 'Хорошее'),
    pick('Аудио-анализатор', 'Хорошее'),
    pick('Комби-инструмент'),
    pick('Фонарик'),
  ];
  it('three base-1 items get best and good: final 3, 2, 2 are shown, never re-checked', () => {
    const r = checkKitGroup(group, picks);
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.picks.map((p) => [p.item.name, p.quality, p.admissionRarity, p.finalRarity])).toEqual([
      ['Гравишют', 'Лучшее', 1, 3],
      ['Аварийный набор', 'Хорошее', 1, 2],
      ['Аудио-анализатор', 'Хорошее', 1, 2],
      ['Комби-инструмент', 'Обычное', 0, 0],
      ['Фонарик', 'Обычное', -2, -2],
    ]);
  });
  it('«Вокс-бусина» does not take a place: five picks are still required', () => {
    expect(kit.named).toEqual(['Вокс-бусина']);
    const four = checkKitGroup(group, picks.slice(0, 4));
    expect(four.problems.map((p) => p.code)).toEqual(['count']);
  });
  it('upgrade places are not moved between qualities: 3 good with 0 best is over the places', () => {
    const r = checkKitGroup(group, [
      pick('Гравишют', 'Хорошее'),
      pick('Аварийный набор', 'Хорошее'),
      pick('Аудио-анализатор', 'Хорошее'),
      pick('Комби-инструмент'),
      pick('Фонарик'),
    ]);
    expect(r.problems.map((p) => p.code)).toEqual(['upgrades-exceeded']);
  });
  it('raised quality is not required: five items in «Обычное» are valid', () => {
    const r = checkKitGroup(
      group,
      picks.map((p) => ({ ...p, quality: 'Обычное' as const })),
    );
    expect(r.ok).toBe(true);
  });
  it('no category in the wording: any fitting Arsenal item, a weapon and several armours included', () => {
    const laspistol = arsenal.weapons.find((w) => w.name === 'Лазпистолет')!;
    // «Броня» keeps rarity as text: read it with the same plain-number rule.
    const asCandidate = (x: {
      id: string;
      name: string;
      sheet: string;
      rarity: number | string | null;
    }): KitCandidate => ({
      id: x.id,
      name: x.name,
      sheet: x.sheet,
      rarity: typeof x.rarity === 'string' ? parseRarity(x.rarity) : x.rarity,
    });
    const armours = arsenal.armour
      .map(asCandidate)
      .filter((a) => a.rarity !== null && a.rarity <= 1)
      .slice(0, 3);
    const r = checkKitGroup(group, [
      { item: asCandidate(laspistol), quality: 'Лучшее' },
      ...armours.slice(0, 2).map((a) => ({ item: a, quality: 'Хорошее' as const })),
      { item: armours[2]!, quality: 'Обычное' },
      pick('Фонарик'),
    ]);
    expect(r.problems).toEqual([]);
  });
});

describe('Зверолюд A64 as written', () => {
  it('three picks; «Вокс-бусина» is given beyond them', () => {
    const kit = parseStartingKit(BEASTMAN_A64);
    const r = checkKitGroup(kit.groups[0]!, [
      pick('Гравишют', 'Лучшее'),
      pick('Аварийный набор', 'Хорошее'),
      pick('Фонарик'),
    ]);
    expect(r.ok).toBe(true);
    expect(kit.named).toEqual(['Вокс-бусина']);
    const withVox = checkKitGroup(kit.groups[0]!, [
      pick('Гравишют'),
      pick('Аварийный набор'),
      pick('Фонарик'),
      pick('Вокс-бусина'),
    ]);
    expect(withVox.problems.map((p) => p.code)).toEqual(['count']);
  });
});
