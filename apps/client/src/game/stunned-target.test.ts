import { planWoundCondition, removeWoundCondition } from '@kadat/rules-engine';
import { expect, it } from 'vitest';
import { fixedDice } from './dice';
import { attack, getEngine, nextTurn, previewAttack, startCombat } from './engine';
import { createBattle, type Battle } from './model';
import { exportReplay, importReplay } from './replay';

const target = { actorId: 'pak' };
const shot = {
  id: 'shot',
  actor: 'kelus-drakar',
  target: target.actorId,
  weapon: 'kelus-drakar:0',
  targetActivity: 'REST' as const,
  defense: 'DECLINE' as const,
  answers: { 'cover:pak': 0 },
};

function battle() {
  const b = createBattle();
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
}

function stun(b: Battle, unit: 'round' | 'minute') {
  const state = getEngine(b);
  state.wounds = planWoundCondition(
    state.wounds,
    target,
    unit,
    'Stunned',
    { source: { kind: 'test', id: unit }, reason: 'Target stunned' },
    { unit, amount: 1 },
  ).state;
}

function expectShot(b: Battle, targetNumber: number, roll = 70) {
  const preview = previewAttack(b, shot);
  if (preview.status !== 'ready') throw new Error(preview.reason);
  expect(preview.target).toBe(targetNumber);
  expect(preview.automaticSuccessDegrees).toBeUndefined();
  expect(
    preview.modifiers.filter((m) => m.id === 'shot:target-stunned' && m.included),
  ).toHaveLength(targetNumber === 82 ? 1 : 0);
  const hit = roll <= targetNumber;
  expect(attack(b, shot, fixedDice(hit ? '100:70,10:2' : '100:' + roll))).toMatchObject({
    status: 'RESOLVED',
    result: {
      attack: {
        check: { rawRoll: roll, target: targetNumber, outcome: hit ? 'success' : 'failure' },
        hitsGenerated: hit ? 1 : 0,
      },
    },
  });
}

it.each([
  ['none', 62],
  ['round', 82],
  ['minute', 82],
  ['both', 82],
  ['expired round', 62],
  ['removed minute', 62],
] as const)('A10/B10: %s gives threshold %i in preview and attack', (status, threshold) => {
  const b = battle();
  if (['round', 'both', 'expired round'].includes(status)) stun(b, 'round');
  if (['minute', 'both', 'removed minute'].includes(status)) stun(b, 'minute');
  if (status === 'expired round') {
    nextTurn(b, fixedDice(''));
    nextTurn(b, fixedDice(''));
  }
  if (status === 'removed minute') {
    const state = getEngine(b);
    state.wounds = removeWoundCondition(state.wounds, target, 'minute', 'source-resolved');
  }
  expectShot(b, threshold);
});

it('minute stun can still be missed above 82', () => {
  const b = battle();
  stun(b, 'minute');
  expectShot(b, 82, 88);
});

it('replays preserve rule version, with no new modifier in battles saved before this rule', () => {
  const saved = exportReplay(battle());
  expect(saved.stunnedTargetRule).toBe('include-wounds');
  const current = importReplay(saved);
  expect(current.stunnedTargetRule).toBe('include-wounds');
  stun(current, 'minute');
  expectShot(current, 82);

  delete saved.stunnedTargetRule;
  const old = importReplay(saved);
  expect(old.log).toEqual(saved.log);
  expect(exportReplay(old).stunnedTargetRule).toBeUndefined();
  stun(old, 'minute');
  expectShot(old, 62);
});
