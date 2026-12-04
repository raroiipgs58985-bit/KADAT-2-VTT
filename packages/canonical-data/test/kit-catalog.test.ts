import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ArsenalDataset } from '../src/arsenal.js';
import type { GearDataset } from '../src/gear.js';
import { kitCatalog, resolveNamedItem } from '../src/kit-catalog.js';
import { RACE_KITS, raceStartingKit } from '../src/race-kits.js';
import { admissibleQualities, checkKitGroup } from '../src/starting-kit.js';

const gear = JSON.parse(
  readFileSync(new URL('../dataset/arsenal-gear.json', import.meta.url), 'utf8'),
) as GearDataset;
const arsenal = JSON.parse(
  readFileSync(new URL('../dataset/arsenal.json', import.meta.url), 'utf8'),
) as ArsenalDataset;
const catalog = kitCatalog(arsenal, gear);
const byName = (name: string) => {
  const hits = catalog.filter((c) => c.name === name);
  if (hits.length !== 1) throw new Error(`${name}: ${hits.length}`);
  return hits[0]!;
};

describe('Race kit lines of «Кадат (Персонаж)»', () => {
  it('every race of the sheet is read: one group, named items apart', () => {
    expect(RACE_KITS.map((k) => k.race)).toEqual([
      'Человек',
      'Астартес',
      'Зверолюд',
      'Ратлинг',
      'Скват',
      'Огрин',
      'Мутант',
      'Эльдар',
      'Друкхари',
      'Тау',
    ]);
    for (const k of RACE_KITS) {
      const kit = raceStartingKit(k.race)!;
      expect(kit.groups).toHaveLength(1);
      expect(kit.unparsed).toEqual([]);
    }
  });
  it('Человек A37: «Вокс-бусина» beyond five picks up to rarity 1 (2 good, 1 best)', () => {
    const kit = raceStartingKit('Человек')!;
    expect(kit.cell).toBe('A37');
    expect(kit.named).toEqual(['Вокс-бусина']);
    expect(kit.groups[0]).toMatchObject({
      count: 5,
      maxRarity: 1,
      upgrades: { Хорошее: 2, Лучшее: 1 },
    });
  });
  it('Эльдар A89 has 3 good places as in the sheet; Друкхари F89 has 2', () => {
    expect(raceStartingKit('Эльдар')!.groups[0]!.upgrades.Хорошее).toBe(3);
    expect(raceStartingKit('Друкхари')!.groups[0]!.upgrades.Хорошее).toBe(2);
    expect(raceStartingKit('Эльдар')!.named).toEqual(['Камень души', 'амулет общения']);
  });
  it('an unknown race has no kit (nothing is guessed)', () => {
    expect(raceStartingKit('Орк')).toBeNull();
  });
});

describe('Kit catalog', () => {
  it('holds weapons, armour, fields, attachments, ammunition and gear with unique ids', () => {
    const kinds = new Set(catalog.map((c) => c.kind));
    expect([...kinds].sort()).toEqual(
      ['ammunition', 'armour', 'attachment', 'field', 'gear', 'weapon'].sort(),
    );
    const ids = catalog.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('armour rarity written as text becomes a number only when it is a plain number', () => {
    const a = arsenal.armour.find((x) => x.rarity === '2')!;
    expect(catalog.find((c) => c.id === a.id)!.rarity).toBe(2);
  });
  it('«Вокс-бусина» is one gear item: rarity −1, mass as written', () => {
    const r = resolveNamedItem(catalog, 'Вокс-бусина');
    expect(r.item).toMatchObject({ kind: 'gear', rarity: -1, massKg: null, massText: '-' });
    expect(r.quality).toBeNull();
  });
  it('a named item with «… обычного качества» keeps the quality; an unknown name stays unmatched', () => {
    const r = resolveNamedItem(catalog, 'Пустотная броня Родичей обычного качества');
    expect(r).toMatchObject({ name: 'Пустотная броня Родичей', quality: 'Обычное' });
    expect(resolveNamedItem(catalog, 'Болтер и болт-пистолет Астартес').item).toBeNull();
  });
});

describe('Catalog items in the confirmed cases (author decisions 2026-12-03)', () => {
  const group = raceStartingKit('Человек')!.groups[0]!;
  it('ceiling 1: a base-2 item enters only in «Низкое» and stays low', () => {
    const jammer = byName('Генератор помех');
    expect(jammer.rarity).toBe(2);
    expect(admissibleQualities(group, jammer)).toEqual(['Низкое']);
    const r = checkKitGroup(group, [{ item: jammer, quality: 'Низкое' }]);
    expect(r.problems.filter((p) => p.code !== 'count')).toEqual([]);
    expect(r.picks[0]).toMatchObject({ quality: 'Низкое', admissionRarity: 1, finalRarity: 1 });
  });
  it('ceiling 1: a base-1 item takes good / best from the group without a second check', () => {
    const chute = byName('Гравишют');
    expect(chute.rarity).toBe(1);
    const r = checkKitGroup(group, [
      { item: chute, quality: 'Хорошее' },
      { item: byName('Гравишют'), quality: 'Лучшее' },
    ]);
    expect(r.problems.filter((p) => p.code !== 'count')).toEqual([]);
    expect(r.picks.map((p) => p.finalRarity)).toEqual([2, 3]);
  });
});
