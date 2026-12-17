import { emptyMap } from './map';
import { expect, it } from 'vitest';
import { createBattle, type Battle } from './model';
import {
  actorStatus,
  applyMap,
  attack,
  continueAfterWatch,
  declareOverwatch,
  placeActor,
  placeFallen,
  skipOverwatch,
  getEngine,
  moveActor,
  nextTurn,
  startCombat,
  movementOptions,
} from './engine';
import { fixedDice } from './dice';
import { exportReplay, importReplay } from './replay';

const actor = 'kelus-drakar';
function scene(legacy = false, talent = false) {
  const b = createBattle();
  if (legacy) delete b.sprintFatigueRule;
  if (talent) {
    const c = b.roster[actor]!.character;
    Object.assign(c, { talents: [...c.talents, 'Спринт'] });
  }
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
}
function sprint(b: Battle, i: number, roll?: number) {
  if (i > 1) {
    nextTurn(b, fixedDice(''));
    nextTurn(b, fixedDice(''));
  }
  const to = { x: i % 2 ? 6.5 : 5.5, y: 10.5 };
  expect(movementOptions(b, actor).find((m) => m.mode === 'sprint')?.available).toBe(true);
  moveActor(
    b,
    { id: 's' + i, actor, mode: 'sprint', to },
    fixedDice(roll === undefined ? '' : '10:' + roll),
  );
  expect(b.positions[actor]).toEqual(to);
  expect(b.log.at(-1)).toMatchObject({
    type: 'move',
    detail: { odAfter: 0, rolls: roll === undefined ? [] : [{ sides: 10, value: roll }] },
  });
  return actorStatus(b, actor).fatigue;
}
it.each([7, 4, 2])('A46 / B8: only the fifth sprint rolls, d10 = %i', (roll) => {
  const b = scene();
  expect([1, 2, 3, 4].map((i) => sprint(b, i))).toEqual([2, 4, 6, 8]);
  expect(actorStatus(b, actor).conditions).not.toContain('Unconscious');
  expect(sprint(b, 5, roll)).toBe(10);
  const replay = importReplay(exportReplay(b));
  expect(replay.log).toEqual(b.log);
  for (const fight of [b, replay]) {
    const w = getEngine(fight).wounds.actors[actor]!;
    expect(w.conditions.filter((c) => c.type === 'Unconscious').map((c) => c.duration)).toEqual(
      roll > 4 ? [{ unit: 'minute', amount: roll - 4 }] : [],
    );
    expect(w.intents.filter((i) => i.type === 'FatigueRecoveryIntent')).toHaveLength(
      roll > 4 ? 1 : 0,
    );
  }
});
it('Спринт talent adds one, including above threshold', () => {
  const b = scene(false, true);
  for (let i = 1; i <= 8; i++) expect(sprint(b, i)).toBe(i);
  expect(sprint(b, 9, 5)).toBe(9);
  expect(actorStatus(b, actor).conditions).toContain('Unconscious');
});
it('old moves retain fatigue 10 with no extra dice or effects', () => {
  const b = scene(true);
  for (let i = 1; i <= 5; i++) sprint(b, i);
  const saved = exportReplay(b);
  expect(saved.sprintFatigueRule).toBeUndefined();
  const replay = importReplay(saved);
  expect(replay.log).toEqual(b.log);
  expect(actorStatus(replay, actor).fatigue).toBe(10);
  expect(actorStatus(replay, actor).conditions).not.toContain('Unconscious');
});

function paused(legacy = false) {
  const b = createBattle();
  if (legacy) b.sprintFatigueRule = 'threshold';
  placeActor(b, 'pak', 10.5, 2.5);
  startCombat(b, fixedDice('10:9,10:2'));
  for (let i = 0; i < 9; i++) {
    nextTurn(b, fixedDice(''));
    moveActor(
      b,
      { actor: 'pak', id: 'p' + i, mode: 'sprint', to: { x: 10.5, y: i % 2 ? 2.5 : 3.5 } },
      fixedDice(''),
    );
    nextTurn(b, fixedDice(''));
  }
  declareOverwatch(b, {
    id: 'watch',
    actor,
    weapon: actor + ':0',
    mode: 'single',
    heading: 0,
    triggers: ['move'],
  });
  nextTurn(b, fixedDice(''));
  expect(actorStatus(b, 'pak').fatigue).toBe(9);
  moveActor(
    b,
    { id: 'final', actor: 'pak', mode: 'sprint', to: { x: 10.5, y: 6.5 } },
    fixedDice(legacy ? '10:7' : ''),
  );
  expect(getEngine(b).pendingWatch?.kind).toBe('move');
  return b;
}

it.each(['continue', 'stop', 'turn'])('charges the paused sprint once on %s', (end) => {
  const b = paused();
  expect(b.log.at(-1)).toMatchObject({ detail: { fatigueAdded: 0, odAfter: 0, rolls: [] } });
  expect(actorStatus(b, 'pak').fatigue).toBe(9);
  const at = b.positions.pak;
  const resumed = importReplay(exportReplay(b));
  expect(actorStatus(resumed, 'pak').fatigue).toBe(9);
  if (end === 'continue') {
    attack(
      resumed,
      {
        id: 'fire',
        actor,
        target: 'pak',
        weapon: actor + ':0',
        mode: 'single',
        overwatch: true,
        targetActivity: 'PHYSICAL_ACTION',
        defense: 'DECLINE',
      },
      fixedDice('100:90'),
    );
  } else if (end === 'stop') {
    skipOverwatch(resumed, { watcher: actor });
    expect(() =>
      continueAfterWatch(resumed, { actor: 'pak', stop: true }, fixedDice('')),
    ).toThrow();
    expect(getEngine(resumed).pendingWatch?.fired).toBe(true);
  }
  expect(actorStatus(resumed, 'pak').fatigue).toBe(9);
  if (end === 'turn') nextTurn(resumed, fixedDice('10:7'));
  else continueAfterWatch(resumed, { actor: 'pak', stop: end === 'stop' }, fixedDice('10:7'));
  expect(resumed.positions.pak).toEqual(end === 'continue' ? { x: 10.5, y: 6.5 } : at);
  expect(actorStatus(resumed, 'pak').fatigue).toBe(10);
  expect(getEngine(resumed).pendingWatch).toBeUndefined();
  expect(resumed.log.at(-1)).toMatchObject({ detail: { rolls: [{ sides: 10, value: 7 }] } });
  expect(
    getEngine(resumed)
      .wounds.actors.pak!.conditions.filter((c) => c.type === 'Unconscious')
      .map((c) => c.duration),
  ).toEqual([{ unit: 'minute', amount: 2 }]);
  expect(importReplay(exportReplay(resumed)).log).toEqual(resumed.log);
  expect(() => continueAfterWatch(resumed, { actor: 'pak' })).toThrow();
  expect(actorStatus(resumed, 'pak').fatigue).toBe(10);
});
it('preserves the original threshold roll on entry for older replays', () => {
  const b = paused(true);
  expect(actorStatus(b, 'pak').fatigue).toBe(10);
  skipOverwatch(b, { watcher: actor });
  continueAfterWatch(b, { actor: 'pak' }, fixedDice(''));
  expect(importReplay(exportReplay(b)).log).toEqual(b.log);
});
it('a terrain fall ends a sprint before placement, with no second charge', () => {
  const b = createBattle();
  const map = {
    ...emptyMap('mud', 'Грязь', 20, 20),
    zones: [{ id: 'mud', label: 'Грязь', col: 8, row: 10, width: 1, height: 1, modifier: -20 }],
  };
  applyMap(b, { map, positions: { [actor]: { x: 5.5, y: 10.5 }, pak: { x: 17.5, y: 17.5 } } });
  startCombat(b, fixedDice('10:9,10:2'));
  for (let i = 1; i <= 4; i++) sprint(b, i);
  nextTurn(b, fixedDice(''));
  nextTurn(b, fixedDice(''));
  expect(
    moveActor(
      b,
      { actor, id: 'fall', mode: 'sprint', to: { x: 10.5, y: 10.5 } },
      fixedDice('100:90,10:7'),
    ).status,
  ).toBe('FELL');
  expect(actorStatus(b, actor).fatigue).toBe(10);
  expect(actorStatus(b, actor).conditions).toContain('Unconscious');
  expect(b.log.at(-1)).toMatchObject({
    detail: {
      fatigueAdded: 2,
      rolls: [
        { sides: 100, value: 90 },
        { sides: 10, value: 7 },
      ],
    },
  });
  placeFallen(b, actor, { x: 8.5, y: 10.5 });
  expect(actorStatus(b, actor).fatigue).toBe(10);
  expect(importReplay(exportReplay(b)).log).toEqual(b.log);
});
