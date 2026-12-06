import { describe, expect, it } from 'vitest';
import { createBattle, type Battle } from './model';
import {
  attack,
  getEngine,
  nextTurn,
  placeActor,
  resumeAttack,
  startCombat,
  takeWeapon,
  turnInfo,
} from './engine';
import { fixedDice } from './dice';
import { exportReplay, importReplay, type Replay } from './replay';
import fixture from './fixtures/replay-4b4bc81-eyes-joints.json';

// Author, 2026-12-06: «Глаза да голова, сочленения торс». The consequence of a wound to «Глаза»
// is read from the HEAD table, of «Сочленения» from the TORSO table — no GM question. The hit
// location, the ОБ asked by ruling 75 and the eye-count question stay as they were.

/** d100: the first is the hit roll, the rest 50; d10: the given ones, then 5. */
const dice = (hit: number, d10: number[]) => {
  let first = true;
  const queue = [...d10];
  return {
    roll: (sides: number) =>
      sides === 100
        ? first
          ? ((first = false), hit)
          : 50
        : sides === 10
          ? (queue.shift() ?? 5)
          : 1,
  };
};
const fight = (old = false) => {
  const b = createBattle();
  if (old) delete b.consequenceRule; // a battle as recorded before the ruling
  placeActor(b, 'pak', 6.5, 10.5);
  takeWeapon(b, { id: 'sword', actor: 'kelus-drakar', weapon: 'kelus-drakar:1' });
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
};
/**
 * Келус's sword blow at Пак: `hit` picks the location (20 — «Глаза», 15 — «Торс», 50 — «Голова»),
 * the ОБ answer sets the final damage (sword 1к10 with 1 on the die: 14 − ОБ). Every question
 * asked on the way is answered and recorded.
 */
function blow(
  b: Battle,
  opts: { id?: string; hit: number; ob?: number; eyes?: 1 | 2; zone?: number; joints?: boolean },
) {
  const asked: string[] = [];
  const source = dice(opts.hit, [1]);
  attack(
    b,
    {
      id: opts.id ?? 'blow',
      actor: 'kelus-drakar',
      target: 'pak',
      weapon: 'kelus-drakar:1',
      targetActivity: 'REST',
      defense: 'DECLINE',
      ...(opts.joints ? { calledLocation: 'Armor Joints' as const } : {}),
    },
    source,
  );
  for (let i = 0; i < 8; i++) {
    const q = turnInfo(b).pending?.question;
    if (!q) break;
    asked.push(q.key);
    const value = q.key.startsWith('armour:')
      ? (opts.ob ?? 0)
      : q.key.startsWith('eyes:')
        ? (opts.eyes ?? 2)
        : q.key.startsWith('consequence-zone:')
          ? (opts.zone ?? 0)
          : (q.options?.[0]?.value ?? 0);
    resumeAttack(b, source, { [q.key]: value });
  }
  expect(turnInfo(b).pending).toBeNull();
  return asked;
}
const pak = (b: Battle) => getEngine(b).wounds.actors['pak']!;
const injuries = (b: Battle) => pak(b).injuries.map((x) => `${x.location} → ${x.consequence.id}`);
const blind = (b: Battle) => pak(b).conditions.some((c) => c.type === 'Blind');

describe('«Глаза» — the HEAD table, «Сочленения» — the TORSO table (author, 2026-12-06)', () => {
  it('a new battle carries the ruling', () => {
    expect(createBattle().consequenceRule).toBe('eyes-head-joints-torso');
  });

  for (const [row, ob] of [
    ['HEAD:7 (A43)', 11],
    ['HEAD:13 (A49)', 5],
  ] as const)
    for (const eyes of [2, 1] as const)
      it(`«Глаза», ${row}: no table question; ${eyes} eye(s) before — ${eyes === 1 ? 'blind' : 'not blind'}`, () => {
        const b = fight();
        const asked = blow(b, { hit: 20, ob, eyes });
        expect(asked).toEqual(['armour:Eyes', 'eyes:pak']); // ruling 75 and the eye count stay
        expect(asked.some((k) => k.startsWith('consequence-zone:'))).toBe(false);
        expect(injuries(b)).toEqual([`Eyes → ${row.split(' ')[0]}`]); // the real location stays
        expect(blind(b)).toBe(eyes === 1);
        const entry = JSON.stringify(b.log.at(-1));
        expect(entry).not.toContain('consequence-zone');
      });

  it('«Глаза» without an eye check (HEAD:10): the eye count is not asked', () => {
    const b = fight();
    expect(blow(b, { hit: 20, ob: 8 })).toEqual(['armour:Eyes']);
    expect(injuries(b)).toEqual(['Eyes → HEAD:10']);
  });

  it('«Сочленения»: the TORSO table, no table question; ОБ still asked (ruling 75)', () => {
    const b = fight();
    expect(blow(b, { hit: 5, ob: 8, joints: true })).toEqual(['armour:Armor Joints']);
    expect(injuries(b)).toEqual(['Armor Joints → TORSO:8']);
  });

  it('an ordinary location is unchanged: «Торс» and «Голова» by their own tables', () => {
    const torso = fight();
    expect(blow(torso, { hit: 15 })).toEqual([]);
    expect(injuries(torso)).toEqual(['Torso → TORSO:13-14']);
    const head = fight();
    expect(blow(head, { hit: 50 })).toEqual([]);
    expect(injuries(head)).toEqual(['Head → HEAD:12']);
  });

  it('a replay of a new battle carries the ruling and repeats the result', () => {
    const b = fight();
    blow(b, { hit: 20, ob: 11, eyes: 1 });
    const r = exportReplay(b);
    expect(r.consequenceRule).toBe('eyes-head-joints-torso');
    const again = importReplay(structuredClone(r));
    expect(injuries(again)).toEqual(['Eyes → HEAD:7']);
    expect(blind(again)).toBe(true);
    expect(again.log).toEqual(b.log);
  });
});

describe('Records made before the ruling keep the GM answer', () => {
  // Saved on 4b4bc81: the GM chose «Нога» for «Глаза» and «Рука» for «Сочленения».
  const saved = structuredClone(fixture) as unknown as Replay;

  it('the old replay repeats the recorded tables, result and journal', () => {
    expect(saved.consequenceRule).toBeUndefined();
    const b = importReplay(structuredClone(saved));
    expect(b.consequenceRule).toBeUndefined();
    expect(injuries(b)).toEqual(['Eyes → LEG:7', 'Armor Joints → ARM:8']);
    // The leg table has no eye check: no blindness, though the same blow in a new battle
    // (HEAD:7, one eye) blinds — the recorded choice is what decides.
    expect(blind(b)).toBe(false);
    expect(b.log).toEqual(saved.log);
    expect(exportReplay(b)).toEqual(saved); // re-export changes nothing
  });

  it('an old battle (no ruling marker) still asks the table and uses the answer', () => {
    const b = fight(true);
    expect(blow(b, { hit: 20, ob: 11, eyes: 2, zone: 3 })).toEqual([
      'armour:Eyes',
      'consequence-zone:Eyes',
    ]);
    expect(injuries(b)).toEqual(['Eyes → LEG:7']);
  });

  it('the same blows in a new battle go by HEAD and TORSO', () => {
    const b = fight();
    blow(b, { id: 'eyes-hit', hit: 20, ob: 11, eyes: 1 });
    // Пак bleeds now: its turn start rolls (any value; the table is the point here).
    nextTurn(b, { roll: () => 5 });
    nextTurn(b, { roll: () => 5 });
    expect(turnInfo(b).active).toBe('kelus-drakar');
    blow(b, { id: 'joints-hit', hit: 5, ob: 8, joints: true });
    expect(injuries(b)).toEqual(['Eyes → HEAD:7', 'Armor Joints → TORSO:8']);
  });

  it('an unknown table rule in a replay is refused', () => {
    const bad = { ...structuredClone(saved), consequenceRule: 'other' as 'eyes-head-joints-torso' };
    expect(() => importReplay(bad)).toThrow(/Неизвестное правило таблиц последствий/);
  });
});
