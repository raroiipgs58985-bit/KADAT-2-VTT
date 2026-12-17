import { expect, it } from 'vitest';
import { fixedDice } from './dice';
import {
  attack,
  changePosture,
  moveActor,
  nextTurn,
  placeActor,
  previewAttack,
  startCombat,
  turnAction,
} from './engine';
import { createBattle } from './model';
import { exportReplay, importReplay } from './replay';

const shot = {
  id: 'shot',
  actor: 'kelus-drakar',
  target: 'pak',
  weapon: 'kelus-drakar:0',
  targetActivity: 'REST' as const,
  defense: 'DECLINE' as const,
  answers: { 'cover:pak': 0 },
};

function movingTarget(aim: 'careful-aim' | 'quick-aim' | null, prone = false, legacy = false) {
  const b = createBattle();
  if (legacy) delete b.carefulAimRule;
  startCombat(b, fixedDice('10:9,10:2'));
  if (aim) turnAction(b, { id: 'aim', actor: shot.actor, type: aim });
  nextTurn(b, fixedDice(''));
  moveActor(b, {
    id: 'move',
    actor: shot.target,
    mode: 'full-move',
    to: { x: 15.5, y: 6.5 },
    sceneRevision: b.sceneRevision,
  });
  if (prone) changePosture(b, { id: 'down', actor: shot.target, to: 'prone' });
  nextTurn(b, fixedDice(''));
  return b;
}

it.each([false, true])('Бой C54: preview, shot, journal and replay (legacy %s)', (legacy) => {
  const b = movingTarget('careful-aim', false, legacy);
  const target = legacy ? 62 : 82;
  const check = { rawRoll: 70, target, outcome: legacy ? 'failure' : 'success' };
  expect(previewAttack(b, shot)).toMatchObject({ status: 'ready', target });
  expect(attack(b, shot, fixedDice(legacy ? '100:70' : '100:70,10:2'))).toMatchObject({
    status: 'RESOLVED',
    result: { attack: { check } },
  });
  expect(b.log.at(-1)).toMatchObject({ type: 'attack', detail: { result: { attack: { check } } } });
  const replay = exportReplay(b);
  expect(replay.carefulAimRule).toBe(legacy ? undefined : 'target-speed');
  expect(importReplay(replay).log).toEqual(b.log);
});

it.each([
  [null, 42],
  ['quick-aim', 52],
] as const)('keeps target speed with %s', (aim, target) => {
  const b = movingTarget(aim);
  expect(previewAttack(b, shot)).toMatchObject({
    status: 'ready',
    target,
    modifiers: expect.arrayContaining([
      expect.objectContaining({ id: 'shot:target-running', value: -20, included: true }),
    ]),
  });
  expect(attack(b, shot, fixedDice('100:70'))).toMatchObject({
    result: { attack: { check: { target, outcome: 'failure' } } },
  });
});

it('keeps the prone penalty and independent manual penalty', () => {
  const b = movingTarget('careful-aim', true);
  expect(previewAttack(b, { ...shot, modifier: -10 })).toMatchObject({
    target: 52,
    modifiers: expect.arrayContaining([
      expect.objectContaining({ id: 'shot:target-prone', value: -20, included: true }),
    ]),
  });
});

it('retains own melee when the moving target enters contact', () => {
  const b = createBattle();
  placeActor(b, shot.actor, 13.5, 10.5);
  startCombat(b, fixedDice('10:9,10:2'));
  turnAction(b, { id: 'aim', actor: shot.actor, type: 'careful-aim' });
  nextTurn(b, fixedDice(''));
  moveActor(b, {
    id: 'move',
    actor: shot.target,
    mode: 'full-move',
    to: { x: 14.5, y: 10.5 },
    sceneRevision: b.sceneRevision,
  });
  nextTurn(b, fixedDice(''));
  expect(previewAttack(b, shot)).toMatchObject({
    status: 'ready',
    modifiers: expect.arrayContaining([
      expect.objectContaining({ id: 'shot:own-melee', value: -20, included: true }),
      expect.objectContaining({ id: 'shot:target-running', value: -20, included: false }),
    ]),
  });
});
