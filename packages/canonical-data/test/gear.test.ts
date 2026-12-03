import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  importGear,
  parseGearMass,
  parseRarity,
  type GearDataset,
  type GearSnapshot,
} from '../src/gear.js';

const snapshot = JSON.parse(
  readFileSync(new URL('../sources/arsenal-gear-2026-12-03.json', import.meta.url), 'utf8'),
) as GearSnapshot;
const committed = JSON.parse(
  readFileSync(new URL('../dataset/arsenal-gear.json', import.meta.url), 'utf8'),
) as GearDataset;
const data = importGear(snapshot);
const byName = (name: string) => data.items.filter((i) => i.name === name);

describe('Gear cell readers', () => {
  it('rarity is a number only when written as one', () => {
    expect(parseRarity('-1.0')).toBe(-1);
    expect(parseRarity('2')).toBe(2);
    expect(parseRarity('')).toBeNull();
    expect(parseRarity('-')).toBeNull();
    expect(parseRarity('Редкость вещества (яда, токсина) +1')).toBeNull();
    expect(parseRarity('6 (обстоятельства получения по решению Мастера)')).toBeNull();
  });
  it('mass by the column header', () => {
    expect(parseGearMass('0.5', 'Масса, кг')).toBe(0.5);
    expect(parseGearMass('50.0', 'Масса, грамм')).toBe(0.05);
    expect(parseGearMass('15 кг', 'Масса, грамм')).toBe(15);
    expect(parseGearMass('500 т', 'Масса, кг')).toBe(500000);
    expect(parseGearMass('-', 'Масса, кг')).toBeNull();
  });
});

describe('Arsenal gear dataset («Инструменты и снаряжение», «Химия», «Аугметика»)', () => {
  it('is reproducible: rebuilding from the snapshot gives the committed dataset', () => {
    expect(JSON.parse(JSON.stringify(data))).toEqual(committed);
  });
  it('reads every position of the three sheets', () => {
    const count = (sheet: string) => data.items.filter((i) => i.sheet === sheet).length;
    expect(count('Инструменты и снаряжение')).toBe(97);
    expect(count('Химия')).toBe(42);
    expect(count('Аугметика')).toBe(79);
    expect(new Set(data.items.map((i) => i.id)).size).toBe(data.items.length);
  });
  it('«Вокс-бусина»: «Инструменты и снаряжение» row 16, rarity −1 as written', () => {
    const [vox] = byName('Вокс-бусина');
    expect(vox?.rarity).toEqual({ value: -1, text: '-1' });
    expect(vox?.source).toEqual({ sheet: 'Инструменты и снаряжение', row: 16 });
    expect(vox?.mass).toEqual({ kg: null, text: '-' });
  });
  it('nameless variant rows take the parent name and keep their own rarity (Инфо-планшет 30–32)', () => {
    expect(byName('Инфо-планшет').map((i) => [i.variant, i.rarity.value, i.source.row])).toEqual([
      [1, -2, 30],
      [2, -1, 31],
      [3, 0, 32],
    ]);
  });
  it('empty or text rarity stays null, is reported and is not invented', () => {
    expect(data.issues).toEqual([
      expect.objectContaining({ sheet: 'Химия', row: 6 }),
      expect.objectContaining({ sheet: 'Химия', row: 9 }),
      expect.objectContaining({ sheet: 'Аугметика', row: 65 }),
      expect.objectContaining({ sheet: 'Аугметика', row: 114 }),
    ]);
    expect(byName('Антидот')[0]?.rarity).toEqual({
      value: null,
      text: 'Редкость вещества (яда, токсина) +1',
    });
    expect(byName('Слух хищника')[0]?.rarity).toEqual({ value: null, text: '' });
    expect(byName('Тяжелая серво-турель')[0]?.rarity.value).toBeNull();
  });
  it('headings, alphabet placeholders and continuation lines are not items', () => {
    const names = data.items.map((i) => i.name);
    for (const n of ['Анальгетики', 'Внутренние органы', 'У', 'Ц', '.', 'Название'])
      expect(names).not.toContain(n);
    const servitor = byName('Набор сервиторизации');
    expect(servitor).toHaveLength(1);
    expect(servitor[0]?.fields['Эффекты']).toContain('3) Боевой');
  });
  it('quality columns of «Аугметика» are kept as written', () => {
    const [arm] = byName('Бионическая рука');
    expect(Object.keys(arm?.fields ?? {})).toEqual(
      expect.arrayContaining(['Плохое качество', 'Обычное', 'Хорошее', 'Лучшее', 'Уход']),
    );
    expect(arm?.rarity.value).toBe(0);
  });
});
