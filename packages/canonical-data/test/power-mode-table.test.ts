import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ArsenalDataset } from '../src/arsenal.js';
import { powerModeTable } from '../src/power-mode-table.js';
import {
  applyPowerMode,
  attachmentRow,
  attachmentsFor,
  buildWeapon,
  powerModes,
} from '../src/weapon-mods.js';

const arsenal = JSON.parse(
  readFileSync(new URL('../dataset/arsenal.json', import.meta.url), 'utf8'),
) as ArsenalDataset;
const weapon = (id: string) => arsenal.weapons.find((w) => w.id === id)!;
const table = (id: string, pattern: string | null = null, mods: string[] = []) => {
  const base = weapon(id);
  const built = buildWeapon(arsenal, base, mods, pattern).weapon;
  return powerModeTable(arsenal, base, built, mods, pattern);
};
const col = (
  t: NonNullable<ReturnType<typeof table>>,
  c: 'range' | 'rof' | 'damage' | 'penetration',
) => t.rows.map((r) => r[c]);

describe('РМ (Свойства оружия, строка 70)', () => {
  it('lasgun: штатный (= минимальный), усиленный +50 м +1/+1 ×2, максимальный +100 м +2/+2 ×4', () => {
    const t = table('Лаз:Лазган')!;
    expect(t.rows.map((r) => [r.name, r.ammo])).toEqual([
      ['Штатный', 1],
      ['Усиленный', 2],
      ['Максимальный', 4],
    ]);
    expect(col(t, 'range')).toEqual(['100 м', '150 м', '200 м']);
    expect(col(t, 'damage')).toEqual(['1к10+3 Э', '1к10+4 Э', '1к10+5 Э']);
    expect(col(t, 'penetration')).toEqual(['1', '2', '3']);
    expect(t.rows[2]!.traits).toContain('+Разрывное');
    // Р/о is the same in every mode: no column for it.
    expect(t.columns).not.toContain('rof');
    expect(t.sources[0]).toBe('«Регулировка мощности» — Свойства оружия, строка 70');
    expect(t.baseModes).toBeNull();
  });
});

describe('Patterns change the modes differently (not unified)', () => {
  it('«Люций» (Лаз, строка 36): only the maximal mode; the bare weapon has three', () => {
    const t = table('Лаз:Лазган', 'Лаз:Люций')!;
    expect(t.rows.map((r) => r.name)).toEqual(['Максимальный']);
    expect(t.baseModes).toEqual(['Штатный ×1', 'Усиленный ×2', 'Максимальный ×4']);
    expect(t.sources).toContain('паттерн «Люций» — Лаз, строка 36');
  });
  it('«Триплекс-Фолл» (строка 39): усиленный 1/-/- +100 м Точное; максимальный +50 м', () => {
    const t = table('Лаз:Лазган', 'Лаз:Триплекс-Фолл')!;
    expect(col(t, 'rof')).toEqual(['1/3/-', '1/-/-', '1/3/-']);
    expect(col(t, 'range')).toEqual(['100 м', '250 м', '250 м']);
    expect(t.rows[1]!.traits).toContain('+Точное');
    expect(t.rows[2]!.traits).toEqual(expect.arrayContaining(['+Проверенное (5)', '+Разящее']));
  });
  it('«Солекс» (строка 44): расход ×2 всегда; выше штатного — Перегрев', () => {
    const t = table('Лаз:Лазган', 'Лаз:Солекс')!;
    expect(t.rows.map((r) => r.ammo)).toEqual([2, 4, 8]);
    expect(t.rows[1]!.traits).toContain('+Перегрев');
  });
});

describe('РМП (строка 71) and the plasma patterns', () => {
  it('plasma gun: min 1/3/5 −1к10 /3; max 1/-/- +100 м +1к10 +2 ББ ×3', () => {
    const t = table('Плазма:Плазмоган')!;
    expect(t.rows.map((r) => [r.name, r.ammo])).toEqual([
      ['Минимальный', 1 / 3],
      ['Стандартный', 1],
      ['Максимальный', 3],
    ]);
    expect(col(t, 'rof')).toEqual(['1/3/5', '1/2/-', '1/-/-']);
    expect(col(t, 'damage')).toEqual(['1к10+7 Э', '2к10+7 Э', '3к10+7 Э']);
    expect(col(t, 'penetration')).toEqual(['8', '8', '10']);
  });
  it('«Кловис» (Плазма, строка 21): максимальный р/о 1/3/-', () => {
    expect(col(table('Плазма:Плазмоган', 'Плазма:Кловис')!, 'rof')).toEqual([
      '1/3/5',
      '1/3/5',
      '1/3/-',
    ]);
  });
});

describe('Gaps are listed, not filled in', () => {
  it('hot-shot: no own cell; three possible sources named with rows, none assigned', () => {
    const t = table('Лаз:Хот-шот лазган')!;
    const g = t.gaps.join(' ');
    expect(g).toMatch(/отдельной ячейки нет/);
    expect(g).toMatch(/строка 59/);
    expect(g).toMatch(/строка 58/);
    expect(g).toMatch(/строка 56/);
    expect(g).toMatch(/не подтверждено/);
  });
  it('a weapon without modes has no table', () => {
    expect(table('Болт:Болтер')).toBeNull();
    expect(table('ХТХ и примитив:Цепной меч')).toBeNull();
  });
});

describe('Reference row', () => {
  it('«Люций»: the only mode is compared with the profile without a mode', () => {
    const t = table('Лаз:Лазган', 'Лаз:Люций')!;
    expect(t.reference).not.toBeNull();
    expect(t.reference!.range).toBe('100 м');
    expect(col(t, 'range')).toEqual(['200 м']);
    expect(t.columns).toEqual(expect.arrayContaining(['range', 'damage', 'penetration']));
  });
  it('a weapon with a plain mode has no reference row', () => {
    expect(table('Лаз:Лазган')!.reference).toBeNull();
  });
});

describe('The item profile wins over the general rule (Плазма, строка 15)', () => {
  it('Плазменный инжектор: max р/о 1/2/- from the profile; other modes and values general', () => {
    const t = table('Плазма:Плазменный инжектор')!;
    expect(col(t, 'rof')).toEqual(['1/3/5', '1/3/-', '1/2/-']);
    expect(t.rows.map((r) => [r.name, r.ammo])).toEqual([
      ['Минимальный', 1 / 3],
      ['Стандартный', 1],
      ['Максимальный', 3],
    ]);
    expect(t.gaps.join(' ')).not.toMatch(/РМП \(Макс/);
    expect(t.notes.join(' ')).toMatch(
      /Плазма, строка 15.*РМП \(Макс: 1\/2\/-\).*важнее общего правила/,
    );
  });
  it('the same value reaches combat: powerModes → applyPowerMode', () => {
    const inj = weapon('Плазма:Плазменный инжектор');
    const max = powerModes(inj).find((m) => m.name === 'Максимальный')!;
    expect(applyPowerMode(arsenal, inj, max).rof).toEqual({ single: 1, short: 2, long: null });
  });
  it('the plain plasma gun and «Кловис» are unchanged; no other weapon has such a parameter', () => {
    expect(col(table('Плазма:Плазмоган')!, 'rof')).toEqual(['1/3/5', '1/2/-', '1/-/-']);
    expect(col(table('Плазма:Плазмоган', 'Плазма:Кловис')!, 'rof')).toEqual([
      '1/3/5',
      '1/3/5',
      '1/3/-',
    ]);
    expect(table('Плазма:Плазмоган')!.notes).toEqual([]);
    const own = arsenal.weapons.filter((w) =>
      w.properties.some((p) => /^Регулировка мощности/.test(p.property ?? '') && p.param),
    );
    expect(own.map((w) => w.id)).toEqual(['Плазма:Плазменный инжектор']);
  });
});

describe('«Маг-ускорение» (Дополнения к оружию, строки 18–19)', () => {
  it('the row follows the weapon class: П/ОС → row 18, ТО/СТ → row 19', () => {
    const light = attachmentsFor(arsenal, weapon('Стаб и РПУ:Автоган')).find(
      (a) => a.name === 'Маг-ускорение',
    )!;
    const heavy = attachmentsFor(arsenal, weapon('Стаб и РПУ:Тяжелый стаббер')).find(
      (a) => a.name === 'Маг-ускорение',
    )!;
    expect([light.source.row, light.rarity, light.mass]).toEqual([18, 2, '1']);
    expect([heavy.source.row, heavy.rarity, heavy.mass]).toEqual([19, 3, '1/3 массы оружия']);
    expect(
      attachmentRow(arsenal, 'Маг-ускорение', weapon('Болт:Тяжелый болт-пистолет'))!.source.row,
    ).toBe(18);
    expect(attachmentRow(arsenal, 'Маг-ускорение', weapon('Болт:Тяжелый болтер'))!.source.row).toBe(
      19,
    );
  });
  it('П/ОС (row 18): Мин / Средний / Макс; no РМ by analogy; «Батарея (5)» always', () => {
    const t = table('Стаб и РПУ:Автоган', null, ['Маг-ускорение'])!;
    expect(t.rows.map((r) => r.name)).toEqual(['Мин', 'Средний', 'Макс']);
    expect(col(t, 'damage')).toEqual(['1к10+4 У', '1к10+5 У', '1к10+6 У']);
    expect(col(t, 'penetration')).toEqual(['2', '3', '4']);
    expect(col(t, 'range')).toEqual(['150 м', '200 м', '300 м']);
    expect(t.rows[2]!.traits).toEqual(
      expect.arrayContaining([
        '+Бритвенно острое',
        '+Деструктор (1)',
        '+Ненадёжное',
        '+Перезарядка',
      ]),
    );
    expect(t.reference!.damage).toBe('1к10+3 У');
    expect(t.sources).toEqual(['«Маг-ускорение» — Дополнения к оружию, строка 18']);
    expect(t.notes.join(' ')).toMatch(/строка 18\): «Батарея \(5\)»/);
    expect(table('Стаб и РПУ:Автоган')).toBeNull();
  });
  it('ТО/СТ (row 19): Штатный / Перегрузка; р/о −1/−5 (min 2) and «Батарея (3)» always', () => {
    const base = weapon('Стаб и РПУ:Тяжелый стаббер');
    const built = buildWeapon(arsenal, base, ['Маг-ускорение']).weapon;
    expect(built.rof).toEqual({ single: 1, short: 2, long: 5 });
    expect(built.properties.map((p) => p.raw)).toContain('Батарея (3)');
    const t = table('Стаб и РПУ:Тяжелый стаббер', null, ['Маг-ускорение'])!;
    expect(t.rows.map((r) => r.name)).toEqual(['Штатный', 'Перегрузка']);
    expect(col(t, 'rof')).toEqual(['1/2/5', '1/-/-']);
    expect(col(t, 'damage')).toEqual(['1к10+12 У', '1к10+14 У']);
    expect(col(t, 'penetration')).toEqual(['9', '11']);
    expect(t.sources).toEqual(['«Маг-ускорение» — Дополнения к оружию, строка 19']);
    expect(t.notes.join(' ')).toMatch(/строка 19\): «Батарея \(3\), Режим огня короткой -1/);
  });
});
