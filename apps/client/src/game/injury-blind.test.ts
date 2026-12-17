import { planWoundCondition } from '@kadat/rules-engine';
import { expect, it } from 'vitest';
import { describeEntry } from './journal';
import { fixedDice } from './dice';
import {
  attack,
  getEngine,
  previewAttack,
  startCombat,
  plasmaStandard,
  turnAction,
  nextTurn,
} from './engine';
import { createBattle, type Battle } from './model';
import { exportReplay, importReplay } from './replay';

const actor = 'kelus-drakar';
const shot = {
  id: 'shot',
  actor,
  target: 'pak',
  weapon: actor + ':0',
  targetActivity: 'REST' as const,
  defense: 'DECLINE' as const,
  answers: { 'cover:pak': 0 },
};
function scene() {
  const b = createBattle();
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
}
function condition(b: Battle, type: string, rounds?: number) {
  const state = getEngine(b);
  state.wounds = planWoundCondition(
    state.wounds,
    { actorId: actor },
    'eyes',
    type,
    { source: { kind: 'test', id: 'eyes' }, reason: type },
    rounds ? { unit: 'round', amount: rounds } : undefined,
  ).state;
}

it('keeps normal НС and replays at 62', () => {
  const b = scene();
  expect(previewAttack(b, shot)).toMatchObject({ status: 'ready', target: 62 });
  expect(attack(b, shot, fixedDice('100:90')).status).toBe('RESOLVED');
  expect(importReplay(exportReplay(b)).log).toEqual(b.log);
});

it.each(['Blind', 'Blinded'])('preserves Бой вслепую for НР under %s', (type) => {
  const b = createBattle();
  b.positions.pak = { x: 6.5, y: 10.5 };
  const fighter = b.roster[actor]!;
  Object.assign(fighter.character, { weapons: [], talents: ['Бой вслепую'] });
  startCombat(b, fixedDice('10:9,10:2'));
  condition(b, type, type === 'Blinded' ? 1 : undefined);
  expect(previewAttack(b, { ...shot, weapon: actor + ':hands' })).toMatchObject({
    status: 'ready',
    characteristic: 'НР',
  });
});

it('retains the existing Blinded refusal', () => {
  const b = scene();
  condition(b, 'Blinded', 1);
  expect(previewAttack(b, shot)).toMatchObject({
    status: 'unavailable',
    reason: expect.stringContaining('НС'),
  });
  expect(() => attack(b, shot, fixedDice('100:37'))).toThrow(/НС/);
});

it.each([undefined, 2])('Blind spends a shot but misses on 37/62 (rounds: %s)', (rounds) => {
  const b = scene();
  condition(b, 'Blind', rounds);
  const ammo = b.ammo[shot.weapon]!;
  const hp = { ...b.hp };
  const preview = previewAttack(b, shot);
  if (preview.status !== 'ready') throw new Error(preview.reason);
  expect(preview.target).toBe(62);
  expect(preview.automaticMiss).toContain('автоматический промах');
  expect(attack(b, shot, fixedDice('100:37'))).toMatchObject({
    status: 'RESOLVED',
    result: {
      attack: {
        check: { rawRoll: 37, outcome: 'failure', totalDegrees: 0 },
        hitsGenerated: 0,
        ammoSpent: 7,
        dodge: null,
      },
      hits: [],
    },
  });
  expect(b.ammo[shot.weapon]).toBe(ammo - 7);
  expect(getEngine(b).wounds.combat.session.turn?.od).toBe(1);
  expect(b.hp).toEqual(hp);
  expect(describeEntry(b.log.at(-1)!).summary).toContain(preview.automaticMiss);
});

it.each(['ammo', 'od'])('does not spend anything without %s', (resource) => {
  const b = scene();
  condition(b, 'Blind');
  const combat = getEngine(b).wounds.combat;
  const box = combat.containers[combat.weapons[shot.weapon]!.loadedContainerId!]!;
  if (resource === 'ammo') Object.assign(box, { currentRounds: 6 });
  else Object.assign(combat.session.turn!, { od: 0 });
  const before = structuredClone(combat);
  expect(previewAttack(b, shot).status).toBe('unavailable');
  expect(() => attack(b, shot, fixedDice('100:37'))).toThrow();
  expect(getEngine(b).wounds.combat).toEqual(before);
  expect(b.log.at(-1)).toMatchObject({ type: 'rejected', detail: { committed: false, rolls: [] } });
});

it('keeps the intermediate rejection rule on import', () => {
  const b = importReplay({ ...exportReplay(scene()), injuryBlindRule: 'ns' });
  condition(b, 'Blind');
  expect(() => attack(b, shot, fixedDice('100:37'))).toThrow(/НС/);
});

it('preserves the old check for an unmarked replay', () => {
  const saved = exportReplay(scene());
  expect(saved.injuryBlindRule).toBe('ns-spend');
  delete saved.injuryBlindRule;
  const b = importReplay(saved);
  condition(b, 'Blind');
  expect(previewAttack(b, shot)).toMatchObject({ status: 'ready', target: 62 });
  expect(exportReplay(b).injuryBlindRule).toBeUndefined();
});

it('expires round Blind and ignores an injured target for shooter sight', () => {
  const b = scene();
  condition(b, 'Blind', 1);
  nextTurn(b, fixedDice(''));
  nextTurn(b, fixedDice(''));
  const state = getEngine(b);
  state.wounds = planWoundCondition(state.wounds, { actorId: 'pak' }, 'target-eyes', 'Blind', {
    source: { kind: 'test', id: 'target-eyes' },
    reason: 'Blind',
  }).state;
  expect(previewAttack(b, shot)).toMatchObject({ status: 'ready', target: 62 });
});

it('blocks the other НС checks when injured', () => {
  const b = scene();
  condition(b, 'Blind');
  const command = { id: 'std', actor, weapon: shot.weapon };
  getEngine(b).rmpStreak = { [shot.weapon]: 3 };
  expect(() => plasmaStandard(b, command, fixedDice('100:5'))).toThrow(/НС/);
  Object.assign(getEngine(b).wounds.combat.weapons[shot.weapon]!, { jammed: true });
  expect(() =>
    turnAction(b, { ...command, id: 'clear', type: 'clear-malfunction' }, fixedDice('100:5')),
  ).toThrow(/НС/);
});

it('spends all three shots on a blind burst even on 01', () => {
  const b = scene();
  condition(b, 'Blind');
  const ammo = b.ammo[shot.weapon]!;
  const burst = { ...shot, mode: 'short-burst' as const };
  expect(attack(b, burst, fixedDice('100:1,100:10'))).toMatchObject({
    status: 'RESOLVED',
    result: {
      attack: { check: { outcome: 'failure' }, shotsFired: 3, ammoSpent: 21, hitsGenerated: 0 },
      hits: [],
    },
  });
  expect(b.ammo[shot.weapon]).toBe(ammo - 21);
});

it('charges the full two OD for a called shot without turning a 100 into an extra effect', () => {
  const b = scene();
  condition(b, 'Blind');
  const ammo = b.ammo[shot.weapon]!;
  expect(attack(b, { ...shot, calledLocation: 'Torso' }, fixedDice('100:100'))).toMatchObject({
    status: 'RESOLVED',
    result: {
      attack: {
        check: { outcome: 'failure', criticalBand: 'none' },
        malfunction: false,
        ammoSpent: 7,
        hitsGenerated: 0,
      },
      hits: [],
    },
  });
  expect(b.ammo[shot.weapon]).toBe(ammo - 7);
  expect(getEngine(b).wounds.combat.session.turn?.od).toBe(0);
});
