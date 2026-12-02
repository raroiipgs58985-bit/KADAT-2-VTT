import { describe, expect, it } from 'vitest';
import { createBattle, weaponOf } from './model';
import { emptyCharacter } from './character';
import { matchWeaponByName } from './arsenal';
import {
  attack,
  bioResonance,
  flechettesLeft,
  getEngine,
  startCombat,
  takeWeapon,
  weaponInHand,
  weaponState,
  plasmaStandard,
  rmpStreak,
  nextTurn,
  braceWeapon,
} from './engine';
import { fixedDice } from './dice';

// Ruling 197: the workshop attachments that act in a fight.
const duel = (weapon: string, mods: string[], distance = 1) => {
  const w = matchWeaponByName(weapon)!;
  const b = createBattle([
    {
      character: { ...emptyCharacter('s', 'Боец'), weapons: [{ name: w.name, ref: w.id, mods }] },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    {
      character: emptyCharacter('t', 'Цель'),
      side: 'b',
      at: { x: 5.5 + distance, y: 10.5 },
      id: 't',
    },
  ]);
  if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
};
const blow = {
  id: 'blow',
  actor: 's',
  target: 't',
  weapon: 's:0',
  targetActivity: 'REST' as const,
  defense: 'DECLINE' as const,
};

describe('workshop attachments in a fight (ruling 197)', () => {
  it('«Зубья-флешеты»: fired with the blow, twice a fight', () => {
    const b = duel('Цепной меч', ['Зубья-флешеты']);
    expect(flechettesLeft(b, getEngine(b), 's:0')).toBe(2);
    attack(b, { ...blow, flechettes: true }, { roll: (s: number) => (s === 100 ? 90 : 3) });
    expect(flechettesLeft(b, getEngine(b), 's:0')).toBe(1);
    expect(JSON.stringify(b.log.at(-1))).toContain('flechettes');
  });
  it('«Аварийные клапаны»: an overheat is vented and the coolant goes out (no one within 5 m)', () => {
    const b = duel('Лаз-мушкет', ['Аварийные клапаны'], 8);
    attack(b, blow, { roll: (s: number) => (s === 100 ? 95 : 3) });
    expect(getEngine(b).overheated?.['s:0']).toBeUndefined();
    expect(getEngine(b).ventsUsed?.['s:0']).toBe(1);
    expect(JSON.stringify(b.log.at(-1))).toContain('"vent"');
  });
  it('«Био-Резонатор» held within 5 m gives organics −10 to the dodge', () => {
    const b = duel('Вибро-меч', ['Био-Резонатор']);
    expect(bioResonance(b, getEngine(b), 't')).toBe(true);
  });
  it('«Подствольный гранатомёт»: a second weapon in the same hands, a grenade of 50 m', () => {
    const w = matchWeaponByName('Лазган')!;
    const b = createBattle([
      {
        character: {
          ...emptyCharacter('s', 'Стрелок'),
          weapons: [
            {
              name: w.name,
              ref: w.id,
              mods: ['Подствольный гранатомёт'],
              underbarrel: 'Взрывчатка:Дым',
            },
          ],
        },
        side: 'a',
        at: { x: 5.5, y: 10.5 },
        id: 's',
      },
      { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 25.5, y: 10.5 }, id: 't' },
    ]);
    if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
    startCombat(b, fixedDice('10:9,10:2'));
    const ub = weaponOf(b, 's:0:ub')!;
    expect(ub.mountedOn).toBe('s:0');
    expect(ub.arsenal!.range.meters).toBe(50);
    expect(weaponInHand(b, 's:0:ub')).toBe(true);
    attack(b, { ...blow, weapon: 's:0:ub' }, { roll: (s: number) => (s === 100 ? 45 : 3) });
    expect(weaponState(b, 's:0:ub').rounds).toBe(0);
    expect(weaponState(b, 's:0').rounds).toBe(60);
  });
  it('Плазма Астартес (ruling 201): 10 shots in the maximal mode, then a jam; back by НС+0', () => {
    const w = matchWeaponByName('Плазменный пистолет паттерна Ризы "Ярость"')!;
    const b = createBattle([
      {
        character: {
          ...emptyCharacter('s', 'Астартес'),
          weapons: [{ name: w.name, ref: w.id, pattern: 'Плазма:Плазменное оружие Астартес' }],
        },
        side: 'a',
        at: { x: 5.5, y: 10.5 },
        id: 's',
      },
      { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 25.5, y: 10.5 }, id: 't' },
    ]);
    if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
    startCombat(b, fixedDice('10:9,10:2'));
    const miss = { roll: (s: number) => (s === 100 ? 90 : 3) };
    attack(b, { ...blow, power: 'Максимальный' }, miss);
    expect(rmpStreak(b, 's:0')).toBe(1);
    expect(() => attack(b, { ...blow, id: 'b2' }, miss)).toThrow(/максимальном режиме РМП/);
    for (let i = 0; i < 2; i++) nextTurn(b, fixedDice(''));
    getEngine(b).rmpStreak = { 's:0': 9 };
    attack(b, { ...blow, id: 'b3', power: 'Максимальный' }, miss);
    expect(rmpStreak(b, 's:0')).toBeNull();
    expect(getEngine(b).wounds.combat.weapons['s:0']!.jammed).toBe(true);
    for (let i = 0; i < 2; i++) nextTurn(b, fixedDice(''));
    getEngine(b).rmpStreak = { 's:0': 3 };
    plasmaStandard(b, { id: 'std', actor: 's', weapon: 's:0' }, { roll: () => 5 });
    expect(rmpStreak(b, 's:0')).toBeNull();
  });
  it('ammunition (ruling 203): «Бласт-модуль» wears the weapon; «А-болт» destroys within 50 m', () => {
    const las = matchWeaponByName('Лазган')!;
    const blastB = createBattle([
      {
        character: {
          ...emptyCharacter('s', 'Стрелок'),
          weapons: [{ name: las.name, ref: las.id, cartridge: 'Лаз:Бласт-модуль' }],
        },
        side: 'a',
        at: { x: 5.5, y: 10.5 },
        id: 's',
      },
      { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 25.5, y: 10.5 }, id: 't' },
    ]);
    if (!weaponInHand(blastB, 's:0')) takeWeapon(blastB, { id: 'take', actor: 's', weapon: 's:0' });
    startCombat(blastB, fixedDice('10:9,10:2'));
    attack(blastB, blow, { roll: (s: number) => (s === 100 ? 90 : 3) });
    expect(getEngine(blastB).blastWorn?.['s:0']).toBe(true);

    const bolter = matchWeaponByName('Болтер')!;
    const b = createBattle([
      {
        character: {
          ...emptyCharacter('s', 'Стрелок'),
          weapons: [{ name: bolter.name, ref: bolter.id, cartridge: 'Болт:А-болт' }],
        },
        side: 'a',
        at: { x: 5.5, y: 10.5 },
        id: 's',
      },
      { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 60.5, y: 10.5 }, id: 't' },
      {
        character: { ...emptyCharacter('u', 'Дальше'), wounds: 200 },
        side: 'b',
        at: { x: 59.5, y: 2.5 },
        id: 'u',
      },
    ]);
    if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
    startCombat(b, fixedDice('10:9,10:5,10:2'));
    expect(weaponOf(b, 's:0')!.combat.some((e) => e.kind === 'annihilation')).toBe(true);
    attack(b, blow, { roll: (s: number) => (s === 100 ? 5 : 3) });
    expect(getEngine(b).wounds.actors['t']!.life.status).toBe('DEAD');
    expect(getEngine(b).wounds.actors['u']!.life.status).toBe('DEAD');
    expect(getEngine(b).wounds.actors['s']!.damageTaken).toBeGreaterThan(0);
  });
  it('scatter (ruling 206): every missed shot of a burst with «Взрыв» lands on its own', () => {
    const hb = matchWeaponByName('Тяжелый болтер')!;
    const b = createBattle([
      {
        character: { ...emptyCharacter('s', 'Стрелок'), weapons: [{ name: hb.name, ref: hb.id }] },
        side: 'a',
        at: { x: 2.5, y: 2.5 },
        id: 's',
      },
      { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 17.5, y: 17.5 }, id: 't' },
    ]);
    if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
    startCombat(b, fixedDice('10:9,10:2'));
    braceWeapon(b, { id: 'brace', actor: 's', weapon: 's:0' });
    for (let i = 0; i < 2; i++) nextTurn(b, fixedDice(''));
    attack(b, { ...blow, mode: 'short-burst' }, { roll: (s: number) => (s === 100 ? 90 : 3) });
    // The target is still near the scattered points: the GM is asked about the dodge, and the
    // pending rolls show a direction and a distance for every missed shot.
    const entry = b.log.at(-1)!.detail as { rollPurposes: string[] };
    const shots = hb.rof!.short!;
    expect(entry.rollPurposes.filter((p) => p === 'атака').length).toBe(2 * shots);
  });
});
