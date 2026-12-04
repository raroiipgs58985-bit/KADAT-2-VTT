import { describe, expect, test } from 'vitest';
import type { CombatSession } from '@kadat/contracts';
import { endTurn, startNextRound, startTurn } from '../src/index.js';
import { deepFreeze, session } from './fixtures.js';

// Author, 2026-12-04: the shared Reaction pool is restored at the start of the actor's own
// turn, not for everyone at the start of the round.
const spend = (s: CombatSession, actorId: string): CombatSession => ({
  ...s,
  initiativeOrder: s.initiativeOrder.map((e) =>
    e.actor.actorId === actorId ? { ...e, reactions: { ...e.reactions, remaining: 0 } } : e,
  ),
});
const left = (s: CombatSession, actorId: string) =>
  s.initiativeOrder.find((e) => e.actor.actorId === actorId)!.reactions.remaining;

describe('Reaction restore at the start of the own turn', () => {
  test('the starting actor gets its capacity back; the turn pool matches; others untouched', () => {
    let s = spend(spend(session(), 'Kelus'), 'Apricot');
    const started = startTurn(deepFreeze(s));
    s = started.result;
    expect(s.activeActor?.actorId).toBe('Kelus');
    expect(left(s, 'Kelus')).toBe(1);
    expect(s.turn!.reactions).toEqual({ capacity: 1, remaining: 1 });
    expect(left(s, 'Apricot')).toBe(0); // not its turn yet
    const restore = started.log.mutations.find((m) => m.type === 'reaction-restore');
    expect(restore).toMatchObject({
      before: { capacity: 1, remaining: 0 },
      after: { capacity: 1, remaining: 1 },
    });
  });

  test('a new round alone restores nothing; a late actor waits for its own turn', () => {
    let s = session();
    while (s.phase !== 'round-ended') s = endTurn(startTurn(s).result).result;
    s = spend(s, 'Alyosha'); // the last in the order spent its reaction at the end of round 1
    s = startNextRound(s).result;
    expect(left(s, 'Alyosha')).toBe(0);
    for (const who of ['Kelus', 'Servitor', 'Apricot']) {
      s = startTurn(s).result;
      expect(s.activeActor?.actorId).toBe(who);
      expect(left(s, 'Alyosha')).toBe(0);
      s = endTurn(s).result;
    }
    s = startTurn(s).result;
    expect(s.activeActor?.actorId).toBe('Alyosha');
    expect(left(s, 'Alyosha')).toBe(1);
  });

  test('a full pool logs no restore; a capacity above 1 comes back whole', () => {
    const full = startTurn(session());
    expect(full.log.mutations.some((m) => m.type === 'reaction-restore')).toBe(false);
    const two: CombatSession = {
      ...session(),
      initiativeOrder: session().initiativeOrder.map((e, i) =>
        i === 0 ? { ...e, reactions: { capacity: 2, remaining: 0 } } : e,
      ),
    };
    expect(startTurn(two).result.turn!.reactions).toEqual({ capacity: 2, remaining: 2 });
  });

  test('no second start inside a live turn (no early or repeated restore)', () => {
    const s = startTurn(session()).result;
    expect(() => startTurn(s)).toThrow(/Cannot start a turn/);
  });
});

describe('Records made before ruling 211', () => {
  test('restoreReactions: false keeps the pool as recorded (old replays)', () => {
    const s = startTurn(spend(session(), 'Kelus'), { restoreReactions: false });
    expect(left(s.result, 'Kelus')).toBe(0);
    expect(s.result.turn!.reactions.remaining).toBe(0);
    expect(s.log.mutations.some((m) => m.type === 'reaction-restore')).toBe(false);
  });
});
