import { describe, expect, it } from 'vitest';
import { createBattle, weaponOf } from './model';
import { emptyCharacter } from './character';
import { arsenal, matchWeaponByName, weaponTraits } from './arsenal';
import {
  attack,
  getEngine,
  previewAttack,
  startCombat,
  takeWeapon,
  toggleStock,
  poweredWeapon,
  weaponState,
  weaponInHand,
} from './engine';
import { fixedDice } from './dice';
import { fireModes } from './combatants';
import {
  attachmentsFor,
  buildWeapon,
  patternsFor,
  powerModes,
  ammunitionFor,
  PATTERN_RULES,
} from '../../../../packages/canonical-data/src/weapon-mods';

// Ruling 194: the weapon workshop — attachments and patterns change the Arsenal weapon.
const lasgun = matchWeaponByName('Лазган')!;
const scene = (mods: string[], name = 'Лазган') => {
  const w = matchWeaponByName(name)!;
  const b = createBattle([
    {
      character: {
        ...emptyCharacter('s', 'Стрелок'),
        weapons: [{ name: w.name, ref: w.id, mods }],
      },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 25.5, y: 10.5 }, id: 't' },
  ]);
  if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
};
const shot = {
  id: 'shot',
  actor: 's',
  target: 't',
  weapon: 's:0',
  targetActivity: 'REST' as const,
  defense: 'DECLINE' as const,
};

describe('weapon workshop (ruling 194)', () => {
  it('offers only what fits', () => {
    const names = attachmentsFor(arsenal, lasgun).map((a) => a.name);
    expect(names).toContain('ЛЦУ');
    expect(names).toContain('Гамма-сердечник');
    expect(names).not.toContain('Глушитель');
    expect(names).not.toContain('Моно-заточка');
    expect(patternsFor(arsenal, lasgun).map((p) => p.name)).toContain('Люций');
  });
  it('«Компактная версия»: mass ½, damage −1, range −⅓, magazine ½', () => {
    const r = buildWeapon(arsenal, lasgun, ['Компактная версия']);
    expect(r.weapon.damageText).toBe('1к10+2 Э');
    expect(r.weapon.range.meters).toBe(67);
    expect(r.weapon.magazine).toBe(30);
    expect(r.weapon.mass.kg).toBe(1.5);
    expect(r.notes.some((x) => x.includes('Бдительность'))).toBe(true);
  });
  it('a stub gun with a silencer is «Тихое»', () => {
    const stub = matchWeaponByName('Стаб-пистолет')!;
    const r = buildWeapon(arsenal, stub, ['Глушитель']);
    expect(weaponTraits(r.weapon).traits.map((t) => t.name)).toContain('Тихое');
  });
  it('unfit attachments are refused; unread items are listed, not guessed', () => {
    expect(() => buildWeapon(arsenal, lasgun, ['Моно-заточка'])).toThrow(/не подходит/);
    const r = buildWeapon(arsenal, lasgun, ['Гамма-сердечник']);
    expect(r.weapon.penetration).toBe(3);
    // «Незримое» is no longer open: ruling 213 makes it a combat effect.
    expect(r.open).toEqual([]);
    expect(r.combat).toContainEqual({ kind: 'unseen' });
  });
  it('the battle takes the built profile and the chain', () => {
    const b = scene(['Компактная версия', 'Цепь']);
    expect(weaponOf(b, 's:0')!.arsenal!.magazine).toBe(30);
    expect(weaponOf(b, 's:0')!.sling).toBe(true);
  });
  it('a laser sight gives НС +10 in the attack', () => {
    const p = previewAttack(scene(['ЛЦУ']), shot);
    expect(p.status).toBe('ready');
    if (p.status === 'ready')
      expect(p.modifiers.find((m) => m.label.includes('Прицел'))?.value).toBe(10);
  });
  it('«Символ Святости»: the first jam of the fight does not happen, the second does', () => {
    const b = scene(['Символ Святости']);
    const jamRoll = { roll: (sides: number) => (sides === 100 ? 100 : 1) };
    attack(b, shot, jamRoll);
    expect(getEngine(b).wounds.combat.weapons['s:0']!.jammed).toBe(false);
    expect(getEngine(b).jamSpared?.['s:0']).toBe(true);
  });
  it('power modes (ruling 197): a lasgun at «Максимальный» — +100 m, +2/+2, ×4 charges', () => {
    const b = scene([]);
    expect(weaponOf(b, 's:0')!.powerModes.map((m) => m.name)).toEqual([
      'Штатный',
      'Усиленный',
      'Максимальный',
    ]);
    const max = poweredWeapon(b, 's:0', 'Максимальный')!;
    expect(max.range.meters).toBe(200);
    expect(max.damageText).toBe('1к10+5 Э');
    expect(max.penetration).toBe(3);
    attack(b, { ...shot, power: 'Максимальный' }, { roll: (s: number) => (s === 100 ? 50 : 1) });
    expect(weaponState(b, 's:0').rounds).toBe(56);
  });
  it('the item profile wins (Плазма, строка 15): injector max р/о 1/2/- in battle; others intact', () => {
    const rof = (name: string, power: string, pattern?: string) => {
      const w = matchWeaponByName(name)!;
      const b = createBattle([
        {
          character: {
            ...emptyCharacter('s', 'Стрелок'),
            weapons: [{ name: w.name, ref: w.id, ...(pattern ? { pattern } : {}) }],
          },
          side: 'a',
          at: { x: 5.5, y: 10.5 },
          id: 's',
        },
        { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 25.5, y: 10.5 }, id: 't' },
      ]);
      const p = poweredWeapon(b, 's:0', power)!;
      return { rof: p.rof, modes: fireModes(p).map((m) => m.mode) };
    };
    const inj = rof('Плазменный инжектор', 'Максимальный');
    expect(inj.rof).toEqual({ single: 1, short: 2, long: null });
    expect(inj.modes).toEqual(['single', 'short-burst']);
    expect(rof('Плазменный инжектор', 'Стандартный').rof).toEqual({
      single: 1,
      short: 3,
      long: null,
    });
    expect(rof('Плазменный инжектор', 'Минимальный').rof).toEqual({ single: 1, short: 3, long: 5 });
    expect(rof('Плазмоган', 'Максимальный').rof).toEqual({ single: 1, short: null, long: null });
    expect(rof('Плазмоган', 'Максимальный', 'Плазма:Кловис').rof).toEqual({
      single: 1,
      short: 3,
      long: null,
    });
  });
  it('«Маг-ускорение» row 19 in battle: Штатный 1/2/5 +5, Перегрузка 1/-/- +7; row 18 Мин–Макс', () => {
    const heavy = scene(['Маг-ускорение'], 'Тяжелый стаббер');
    expect(weaponOf(heavy, 's:0')!.powerModes.map((m) => m.name)).toEqual([
      'Штатный',
      'Перегрузка',
    ]);
    expect(weaponOf(heavy, 's:0')!.arsenal!.rof).toEqual({ single: 1, short: 2, long: 5 });
    const over = poweredWeapon(heavy, 's:0', 'Перегрузка')!;
    expect([over.rof, over.damageText, over.penetration]).toEqual([
      { single: 1, short: null, long: null },
      '1к10+14 У',
      11,
    ]);
    // No source connected (author, 2026-12-04): without a choice — «Выкл.», the bare profile.
    expect(poweredWeapon(heavy, 's:0')!.damageText).toBe('1к10+7 У');
    expect(poweredWeapon(heavy, 's:0', 'Штатный')!.damageText).toBe('1к10+12 У');
    const light = scene(['Маг-ускорение'], 'Автоган');
    expect(weaponOf(light, 's:0')!.powerModes.map((m) => m.name)).toEqual([
      'Мин',
      'Средний',
      'Макс',
    ]);
    expect(poweredWeapon(light, 's:0', 'Макс')!.range.meters).toBe(300);
  });
  it('folding stock (ruling 197): folded for the Free Action — НС −5; unfolded — none', () => {
    const b = scene(['Складной приклад']);
    toggleStock(b, { id: 'fold', actor: 's', weapon: 's:0' });
    const p = previewAttack(b, shot);
    expect(
      p.status === 'ready' && p.modifiers.find((m) => m.label.includes('Приклад'))?.value,
    ).toBe(-5);
  });
  it('«Прицел следопыт» lifts the −20 for a target in melee with others (ruling 197)', () => {
    expect(attachmentsFor(arsenal, lasgun).map((a) => a.name)).toContain('Прицел следопыт');
    expect(buildWeapon(arsenal, lasgun, ['Прицел следопыт']).combat).toEqual([
      { kind: 'ignore-engaged' },
    ]);
  });
  it('quality (ruling 196): best melee — tests +10 and +1 damage; poor ranged — «Ненадёжное»', () => {
    const sword = matchWeaponByName('Меч')!;
    const best = buildWeapon(arsenal, sword, [], null, 'Лучшее');
    expect(best.weapon.damage!.modifier).toBe(sword.damage!.modifier + 1);
    expect(best.combat).toEqual([
      { kind: 'ws', value: 10 },
      { kind: 'parry', value: 10 },
    ]);
    // «Надёжное» лазгана и «Ненадёжное» низкого качества гасят друг друга (решение 197).
    const poor = buildWeapon(arsenal, lasgun, [], null, 'Низкое');
    const names = weaponTraits(poor.weapon).traits.map((t) => t.name);
    expect(names).not.toContain('Ненадежное');
    expect(names).not.toContain('Надежное');
    const stub = matchWeaponByName('Стаб-пистолет')!;
    const poorStub = buildWeapon(arsenal, stub, [], null, 'Низкое');
    expect(weaponTraits(poorStub.weapon).traits.map((t) => t.name)).toContain('Ненадежное');
  });
  it('«Микро» — range −¼; «Грозовой генератор» — «Дуга (8/5)» (ruling 196)', () => {
    expect(buildWeapon(arsenal, lasgun, ['Микро']).weapon.range.meters).toBe(75);
    const sword = arsenal.weapons.find((w) => w.name === 'Силовой меч')!;
    const storm = buildWeapon(arsenal, sword, ['Грозовой генератор']);
    expect(weaponTraits(storm.weapon).traits.find((t) => t.name === 'Дуга')).toMatchObject({
      value: 8,
      text: '5',
    });
  });
  it('patterns (ruling 197): «Шотлаз», «Армагеддон», «Востроя» (only the best quality)', () => {
    const shot = buildWeapon(arsenal, lasgun, [], 'Лаз:Шотлаз');
    expect(shot.weapon.range.meters).toBe(20);
    expect(shot.weapon.damageText).toBe('1к10+4 Э');
    expect(shot.weapon.penetration).toBe(2);
    expect(shot.open).toEqual([]);
    const stubPistol = matchWeaponByName('Стаб-пистолет')!;
    const arm = buildWeapon(arsenal, stubPistol, [], 'Стаб и РПУ:Армагеддон');
    expect(arm.weapon.damage!.modifier).toBe(4);
    expect(arm.weapon.penetration).toBe(2);
    const vos = buildWeapon(arsenal, lasgun, [], 'Лаз:Востроя');
    expect(vos.weapon.damage!.modifier).toBe(lasgun.damage!.modifier + 2);
    expect(vos.notes.some((x) => x.includes('«Лучшее»'))).toBe(true);
    expect(vos.combat).toContainEqual({ kind: 'no-jam' });
  });
  it('every pattern has a rule and fits some weapon of its sheet', () => {
    for (const p of arsenal.patterns) {
      const id = `${p.sheet}:${p.name}`;
      expect(PATTERN_RULES[id], id).toBeDefined();
      expect(
        arsenal.weapons.some((w) => w.sheet === p.sheet && PATTERN_RULES[id]!.fits(w)),
        id,
      ).toBe(true);
    }
  });
  it('pattern power modes (ruling 200): Люций — only «Максимальный»; Солекс — ×2, «Ненадёжное» and «Перегрев» above the base', () => {
    expect(powerModes(lasgun, [], 'Лаз:Люций').map((m) => m.name)).toEqual(['Максимальный']);
    const solex = powerModes(lasgun, [], 'Лаз:Солекс');
    expect(solex.map((m) => m.ammo)).toEqual([2, 4, 8]);
    expect(JSON.stringify(solex[1]!.ops)).toContain('Перегрев');
    expect(solex[0]!.ops).toEqual([]);
  });
  it('Разрушитель — «Огненное» +1к10; Восс — mass −20 %, damage −1 always (ruling 200)', () => {
    const flamer = arsenal.weapons.find(
      (w) =>
        w.sheet === 'Термическое оружие' &&
        PATTERN_RULES['Термическое оружие:Разрушитель']!.fits(w),
    )!;
    const before = flamer.properties.find((p) => p.property === 'Огненное')?.param;
    const after = buildWeapon(
      arsenal,
      flamer,
      [],
      'Термическое оружие:Разрушитель',
    ).weapon.properties.find((p) => p.property === 'Огненное')?.param;
    expect(Number(after!.split('к')[0])).toBe(Number(before!.split('к')[0]) + 1);
    const voss = buildWeapon(arsenal, lasgun, [], 'Лаз:Восс').weapon;
    expect(voss.mass.kg).toBe(2.4);
    expect(voss.damage!.modifier).toBe(lasgun.damage!.modifier - 1);
  });
  it('batteries (ruling 202): capacity and properties; power packs by the weapon', () => {
    expect(ammunitionFor(arsenal, lasgun).map((a) => a.name)).toContain('Вспышка');
    const big = buildWeapon(arsenal, lasgun, [], null, 'Обычное', 'Лаз:Увеличенная');
    expect(big.weapon.magazine).toBe(90);
    const hot = matchWeaponByName('Хот-шот лазган')!;
    expect(() => buildWeapon(arsenal, hot, [], null, 'Обычное', 'Лаз:Вспышка')).toThrow(
      /не подходит/,
    );
    expect(buildWeapon(arsenal, hot, [], null, 'Обычное', 'Лаз:Силовой блок').weapon.magazine).toBe(
      250,
    );
    const flash = buildWeapon(arsenal, lasgun, [], null, 'Обычное', 'Лаз:Вспышка').weapon;
    expect(flash.magazine).toBe(1);
    expect(flash.penetration).toBe(lasgun.penetration! + 5);
  });
  it('bolt shells (ruling 202): Крак and Буря', () => {
    const bolter = matchWeaponByName('Болтер')!;
    const krak = buildWeapon(arsenal, bolter, [], null, 'Обычное', 'Болт:Крак').weapon;
    expect(krak.penetration).toBe(bolter.penetration! + 3);
    const traits = weaponTraits(krak).traits;
    expect(traits.find((t) => t.name === 'Взрыв')?.value).toBe(1.5);
    expect(traits.find((t) => t.name === 'Деструктор')?.value).toBe(1);
    const storm = buildWeapon(arsenal, bolter, [], null, 'Обычное', 'Болт:Буря').weapon;
    expect(storm.damage!.type).toBe('Э');
  });
  it('the battle loads the battery: a full magazine of its capacity', () => {
    const w = matchWeaponByName('Лазган')!;
    const b = createBattle([
      {
        character: {
          ...emptyCharacter('s', 'Стрелок'),
          weapons: [{ name: w.name, ref: w.id, cartridge: 'Лаз:Увеличенная' }],
        },
        side: 'a',
        at: { x: 5.5, y: 10.5 },
        id: 's',
      },
      { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 15.5, y: 10.5 }, id: 't' },
    ]);
    startCombat(b, fixedDice('10:9,10:2'));
    expect(weaponState(b, 's:0').rounds).toBe(90);
  });
});
