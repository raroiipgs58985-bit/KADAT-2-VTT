import { describe, expect, it } from 'vitest';
import { createBattle, placementProblemFor } from './model';
import { emptyCharacter } from './character';
import { matchWeaponByName } from './arsenal';
import {
  barricadeShield,
  coverFor,
  deployShield,
  nextTurn,
  pickUpWeapon,
  removeBarricade,
  startCombat,
  takeWeapon,
  weaponInHand,
} from './engine';
import { fixedDice } from './dice';
import { exportReplay, importReplay } from './replay';

// Ruling 193: a shield with «Крепление» and «Зацепы» stands as a barricade for the Free Action.
const scene = (shieldName = 'Абордажный щит') => {
  const shield = matchWeaponByName(shieldName)!;
  const b = createBattle([
    {
      character: {
        ...emptyCharacter('s', 'Щитоносец'),
        weapons: [{ name: shield.name, ref: shield.id }],
      },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    { character: emptyCharacter('t', 'Противник'), side: 'b', at: { x: 12.5, y: 10.5 }, id: 't' },
  ]);
  if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
};
const deploy = (b: ReturnType<typeof scene>) =>
  deployShield(b, { id: 'dep', actor: 's', weapon: 's:0', col: 6, row: 10, height: 'high' });

describe('shield as a barricade (ruling 193)', () => {
  it('only a shield with «Крепление» and «Зацепы»', () => {
    expect(barricadeShield(scene(), 's:0')).toEqual({ ob: 6 });
    expect(barricadeShield(scene('Панцирный щит'), 's:0')).toBeNull();
  });
  it('stands next to the owner: cover with its ОБ, blocks passage, leaves the hands', () => {
    const b = scene();
    deploy(b);
    expect(weaponInHand(b, 's:0')).toBe(false);
    expect(coverFor(b, 't', 's')).toMatchObject({ ob: 6, label: 'Абордажный щит' });
    expect(placementProblemFor(b, 't', { x: 6.5, y: 10.5 })).not.toBeNull();
    expect(() => pickUpWeapon(b, { id: 'p', actor: 's', weapon: 's:0' })).toThrow(/баррикадой/);
  });
  it('not further than the next cell', () => {
    const b = scene();
    expect(() =>
      deployShield(b, { id: 'd', actor: 's', weapon: 's:0', col: 8, row: 10, height: 'low' }),
    ).toThrow(/соседнюю/);
  });
  it('the owner takes it back in hand', () => {
    const b = scene();
    deploy(b);
    removeBarricade(b, { id: 'r', actor: 's', weapon: 's:0', mode: 'take' });
    expect(weaponInHand(b, 's:0')).toBe(true);
    expect(coverFor(b, 't', 's')).toBeNull();
    expect(importReplay(exportReplay(b)).barricades).toEqual({});
  });
  it('knocked over, it lies in its cell', () => {
    const b = scene();
    deploy(b);
    for (let i = 0; i < 2; i++) nextTurn(b, fixedDice(''));
    removeBarricade(b, { id: 'x', actor: 's', weapon: 's:0', mode: 'topple' });
    expect(b.loose?.['s:0']).toEqual({ x: 6.5, y: 10.5 });
    expect(importReplay(exportReplay(b)).loose?.['s:0']).toEqual({ x: 6.5, y: 10.5 });
  });
});
