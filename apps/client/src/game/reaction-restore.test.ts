import { describe, expect, it } from 'vitest';
import { createBattle } from './model';
import { emptyCharacter, type CharacterDocument } from './character';
import { matchWeaponByName } from './arsenal';
import {
  attack,
  continueAfterWatch,
  declareOverwatch,
  getEngine,
  magStatus,
  moveActor,
  nextTurn,
  pendingWatch,
  startCombat,
  takeWeapon,
  turnInfo,
  weaponInHand,
  weaponState,
} from './engine';
import { fixedDice } from './dice';
import { exportReplay, importReplay } from './replay';

// Author, 2026-12-04: the shared Reaction pool comes back at the start of the actor's own turn
// (not for everyone at the start of the round). The repeated «Дозор» works again.
type W = CharacterDocument['weapons'][number];
const roll = { roll: (s: number) => (s === 100 ? 50 : 1) };
const autogun = matchWeaponByName('Автоган')!;
const withMag: Partial<W> = { mods: ['Маг-ускорение'], magSource: 'Лаз:Стандартная' };

/** Shooter `s` (Автоган, first in the order) and the enemy `t` 10 m to the east. */
const scene = (weapon: Partial<W>) => {
  const b = createBattle([
    {
      character: {
        ...emptyCharacter('s', 'Стрелок'),
        weapons: [{ name: autogun.name, ref: autogun.id, ...weapon }],
      },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 15.5, y: 10.5 }, id: 't' },
  ]);
  if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
  startCombat(b, fixedDice('10:9,10:2'));
  expect(turnInfo(b).active).toBe('s');
  return b;
};
const reaction = (b: ReturnType<typeof scene>, id = 's') => turnInfo(b).reactions[id] ?? 0;
let n = 0;
/** One «Дозор» cycle: declare (first action of the turn), the enemy steps in, the shot. */
const cycle = (b: ReturnType<typeof scene>, power?: string) => {
  const i = n++;
  declareOverwatch(b, {
    id: `ow${i}`,
    actor: 's',
    weapon: 's:0',
    mode: 'single',
    heading: 0,
    triggers: ['move'],
    ...(power ? { power } : {}),
  });
  nextTurn(b, roll);
  expect(turnInfo(b).active).toBe('t');
  moveActor(b, { id: `m${i}`, actor: 't', mode: 'half-move', to: { x: 14.5, y: 10.5 } });
  expect(pendingWatch(b)).toMatchObject({ watcher: 's', actor: 't', fired: false });
  attack(
    b,
    {
      id: `shot${i}`,
      actor: 's',
      target: 't',
      weapon: 's:0',
      mode: 'single',
      overwatch: true,
      targetActivity: 'PHYSICAL_ACTION',
      defense: 'DECLINE',
      answers: { 'cover:t': 0 },
    },
    roll,
  );
  expect(reaction(b)).toBe(0); // the shot spends the reaction
  continueAfterWatch(b, { actor: 't', stop: true });
  nextTurn(b, roll); // → the shooter's own turn
  expect(turnInfo(b).active).toBe('s');
};

describe('Reaction restore at the start of the own turn', () => {
  for (const [label, weapon, power] of [
    ['without the module', { mods: [] }, undefined],
    ['with «Маг-ускорение»', withMag, 'Мин'],
  ] as const) {
    it(`repeated «Дозор» in one battle — ${label}`, () => {
      const b = scene(weapon);
      cycle(b, power);
      // The own turn starts with the reaction back: the second watch offers the shot again.
      expect(reaction(b)).toBe(1);
      cycle(b, power);
      expect(reaction(b)).toBe(1);
      expect(weaponState(b, 's:0').rounds).toBe(28);
      if (power) expect(magStatus(b, 's:0')!.left).toBe(60 - 2 * 12); // spent only at the shots
    });
  }

  it('a late actor does not get it back from the new round alone, only at its own turn', () => {
    // Order t (9), s (5), u (2): s watches, u steps in during round 1 and s shoots.
    const b = createBattle([
      { character: emptyCharacter('t', 'Первый'), side: 'b', at: { x: 5.5, y: 3.5 }, id: 't' },
      {
        character: {
          ...emptyCharacter('s', 'Стрелок'),
          weapons: [{ name: autogun.name, ref: autogun.id, mods: [] }],
        },
        side: 'a',
        at: { x: 5.5, y: 10.5 },
        id: 's',
      },
      { character: emptyCharacter('u', 'Враг'), side: 'b', at: { x: 15.5, y: 10.5 }, id: 'u' },
    ]);
    if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
    startCombat(b, fixedDice('10:9,10:5,10:2'));
    expect(turnInfo(b).order).toEqual(['t', 's', 'u']);
    nextTurn(b, roll); // t passes
    expect(turnInfo(b).active).toBe('s');
    declareOverwatch(b, {
      id: 'ow',
      actor: 's',
      weapon: 's:0',
      mode: 'single',
      heading: 0,
      triggers: ['move'],
    });
    nextTurn(b, roll);
    moveActor(b, { id: 'm', actor: 'u', mode: 'half-move', to: { x: 14.5, y: 10.5 } });
    attack(
      b,
      {
        id: 'shot',
        actor: 's',
        target: 'u',
        weapon: 's:0',
        mode: 'single',
        overwatch: true,
        targetActivity: 'PHYSICAL_ACTION',
        defense: 'DECLINE',
        answers: { 'cover:u': 0 },
      },
      roll,
    );
    continueAfterWatch(b, { actor: 'u', stop: true });
    expect(reaction(b)).toBe(0);
    const round = getEngine(b).wounds.combat.session.roundNumber;
    nextTurn(b, roll); // round 2, t's turn
    expect(getEngine(b).wounds.combat.session.roundNumber).toBe(round + 1);
    expect(turnInfo(b).active).toBe('t');
    expect(reaction(b)).toBe(0); // the round changed, but it is not s's turn yet
    nextTurn(b, roll);
    expect(turnInfo(b).active).toBe('s');
    expect(reaction(b)).toBe(1);
  });

  it('no early or repeated restore: a repeated shot command and actions in the turn give nothing', () => {
    const b = scene({ mods: [] });
    cycle(b);
    // In the own turn the reaction is back once; a resent old shot is refused, nothing changes.
    expect(() =>
      attack(
        b,
        {
          id: 'shot' + (n - 1),
          actor: 's',
          target: 't',
          weapon: 's:0',
          mode: 'single',
          overwatch: true,
          targetActivity: 'PHYSICAL_ACTION',
          defense: 'DECLINE',
        },
        roll,
      ),
    ).toThrow();
    expect(reaction(b)).toBe(1);
    expect(getEngine(b).wounds.combat.session.turn!.reactions.remaining).toBe(1); // in sync
    // The enemy's turn: s keeps what it has; t's own pool is its own.
    nextTurn(b, roll);
    expect(turnInfo(b).active).toBe('t');
    expect(reaction(b)).toBe(1);
  });

  it('a replay repeats both watches, the reactions and the charge', () => {
    const b = scene(withMag);
    cycle(b, 'Мин');
    cycle(b, 'Мин');
    const again = importReplay(exportReplay(b));
    expect(turnInfo(again).reactions).toEqual(turnInfo(b).reactions);
    expect(again.positions).toEqual(b.positions);
    expect(magStatus(again, 's:0')!.left).toBe(36);
    expect(weaponState(again, 's:0').rounds).toBe(28);
  });
});
