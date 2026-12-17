import { planWoundCondition } from '@kadat/rules-engine';
import { expect, it } from 'vitest';
import { createBattle, type Battle } from './model';
import {
  attack,
  getEngine,
  previewAttack,
  startCombat,
  placeActor,
  takeWeapon,
  resumeAttack,
  turnInfo,
  nextTurn,
} from './engine';
import { exportReplay, importReplay } from './replay';
import { fixedDice } from './dice';

const actor = 'kelus-drakar';
const shot = {
  id: 'shot',
  actor,
  target: 'pak',
  weapon: actor + ':0',
  targetActivity: 'REST' as const,
  answers: { 'cover:pak': 0 },
};
function add(b: Battle, type: string, id = 'pak', round = false) {
  const state = getEngine(b);
  state.wounds = planWoundCondition(
    state.wounds,
    { actorId: id },
    type,
    type,
    { source: { kind: 'test', id: type }, reason: type },
    round ? { unit: 'round', amount: 2 } : { unit: 'minute', amount: 1 },
  ).state;
}
function scene(distance: number, type?: string, melee = false) {
  const b = createBattle();
  if (melee) Object.assign(b.roster[actor]!.character.characteristics.НР, { value: 32 });
  if (distance >= 50) b.map = { ...b.map, cols: 80 };
  placeActor(b, 'pak', 5.5 + distance, 10.5);
  if (melee) takeWeapon(b, { id: 'sword', actor, weapon: actor + ':1' });
  startCombat(b, fixedDice('10:9,10:2'));
  if (type) add(b, type, 'pak', distance === 1);
  return b;
}
function dice(hit = 88) {
  let first = true;
  return {
    roll: (s: number) => (s === 100 ? (first ? ((first = false), hit) : 10) : s === 10 ? 2 : 1),
  };
}
for (const type of ['Helpless', 'Unconscious']) {
  it.each([1, 10, 50])('%s m ' + type + ' grants four degrees without a critical', (distance) => {
    const b = scene(distance, type);
    const preview = previewAttack(b, shot);
    expect(preview).toMatchObject({ status: 'ready', automaticSuccessDegrees: 4 });
    if (preview.status === 'ready')
      expect(preview.modifiers.map((m) => m.id)).not.toContain('shot:own-melee');
    expect(attack(b, shot, dice())).toMatchObject({
      status: 'RESOLVED',
      result: {
        attack: {
          check: { outcome: 'success', criticalBand: 'none', totalDegrees: 4, rawRoll: 88 },
          hitsGenerated: 1,
          dodge: null,
        },
      },
    });
  });
  it(type + ' beyond short rolls with +30 exactly once', () => {
    const b = scene(51, type);

    const preview = previewAttack(b, shot);
    expect(preview).toMatchObject({ target: 82 });
    expect(preview).not.toHaveProperty('automaticSuccessDegrees');
    expect(attack(b, shot, dice())).toMatchObject({
      result: {
        attack: { check: { outcome: 'failure', target: 82, rawRoll: 88 }, hitsGenerated: 0 },
      },
    });
  });
  it(type + ' uses НР for a sword attack', () => {
    const b = scene(1, type, true);
    const melee = { ...shot, weapon: actor + ':1' };
    expect(previewAttack(b, melee)).toMatchObject({
      characteristic: 'НР',
      automaticSuccessDegrees: 3,
    });
    expect(attack(b, melee, dice())).toMatchObject({
      result: { attack: { outcome: 'success', totalDegrees: 3, criticalBand: 'none' } },
    });
  });
  it(type + ' keeps the short burst cap', () => {
    const b = scene(10, type);
    expect(attack(b, { ...shot, mode: 'short-burst' }, dice())).toMatchObject({
      result: {
        attack: { check: { totalDegrees: 4 }, hitsGenerated: 3, shotsFired: 3, ammoSpent: 21 },
      },
    });
  });
}
it('Blind wins and spends a shot', () => {
  const b = scene(10, 'Unconscious');
  add(b, 'Blind', actor);
  expect(previewAttack(b, shot)).not.toHaveProperty('automaticSuccessDegrees');
  expect(attack(b, shot, dice(37))).toMatchObject({
    result: { attack: { check: { outcome: 'failure' }, ammoSpent: 7, hitsGenerated: 0 } },
  });
});
it('leaves ordinary targets unchanged', () => {
  expect(attack(scene(10), shot, dice())).toMatchObject({
    result: { attack: { check: { outcome: 'failure', target: 62 } } },
  });
});
it('still validates resources before the test', () => {
  const b = scene(10, 'Helpless'),
    c = getEngine(b).wounds.combat;
  Object.assign(c.containers[c.weapons[shot.weapon]!.loadedContainerId!]!, { currentRounds: 6 });
  expect(previewAttack(b, shot).status).toBe('unavailable');
  expect(() => attack(b, shot, fixedDice(''))).toThrow();
  expect(c.session.turn?.od).toBe(2);
});

// A real HEAD:14 injury creates the condition inside the replay.
it.each([false, true])('replays the actual wound and 88 vs 62 (legacy %s)', (legacy) => {
  const orig = createBattle().roster;
  const b = createBattle(
    [actor, 'gun', 'pak'].map((id, i) => ({
      id,
      character: orig[id === 'gun' ? actor : id]!.character,
      side: i === 2 ? 'b' : 'a',
      at: { x: [16.5, 5.5, 15.5][i]!, y: i === 1 ? 6.5 : 10.5 },
    })),
  );
  if (legacy) delete b.vulnerableTargetRule;
  takeWeapon(b, { id: 'sword', actor, weapon: actor + ':1' });
  startCombat(b, fixedDice('10:9,10:6,10:2'));
  let first = true;
  const source = {
    roll: (s: number) => (s === 100 ? (first ? ((first = false), 20) : 96) : s === 10 ? 5 : 1),
  };
  attack(b, { ...shot, id: 'swing', weapon: actor + ':1', defense: 'DECLINE' }, source);
  for (let i = 0; i < 8; i++) {
    const q = turnInfo(b).pending?.question;
    if (!q) break;
    resumeAttack(b, source, {
      [q.key]: q.key.startsWith('eyes:') ? 2 : (q.options?.[0]?.value ?? 0),
    });
  }
  expect(getEngine(b).wounds.combat.session.conditions.some((c) => c.type === 'Helpless')).toBe(
    true,
  );
  nextTurn(b, source);
  const gun = { ...shot, actor: 'gun', modifier: 40, weapon: 'gun:0', defense: 'DECLINE' as const };
  expect(attack(b, gun, dice())).toMatchObject({
    result: {
      attack: { check: { target: 62, rawRoll: 88, outcome: legacy ? 'failure' : 'success' } },
    },
  });
  expect(importReplay(exportReplay(b)).log).toEqual(b.log);
});

it('does not stack distant bonuses and keeps unrelated modifiers', () => {
  const b = scene(51, 'Helpless');
  add(b, 'Unconscious');
  expect(previewAttack(b, { ...shot, modifier: -10 })).toMatchObject({ target: 72 });
});
it('cannot shoot without OD', () => {
  const b = scene(1, 'Unconscious');
  Object.assign(getEngine(b).wounds.combat.session.turn!, { od: 0 });
  const ammo = b.ammo[shot.weapon];
  expect(previewAttack(b, shot).status).toBe('unavailable');
  expect(() => attack(b, shot, fixedDice(''))).toThrow();
  expect(b.ammo[shot.weapon]).toBe(ammo);
});
