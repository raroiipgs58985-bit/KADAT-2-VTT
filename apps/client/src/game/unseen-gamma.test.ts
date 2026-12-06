import { describe, expect, it } from 'vitest';
import { createBattle, type Battle } from './model';
import { emptyCharacter } from './character';
import { matchWeaponByName } from './arsenal';
import { attack, resumeAttack, startCombat, takeWeapon, turnInfo, weaponInHand } from './engine';
import { fixedDice } from './dice';
import { exportReplay, importReplay, type Replay } from './replay';
import { ATTACHMENT_RULES } from '../../../../packages/canonical-data/src/weapon-mods';
import fixture from './fixtures/replay-e9dfd12-gamma-dodge.json';

// Author, 2026-12-06 (ruling 213): «Уклонение с обычным −30», «По результату Скрытности».
// «Незримое» of Гамма-сердечник: the condition is the shooter's Скрытность result for this
// target, not line of sight. Not detected — the target dodges with the usual −30 for an unseen
// attacker, once; detected — no such penalty. The VTT keeps no Скрытность result, so the GM
// enters the already obtained one when the target dodges; it is stored in the attack answers.

const lasgun = matchWeaponByName('Лазган')!;
function fight(opts: { gamma?: boolean; old?: boolean } = {}): Battle {
  const b = createBattle([
    {
      character: {
        ...emptyCharacter('s', 'Стрелок'),
        weapons: [
          {
            name: lasgun.name,
            ref: lasgun.id,
            mods: opts.gamma === false ? [] : ['Гамма-сердечник'],
          },
        ],
      },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    {
      character: { ...emptyCharacter('t', 'Цель'), skills: [{ name: 'Уклонение', bonus: 10 }] },
      side: 'b',
      at: { x: 15.5, y: 10.5 },
      id: 't',
    },
  ] as Parameters<typeof createBattle>[0]);
  if (opts.old) delete b.unseenRule; // a battle as recorded before the ruling
  if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
}
/** One shot; `dodge` answers the reaction, `detected` the «Незримое» question. */
function shoot(b: Battle, opts: { dodge?: boolean; detected?: 0 | 1 } = {}) {
  const roll = { roll: (s: number) => (s === 100 ? 15 : 3) };
  attack(
    b,
    {
      id: 'a',
      actor: 's',
      target: 't',
      weapon: 's:0',
      mode: 'single',
      targetActivity: 'PHYSICAL_ACTION',
      answers: { 'cover:t': 0 },
    },
    roll,
  );
  const asked: string[] = [];
  for (let i = 0; i < 8; i++) {
    const q = turnInfo(b).pending?.question;
    if (!q) break;
    asked.push(q.key);
    const value =
      q.key === 'reaction'
        ? opts.dodge === false
          ? 0
          : 1
        : q.key.startsWith('unseen:')
          ? (opts.detected ?? 0)
          : 0;
    resumeAttack(b, roll, { [q.key]: value });
  }
  expect(turnInfo(b).pending).toBeNull();
  return asked;
}
const entry = (b: Battle) => JSON.stringify(b.log.at(-1));
const unseenMods = (b: Battle) => entry(b).match(/"id":"a:unseen","value":-30/g)?.length ?? 0;

describe('«Незримое» of Гамма-сердечник by the Скрытность result (ruling 213)', () => {
  it('the mod carries the effect, no open question left', () => {
    const mod = ATTACHMENT_RULES['Гамма-сердечник']!;
    expect(mod.ops.some((o) => o.op === 'combat' && o.effect.kind === 'unseen')).toBe(true);
    expect(mod.open).toBeUndefined();
    expect(createBattle().unseenRule).toBe('stealth-result');
  });

  it('not detected: the dodge gets −30 exactly once; the answer is in the journal', () => {
    const b = fight();
    expect(shoot(b, { detected: 0 })).toEqual(['reaction', 'unseen:t']);
    expect(unseenMods(b)).toBe(1);
    expect(entry(b)).toContain('"unseen:t":0');
    // The dodge has no other «unseen attacker» −30 (the only one is ruling 213's).
    const dodge = entry(b).match(/"id":"a:unseen"|не видит атакующего|невидим/gi) ?? [];
    expect(new Set(dodge)).toEqual(new Set(['"id":"a:unseen"']));
  });

  it('detected: no penalty', () => {
    const b = fight();
    expect(shoot(b, { detected: 1 })).toEqual(['reaction', 'unseen:t']);
    expect(unseenMods(b)).toBe(0);
    expect(entry(b)).toContain('"unseen:t":1');
  });

  it('no dodge: nothing is asked', () => {
    const b = fight();
    expect(shoot(b, { dodge: false })).toEqual(['reaction']);
    expect(entry(b)).not.toContain('unseen');
  });

  it('a weapon without Гамма-сердечник: nothing is asked', () => {
    const b = fight({ gamma: false });
    expect(shoot(b)).toEqual(['reaction']);
    expect(entry(b)).not.toContain('unseen');
  });

  it('an old battle (no marker): nothing is asked, no −30', () => {
    const b = fight({ old: true });
    expect(shoot(b)).toEqual(['reaction']);
    expect(entry(b)).not.toContain('unseen');
  });

  it('a new replay carries the marker and repeats the answer', () => {
    const b = fight();
    shoot(b, { detected: 0 });
    const r = exportReplay(b);
    expect(r.unseenRule).toBe('stealth-result');
    const again = importReplay(structuredClone(r));
    expect(again.log).toEqual(b.log);
    expect(unseenMods(again)).toBe(1);
  });

  it('an unknown marker is refused', () => {
    const b = fight();
    shoot(b);
    const bad = { ...exportReplay(b), unseenRule: 'other' as 'stealth-result' };
    expect(() => importReplay(bad)).toThrow(/Неизвестное правило «Незримого»/);
  });
});

describe('A record made before ruling 213 (e9dfd12)', () => {
  const saved = structuredClone(fixture) as unknown as Replay;
  it('repeats as recorded: no question, no −30, re-export unchanged', () => {
    expect(saved.unseenRule).toBeUndefined();
    const b = importReplay(structuredClone(saved));
    expect(b.unseenRule).toBeUndefined();
    expect(b.log).toEqual(saved.log);
    expect(JSON.stringify(b.log)).not.toContain('unseen');
    expect(exportReplay(b)).toEqual(saved);
  });
});
