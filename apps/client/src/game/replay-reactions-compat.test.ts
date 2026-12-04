import { describe, expect, it } from 'vitest';
import { createBattle } from './model';
import { emptyCharacter } from './character';
import { matchWeaponByName } from './arsenal';
import {
  attack,
  continueAfterWatch,
  declareOverwatch,
  getEngine,
  moveActor,
  nextTurn,
  pendingWatch,
  startCombat,
  turnInfo,
} from './engine';
import { fixedDice } from './dice';
import {
  exportReplay,
  importReplay,
  parseReplayText,
  serializeReplay,
  type Replay,
} from './replay';
import fixture from './fixtures/replay-b5c141f-reactions.json';

// Ruling 211 and old replays (author, 2026-12-04): a replay saved before the ruling (no
// `reactionRule`) repeats as recorded — the reaction pool never restored; new battles and
// their replays restore it at the start of the own turn.
// The fixture was made on b5c141f: two «Дозоры» of an Автоган with «Маг-ускорение»; the first
// shot spends the reaction, the second watch offers no shot (the enemy walks to 12.5), and the
// enemy's shot at the watcher goes without a dodge (no reaction left).
const saved = structuredClone(fixture) as unknown as Replay;
const text = JSON.stringify(fixture);

describe('replays saved before ruling 211', () => {
  it('the fixture has no marker of the new rule and repeats its outcome', () => {
    expect(saved.reactionRule).toBeUndefined();
    const b = parseReplayText(text); // throws when the outcome differs
    expect(b.reactionRule).toBeUndefined();
    expect(b.positions.t).toEqual({ x: 12.5, y: 10.5 }); // the second watch never fired
    expect(turnInfo(b).reactions.s).toBe(0); // never restored
    expect(getEngine(b).magCharge).toEqual({ 's:0': 48 }); // one shot only
  });
  it('the journal, the reactions and the dodge decision are the same as recorded', () => {
    const b = importReplay(saved);
    expect(JSON.parse(JSON.stringify(b.log))).toEqual(saved.log);
    const lastAttack = (log: Replay['log']) => log.filter((e) => e.type === 'attack').at(-1)!;
    expect(JSON.stringify(lastAttack(b.log).detail)).toBe(
      JSON.stringify(lastAttack(saved.log).detail),
    );
  });
  it('a re-export keeps the old behaviour and the file unchanged', () => {
    const again = exportReplay(importReplay(saved));
    expect(again.reactionRule).toBeUndefined();
    expect(JSON.parse(JSON.stringify(again))).toEqual(saved);
    const twice = parseReplayText(serializeReplay(importReplay(again)));
    expect(twice.positions).toEqual(importReplay(saved).positions);
  });
  it('an unknown reaction rule is refused, not guessed', () => {
    expect(() => importReplay({ ...saved, reactionRule: 'round' as 'own-turn' })).toThrow(
      /правило реакций/,
    );
  });
});

describe('the same two «Дозоры» in a new battle follow ruling 211', () => {
  const g = matchWeaponByName('Автоган')!;
  const run = () => {
    const b = createBattle([
      {
        character: {
          ...emptyCharacter('s', 'Стрелок'),
          weapons: [
            { name: g.name, ref: g.id, mods: ['Маг-ускорение'], magSource: 'Лаз:Стандартная' },
          ],
        },
        side: 'a',
        at: { x: 5.5, y: 10.5 },
        id: 's',
      },
      {
        character: {
          ...emptyCharacter('t', 'Враг'),
          weapons: [{ name: g.name, ref: g.id, mods: [] }],
        },
        side: 'b',
        at: { x: 15.5, y: 10.5 },
        id: 't',
      },
    ]);
    startCombat(b, fixedDice('10:9,10:2'));
    const ow = (id: string) =>
      declareOverwatch(b, {
        id,
        actor: 's',
        weapon: 's:0',
        mode: 'single',
        heading: 0,
        triggers: ['move'],
        power: 'Мин',
      });
    const shot = (id: string) =>
      attack(
        b,
        {
          id,
          actor: 's',
          target: 't',
          weapon: 's:0',
          overwatch: true,
          targetActivity: 'PHYSICAL_ACTION',
          defense: 'DECLINE',
          answers: { 'cover:t': 0 },
        },
        fixedDice('100:90'),
      );
    ow('ow1');
    nextTurn(b, fixedDice(''));
    moveActor(b, { id: 'm1', actor: 't', mode: 'half-move', to: { x: 14.5, y: 10.5 } });
    shot('shot1');
    continueAfterWatch(b, { actor: 't', stop: true });
    nextTurn(b, fixedDice(''));
    return { b, ow, shot };
  };
  it('the own turn restores the reaction and the second watch fires — unlike the old record', () => {
    const { b, ow, shot } = run();
    expect(b.reactionRule).toBe('own-turn');
    expect(turnInfo(b).reactions.s).toBe(1);
    ow('ow2');
    nextTurn(b, fixedDice(''));
    moveActor(b, { id: 'm2', actor: 't', mode: 'half-move', to: { x: 12.5, y: 10.5 } });
    expect(pendingWatch(b)).toMatchObject({ watcher: 's', actor: 't', fired: false });
    shot('shot2');
    expect(getEngine(b).magCharge).toEqual({ 's:0': 36 });
    // The new replay carries the marker and repeats the new behaviour.
    const r = exportReplay(b);
    expect(r.reactionRule).toBe('own-turn');
    const again = importReplay(r);
    expect(again.reactionRule).toBe('own-turn');
    expect(turnInfo(again).reactions).toEqual(turnInfo(b).reactions);
    expect(getEngine(again).magCharge).toEqual({ 's:0': 36 });
  });
  it('up to the point the rule matters, the new battle and the old record agree', () => {
    const { b } = run();
    // The first 7 steps of the record: up to the start of the watcher's second own turn.
    const partial: Replay = { ...structuredClone(saved), steps: saved.steps.slice(0, 7) };
    delete partial.outcome;
    const old = importReplay(partial);
    expect(b.positions).toEqual(old.positions);
    expect(b.hp).toEqual(old.hp);
    expect(getEngine(b).magCharge).toEqual(getEngine(old).magCharge);
    // Only the reaction differs at the start of the own turn: 1 now, 0 in the old record.
    expect([turnInfo(b).reactions.s, turnInfo(old).reactions.s]).toEqual([1, 0]);
  });
});
