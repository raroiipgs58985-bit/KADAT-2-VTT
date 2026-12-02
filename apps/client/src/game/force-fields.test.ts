import { describe, expect, it } from 'vitest';
import { createBattle } from './model';
import { emptyCharacter } from './character';
import { arsenal, matchWeaponByName } from './arsenal';
import { attack, getEngine, startCombat, takeWeapon, weaponInHand } from './engine';
import { fixedDice } from './dice';

// Ruling 204: personal force fields — the field first, then the armour.
const fieldId = (name: string) => arsenal.fields.find((f) => f.name.trim() === name)!.id;
const duel = (field: string) => {
  const las = matchWeaponByName('Лазган')!;
  const b = createBattle([
    {
      character: { ...emptyCharacter('s', 'Стрелок'), weapons: [{ name: las.name, ref: las.id }] },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    {
      character: { ...emptyCharacter('t', 'Цель'), forceField: fieldId(field) },
      side: 'b',
      at: { x: 15.5, y: 10.5 },
      id: 't',
    },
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

describe('personal force fields (ruling 204)', () => {
  it('«Рефрактерное поле»: −(3к10+5) before the armour', () => {
    const b = duel('Рефрактерное поле');
    attack(b, shot, { roll: (s: number) => (s === 100 ? 5 : 3) });
    expect(getEngine(b).wounds.actors['t']!.damageTaken).toBe(0);
    expect(JSON.stringify(b.log.at(-1))).toContain('Рефрактерное поле: урон −14');
  });
  it('«Конверсионное поле»: 1–50 cancels the attack', () => {
    const b = duel('Конверсионное поле');
    let d100 = 0;
    attack(b, shot, { roll: (s: number) => (s === 100 ? (d100++ === 0 ? 5 : 30) : 9) });
    expect(getEngine(b).wounds.actors['t']!.damageTaken).toBe(0);
    expect(JSON.stringify(b.log.at(-1))).toContain('попадание отменено');
  });
  it('without a field the same shot wounds', () => {
    const las = matchWeaponByName('Лазган')!;
    const b = createBattle([
      {
        character: {
          ...emptyCharacter('s', 'Стрелок'),
          weapons: [{ name: las.name, ref: las.id }],
        },
        side: 'a',
        at: { x: 5.5, y: 10.5 },
        id: 's',
      },
      { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 15.5, y: 10.5 }, id: 't' },
    ]);
    if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
    startCombat(b, fixedDice('10:9,10:2'));
    attack(b, shot, { roll: (s: number) => (s === 100 ? 5 : 9) });
    expect(getEngine(b).wounds.actors['t']!.damageTaken).toBeGreaterThan(0);
  });
  it('refractor patterns (ruling 205): Механикус +5 for a neighbour of the same pattern', () => {
    const las = matchWeaponByName('Лазган')!;
    const mech = (id: string) => ({
      ...emptyCharacter(id, id),
      forceField: fieldId('Рефрактерное поле'),
      forceFieldPattern: 'Механикус' as const,
    });
    const b = createBattle([
      {
        character: {
          ...emptyCharacter('s', 'Стрелок'),
          weapons: [{ name: las.name, ref: las.id }],
        },
        side: 'a',
        at: { x: 5.5, y: 10.5 },
        id: 's',
      },
      { character: mech('t'), side: 'b', at: { x: 15.5, y: 10.5 }, id: 't' },
      { character: mech('u'), side: 'b', at: { x: 17.5, y: 10.5 }, id: 'u' },
    ]);
    if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
    startCombat(b, fixedDice('10:9,10:5,10:2'));
    attack(b, shot, { roll: (s: number) => (s === 100 ? 5 : 3) });
    expect(JSON.stringify(b.log.at(-1))).toContain('урон −19, из них синергия +5');
  });
});
