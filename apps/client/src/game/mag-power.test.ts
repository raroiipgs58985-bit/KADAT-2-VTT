import { describe, expect, it } from 'vitest';
import { createBattle, weaponOf } from './model';
import { emptyCharacter, type CharacterDocument } from './character';
import { matchWeaponByName } from './arsenal';
import {
  attack,
  getEngine,
  magStatus,
  nextTurn,
  poweredWeapon,
  previewAttack,
  startCombat,
  takeWeapon,
  weaponInHand,
  weaponState,
} from './engine';
import { fixedDice } from './dice';
import { parseCharacterFile, serializeCharacter } from './character-file';
import fixture from './fixtures/generator-human-a37.json';
import { characterFromGenerator, type GeneratorCharacter } from './generator-import';

// «Маг-ускорение» power (author, 2026-12-04): its own lasgun battery or power pack, 12 (П/ОС)
// or 20 (ТО/СТ) charges per round on top of the ammunition; «Выкл.» — no effects, no charges.
type W = CharacterDocument['weapons'][number];
const scene = (weapon: Partial<W> & { mods: string[] }, name = 'Автоган') => {
  const w = matchWeaponByName(name)!;
  const b = createBattle([
    {
      character: {
        ...emptyCharacter('s', 'Стрелок'),
        weapons: [{ name: w.name, ref: w.id, ...weapon }],
      },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 15.5, y: 10.5 }, id: 't' },
  ]);
  if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
};
const roll = { roll: (s: number) => (s === 100 ? 50 : 1) };
let n = 0;
/** One attack of the shooter, then the turn comes back to it. */
const fire = (
  b: ReturnType<typeof scene>,
  extra: { power?: string; mode?: 'single' | 'short-burst' | 'full-auto' } = {},
) => {
  const cmd = {
    id: `shot${n++}`,
    actor: 's',
    target: 't',
    weapon: 's:0',
    targetActivity: 'REST' as const,
    defense: 'DECLINE' as const,
    answers: { 'cover:t': 0 },
    ...extra,
  };
  const r = attack(b, cmd, roll);
  if ((r as { status: string }).status !== 'RESOLVED')
    throw new Error(JSON.stringify(r).slice(0, 400));
  nextTurn(b, roll);
  nextTurn(b, roll);
  return r;
};
const charge = (b: ReturnType<typeof scene>) => magStatus(b, 's:0')!.left;

describe('«Маг-ускорение» power and «Выкл.»', () => {
  it('connected standard battery (60): 12 per round; single and burst spend per round', () => {
    const b = scene({ mods: ['Маг-ускорение'], magSource: 'Лаз:Стандартная' });
    expect(magStatus(b, 's:0')).toMatchObject({ cost: 12, left: 60, shots: 5 });
    fire(b, { power: 'Мин' });
    expect(charge(b)).toBe(48);
    expect(weaponState(b, 's:0').rounds).toBe(29); // the ammunition as before
    fire(b, { power: 'Средний', mode: 'short-burst' });
    expect(charge(b)).toBe(12);
    expect(weaponState(b, 's:0').rounds).toBe(26);
  });
  it('not enough charge: the enhanced profile is refused with the reason; «Выкл.» fires', () => {
    const b = scene({ mods: ['Маг-ускорение'], magSource: 'Лаз:Одноразовая' }); // 20: 1 shot, 8 rest
    expect(magStatus(b, 's:0')).toMatchObject({ left: 20, shots: 1 });
    const burst = previewAttack(b, {
      id: 'p',
      actor: 's',
      target: 't',
      weapon: 's:0',
      targetActivity: 'REST',
      defense: 'DECLINE',
      power: 'Макс',
      mode: 'short-burst',
    });
    expect(burst.status).toBe('unavailable');
    expect(burst.status === 'unavailable' && burst.reason).toMatch(
      /хватит на 1 выстр\. \(20 зар\., 12 на выстрел\), а нужно 3 — выберите «Выкл\.»/,
    );
    expect(() => fire(b, { power: 'Макс', mode: 'short-burst' })).toThrow(/хватит на 1 выстр/);
    expect(charge(b)).toBe(20);
    expect(weaponState(b, 's:0').rounds).toBe(30); // refused — nothing spent
  });
  it('an empty source: refused; the rest stays; «Выкл.» spends ammunition only', () => {
    const b = scene({ mods: ['Маг-ускорение'], magSource: 'Лаз:Одноразовая' });
    fire(b, { power: 'Макс' });
    expect(charge(b)).toBe(8); // the rest stays
    expect(() => fire(b, { power: 'Мин' })).toThrow(/разряжен \(8 зар\., нужно 12 на выстрел\)/);
    fire(b, { power: 'Выкл.' });
    expect(charge(b)).toBe(8);
    expect(weaponState(b, 's:0').rounds).toBe(28);
  });
  it('no source connected: modes refused; without a choice the weapon fires «Выкл.»', () => {
    const b = scene({ mods: ['Маг-ускорение'] });
    expect(magStatus(b, 's:0')).toMatchObject({ source: null, left: 0, shots: 0 });
    expect(() => fire(b, { power: 'Мин' })).toThrow(/не подключён источник питания/);
    expect(poweredWeapon(b, 's:0')!.damageText).toBe('1к10+3 У');
    fire(b);
    expect(weaponState(b, 's:0').rounds).toBe(29);
    expect(getEngine(b).magCharge).toBeUndefined();
  });
  it('«Выкл.»: no constant effects either (ТО/СТ р/о and «Батарея (3)»); other mods stay', () => {
    const heavy = scene(
      { mods: ['Маг-ускорение'], magSource: 'Лаз:Силовой блок' },
      'Тяжелый стаббер',
    );
    expect(magStatus(heavy, 's:0')).toMatchObject({ cost: 20, left: 2000, shots: 100 });
    expect(weaponOf(heavy, 's:0')!.arsenal!.rof).toEqual({ single: 1, short: 2, long: 5 });
    const off = poweredWeapon(heavy, 's:0', 'Выкл.')!;
    expect(off.rof).toEqual({ single: 1, short: 3, long: 10 });
    expect(off.properties.map((p) => p.raw)).not.toContain('Батарея (3)');
    expect(off.damageText).toBe('1к10+7 У');
    // Another attachment keeps acting when the accelerator is off.
    const b = scene({ mods: ['Маг-ускорение', 'Компактная версия'], magSource: 'Лаз:Стандартная' });
    const compactOff = poweredWeapon(b, 's:0', 'Выкл.')!;
    expect([compactOff.range.meters, compactOff.damageText]).toEqual([67, '1к10+2 У']);
    expect(poweredWeapon(b, 's:0', 'Мин')!.damageText).toBe('1к10+3 У');
  });
  it('the range rule is unchanged: +50 m on the current range', () => {
    const b = scene({ mods: ['Маг-ускорение'], magSource: 'Лаз:Стандартная' });
    expect(poweredWeapon(b, 's:0', 'Мин')!.range.meters).toBe(150);
  });
});

describe('«Маг-ускорение» source in files', () => {
  const autogun = matchWeaponByName('Автоган')!;
  const doc: CharacterDocument = {
    ...emptyCharacter('m', 'Стрелок'),
    weapons: [
      {
        name: 'Ускоренный',
        ref: autogun.id,
        mods: ['Маг-ускорение'],
        magSource: 'Лаз:Увеличенная',
      },
    ],
  };
  it('the connected source survives save → open', () => {
    const opened = parseCharacterFile(serializeCharacter(doc));
    expect(opened.weapons[0]!.magSource).toBe('Лаз:Увеличенная');
    expect(serializeCharacter(opened)).toBe(serializeCharacter(doc));
  });
  it('a source without the module or an unknown source is refused', () => {
    const noMod = JSON.parse(serializeCharacter(doc));
    noMod.character.weapons[0].mods = [];
    expect(() => parseCharacterFile(JSON.stringify(noMod))).toThrow();
    const bad = JSON.parse(serializeCharacter(doc));
    bad.character.weapons[0].magSource = 'Лаз:Вспышка';
    expect(() => parseCharacterFile(JSON.stringify(bad))).toThrow();
  });
  it('the generator workshop hands the source over', () => {
    const c = characterFromGenerator(
      {
        ...(fixture as unknown as GeneratorCharacter),
        weapons: [
          {
            name: 'У',
            ref: autogun.id,
            mods: ['Маг-ускорение'],
            magSource: 'Лаз:Малый силовой блок',
          },
          { name: 'Без модуля', ref: autogun.id, mods: [], magSource: 'Лаз:Стандартная' },
        ],
      },
      'g',
    );
    expect(c.weapons.find((w) => w.name === 'У')!.magSource).toBe('Лаз:Малый силовой блок');
    expect(c.weapons.find((w) => w.name === 'Без модуля')).not.toHaveProperty('magSource');
  });
});
