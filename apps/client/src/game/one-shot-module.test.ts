import { describe, expect, it } from 'vitest';
import { createBattle, weaponOf, type Battle } from './model';
import { emptyCharacter, type CharacterDocument } from './character';
import { arsenal, matchWeaponByName, weaponById } from './arsenal';
import {
  attack,
  changeStanceGrip,
  getEngine,
  nextTurn,
  oneShotLoaded,
  resumeAttack,
  startCombat,
  takeWeapon,
  turnAction,
  turnInfo,
  weaponInHand,
  type AttackCommand,
} from './engine';
import { fixedDice } from './dice';
import { describeEntry } from './journal';
import { exportReplay, importReplay, type Replay } from './replay';
import { parseCharacterFile, serializeCharacter } from './character-file';
import { characterFromGenerator, type GeneratorCharacter } from './generator-import';
import generator from './fixtures/generator-human-a37.json';
import fixture from './fixtures/replay-62476c8-one-shot-old.json';
import {
  buildWeapon,
  oneShotPistolProblem,
} from '../../../../packages/canonical-data/src/weapon-mods';
import type { DiceSource } from '@kadat/contracts';

// F53 «Модуль одного выстрела» (Арсенал, «Дополнения к оружию», строка 53; решение автора 215,
// «Отдельный бросок по НС»): при атаке этим ХтХ-оружием — за СД отдельный обычный тест НС по
// правилу пистолета в ближнем бою (C32: без поправок дистанции и прицелов). Промах удара не
// отменяет выстрел; цель реагирует по общим правилам. Без автопопадания и без урона к удару.
// Профиль: болт-/стаб-пистолет, 1/-/-, магазин 1, перезарядка 2 ОД; модуль 1 кг.

type W = CharacterDocument['weapons'][number];
const F53 = 'Модуль одного выстрела';
const sword = matchWeaponByName('Цепной меч')!;
const stub = weaponById('Стаб и РПУ:Стаб-пистолет')!;
const bolt = weaponById('Болт:Болт-пистолет')!;

function scene(weapon: Partial<W>, opts: { dodge?: number; wounds?: number } = {}): Battle {
  const b = createBattle([
    {
      character: {
        ...emptyCharacter('s', 'Боец'),
        weapons: [{ name: 'Меч', ref: sword.id, ...weapon }],
      },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    {
      character: {
        ...emptyCharacter('t', 'Цель'),
        ...(opts.dodge ? { skills: [{ name: 'Уклонение', bonus: opts.dodge }] } : {}),
        ...(opts.wounds ? { wounds: opts.wounds } : {}),
      },
      side: 'b',
      at: { x: 6.5, y: 10.5 },
      id: 't',
    },
  ] as Parameters<typeof createBattle>[0]);
  if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
}
/** d100 rolls in order (blow, then shot, then reactions); every other die shows 3. */
const d100 = (...values: number[]): DiceSource => {
  let i = 0;
  return { roll: (s: number) => (s === 100 ? (values[i++] ?? 50) : 3) };
};
const blow = (extra: Partial<AttackCommand> = {}): AttackCommand => ({
  id: 'a',
  actor: 's',
  target: 't',
  weapon: 's:0',
  mode: 'single',
  targetActivity: 'REST',
  defense: 'DECLINE',
  answers: { 'cover:t': 0, 'os:cover:t': 0 },
  ...extra,
});
/** Answers the GM questions: `os:reaction` with `dodge`, all others 0. */
function finish(b: Battle, dice: DiceSource, dodge = 0) {
  const asked: string[] = [];
  for (let i = 0; i < 10; i++) {
    const q = turnInfo(b).pending?.question;
    if (!q) break;
    asked.push(q.key);
    resumeAttack(b, dice, { [q.key]: q.key.endsWith('reaction') ? dodge : 0 });
  }
  expect(turnInfo(b).pending).toBeNull();
  return asked;
}
const journalSummary = (b: Battle) =>
  b.log
    .map((e) => JSON.stringify(describeEntry(e)))
    .reverse()
    .find((t) => t.includes('Модуль одного выстрела')) ?? '';
const last = (b: Battle) => JSON.stringify(b.log.at(-1));
type Check = { rawRoll: number; outcome: string; target: number };
/** The blow's and the shot's tests from the journal entry of the attack. */
function outcome(b: Battle) {
  const r = (b.log.at(-1) as unknown as { detail: { result: Record<string, unknown> } }).detail
    .result as {
    attack: Check;
    oneShot: { attack: Check; hits?: unknown[]; characteristic?: string };
  };
  const shotCheck = (r.oneShot.attack as unknown as { check: Check }).check;
  return {
    blow: { roll: r.attack.rawRoll, outcome: r.attack.outcome },
    shot: {
      roll: shotCheck.rawRoll,
      outcome: shotCheck.outcome,
    },
    shotHits: r.oneShot.hits?.length ?? 0,
  };
}
/** A refusal before any roll: only a `rejected` journal entry, no dice, nothing committed. */
function refused(b: Battle, run: () => unknown, reason: RegExp) {
  const n = b.log.length;
  const loaded = oneShotLoaded(b, 's:0');
  expect(run).toThrow(reason);
  expect(b.log.length).toBe(n + 1);
  const e = b.log.at(-1) as unknown as {
    type: string;
    detail: { rolls: unknown[]; committed: boolean };
  };
  expect(e.type).toBe('rejected');
  expect(e.detail.rolls).toEqual([]);
  expect(e.detail.committed).toBe(false);
  expect(oneShotLoaded(b, 's:0')).toBe(loaded);
}
const round = (b: Battle) => {
  do nextTurn(b, { roll: () => 5 });
  while (turnInfo(b).active !== 's');
};
const od = (b: Battle) => turnInfo(b).od ?? 0;
const module = { mods: [F53], oneShotPistol: stub.id };

describe('F53: what goes into the module, its profile and mass', () => {
  it('only a bolt or stub pistol', () => {
    expect(oneShotPistolProblem(stub)).toBeNull();
    expect(oneShotPistolProblem(bolt)).toBeNull();
    expect(oneShotPistolProblem(weaponById('Лаз:Лазпистолет')!)).toMatch(/болт- или стаб-/);
    expect(oneShotPistolProblem(weaponById('Стаб и РПУ:Помповый дробовик')!)).toMatch(
      /болт- или стаб-/,
    );
  });

  it('1/-/-, magazine 1, reload 2 ОД; the host gains 1 kg', () => {
    const b = scene({ mods: [F53], oneShotPistol: bolt.id });
    const os = weaponOf(b, 's:0:os')!;
    expect(os.mountedOn).toBe('s:0');
    expect(os.name).toBe('Меч — модуль одного выстрела (Болт-пистолет)');
    expect(os.arsenal!.rof).toEqual({ single: 1, short: null, long: null });
    expect(os.arsenal!.magazine).toBe(1);
    expect(os.arsenal!.reload).toEqual({ od: 2, text: '2 ОД' });
    expect(os.arsenal!.damageText).toBe(bolt.damageText);
    expect(os.capacity).toBe(1);
    expect(sword.mass.kg).toBe(3);
    expect(buildWeapon(arsenal, sword, [F53]).weapon.mass.kg).toBe(4);
    expect(oneShotLoaded(b, 's:0')).toBe(1);
    expect(weaponInHand(b, 's:0:os')).toBe(true);
  });

  it('no pistol chosen (an old build): no module weapon, the box is refused', () => {
    const b = scene({ mods: [F53] });
    expect(weaponOf(b, 's:0:os')).toBeNull();
    expect(oneShotLoaded(b, 's:0')).toBeNull();
    refused(b, () => attack(b, blow({ oneShot: true }), d100(1, 1)), /у этого оружия его нет/);
  });
});

describe('F53 in a fight (ruling 215)', () => {
  it('blow hits, shot misses: two separate tests; СД spent, ОД only for the blow', () => {
    const b = scene(module);
    const odBefore = od(b);
    const r = attack(b, blow({ oneShot: true }), d100(1, 50, 90)); // blow, its hit location, shot
    finish(b, d100());
    expect(r.status).toBe('RESOLVED');
    expect((r as { result: object }).result).toHaveProperty('oneShot');
    expect(oneShotLoaded(b, 's:0')).toBe(0);
    expect(od(b)).toBe(odBefore - 1);
    expect(getEngine(b).wounds.combat.session.turn?.flags).toEqual([
      'attack:a',
      'free-action:a:os',
    ]);
    const res = outcome(b);
    expect(res.blow).toEqual({ roll: 1, outcome: 'success' });
    expect(res.shot).toMatchObject({ roll: 90, outcome: 'failure' });
    expect(res.shotHits).toBe(0);
    expect(journalSummary(b)).toMatch(/Модуль одного выстрела \(СД\): промах\./);
    // A later free action in this turn is refused: the СД is gone.
    expect(() =>
      changeStanceGrip(b, { id: 'st', actor: 's', weapon: 's:0', stance: 'standard' }),
    ).toThrow();
  });

  it('blow misses, shot still fires and can hit', () => {
    const b = scene(module);
    attack(b, blow({ oneShot: true }), d100(95, 1));
    finish(b, d100());
    expect(oneShotLoaded(b, 's:0')).toBe(0);
    const res = outcome(b);
    expect(res.blow).toEqual({ roll: 95, outcome: 'failure' });
    expect(res.shot).toMatchObject({ roll: 1, outcome: 'success' });
    expect(res.shotHits).toBe(1);
    const purposes = (b.log.at(-1) as unknown as { detail: { rollPurposes: string[] } }).detail
      .rollPurposes;
    expect(purposes[0]).toBe('тест попадания');
    expect(purposes[1]).toBe('тест попадания модуля одного выстрела (НС)');
  });

  it('the target may dodge the shot by the general rules', () => {
    const b = scene(module, { dodge: 30 });
    attack(b, blow({ oneShot: true }), d100(90, 1, 1));
    const asked = finish(b, d100(1), 1);
    expect(asked).toContain('os:reaction');
    expect(last(b)).toContain('"os:reaction":1');
    expect(journalSummary(b)).toMatch(/Модуль одного выстрела \(СД\): цель уклонилась\./);
  });

  it('C32: the range modifier is left out of the module shot', () => {
    const b = scene(module);
    attack(b, blow({ oneShot: true }), d100(90, 90));
    finish(b, d100());
    expect(last(b)).toContain('«Бой» C32');
  });

  it('refused before any roll when the СД is already spent; nothing changes', () => {
    const b = scene(module);
    changeStanceGrip(b, { id: 'st', actor: 's', weapon: 's:0', stance: 'standard' });
    refused(b, () => attack(b, blow({ oneShot: true }), d100(1, 1)), /СД в этом ходу/);
    expect(oneShotLoaded(b, 's:0')).toBe(1);
  });

  it('one shot only; empty — refused; reload 2 ОД refills', () => {
    const b = scene(module);
    attack(b, blow({ oneShot: true }), d100(90, 90));
    finish(b, d100());
    round(b);
    refused(b, () => attack(b, blow({ id: 'b', oneShot: true }), d100(1, 1)), /не заряжен/);
    const odBefore = od(b);
    turnAction(b, { id: 'r', actor: 's', type: 'reload', weapon: 's:0:os' });
    expect(od(b)).toBe(odBefore - 2);
    expect(oneShotLoaded(b, 's:0')).toBe(1);
  });

  it('no СД for free: counterattack and two-weapon attacks are refused', () => {
    const b = scene(module);
    refused(
      b,
      () => attack(b, blow({ oneShot: true, counter: 'x' }), d100(1, 1)),
      /только атакой в свой ход/,
    );
    refused(
      b,
      () => attack(b, blow({ id: 'c', oneShot: true, second: 's:0' }), d100(1, 1)),
      /не решено автором|Выберите второе оружие/,
    );
    expect(oneShotLoaded(b, 's:0')).toBe(1);
  });

  it('a standalone shot from the module is an ordinary pistol shot (1 ОД, no СД)', () => {
    const b = scene(module);
    const odBefore = od(b);
    attack(
      b,
      {
        id: 'p',
        actor: 's',
        target: 't',
        weapon: 's:0:os',
        mode: 'single',
        targetActivity: 'REST',
        answers: { 'cover:t': 0 },
      },
      d100(90),
    );
    finish(b, d100());
    expect(oneShotLoaded(b, 's:0')).toBe(0);
    expect(od(b)).toBe(odBefore - 1);
    expect(last(b)).not.toContain('free-action:');
  });

  it('a new replay repeats the log', () => {
    const b = scene(module, { dodge: 30 });
    attack(b, blow({ oneShot: true }), d100(1, 1, 1));
    finish(b, d100(1), 1);
    const again = importReplay(structuredClone(exportReplay(b)));
    expect(again.log).toEqual(b.log);
    expect(oneShotLoaded(again, 's:0')).toBe(0);
  });
});

describe('F53: the blow already took the target out (ruling 215, variant 2)', () => {
  // «Потратить СД и патрон без урона»: the blow and its 1 ОД stand; the module still fires —
  // СД, one round, its own НС test — but no second wound, no reaction, no rollback.
  type Shot = {
    targetDown?: boolean;
    hits: unknown[];
    attack: { check: { rawRoll: number; outcome: string } };
  };
  const shotOf = (b: Battle) =>
    (b.log.at(-1) as unknown as { detail: { result: { oneShot: Shot } } }).detail.result.oneShot;
  const woundsOnTarget = (b: Battle) =>
    JSON.stringify(
      (b.log.at(-1) as unknown as { detail: { coreLogs: unknown[] } }).detail.coreLogs,
    ).match(/"hitId":"a:os/g)?.length ?? 0;
  function kill(pistol: string, shotRoll: number) {
    const b = scene({ mods: [F53], oneShotPistol: pistol }, { wounds: 1 });
    const odBefore = od(b);
    // Damage dice at 10: the blow kills (0 wounds and a fatal consequence), not just agony.
    let i = 0;
    const d100s = [1, shotRoll];
    const dice: DiceSource = { roll: (n: number) => (n === 100 ? (d100s[i++] ?? 50) : 10) };
    const r = attack(b, blow({ oneShot: true }), dice);
    const asked = finish(b, dice);
    return { b, r, odBefore, asked };
  }

  for (const [label, roll, outcome, text] of [
    ['the shot hits', 1, 'success', 'попадание'],
    ['the shot misses', 99, 'failure', 'промах'],
  ] as const)
    it(`${label}: blow kept, СД and round spent, no damage, no reaction`, () => {
      const { b, r, odBefore, asked } = kill(stub.id, roll);
      expect(r.status).toBe('RESOLVED');
      expect(asked).toEqual([]);
      expect(getEngine(b).wounds.actors.t!.life.status).toBe('DEAD');
      expect(b.hp.t).toBe(0);
      expect(od(b)).toBe(odBefore - 1);
      expect(oneShotLoaded(b, 's:0')).toBe(0);
      expect(getEngine(b).wounds.combat.session.turn?.flags).toEqual([
        'attack:a',
        'free-action:a:os',
      ]);
      const shot = shotOf(b);
      expect(shot.targetDown).toBe(true);
      expect(shot.attack.check).toMatchObject({ rawRoll: roll, outcome });
      expect(shot.hits).toEqual([]);
      expect(woundsOnTarget(b)).toBe(0);
      const e = b.log.at(-1) as unknown as { detail: { rollPurposes: string[] } };
      expect(e.detail.rollPurposes.at(-1)).toBe('тест попадания модуля одного выстрела (НС)');
      expect(journalSummary(b)).toContain(
        `Модуль одного выстрела (СД): цель уже выбыла — ${text} без урона; СД и патрон потрачены.`,
      );
      const again = importReplay(structuredClone(exportReplay(b)));
      expect(again.log).toEqual(b.log);
      expect(oneShotLoaded(again, 's:0')).toBe(0);
    });

  it('a bolt pistol («Взрыв»): no blast at the fallen target, the attacker unhurt', () => {
    const { b, asked } = kill(bolt.id, 1);
    expect(asked).toEqual([]);
    expect(b.hp.s).toBe(10);
    expect(shotOf(b)).toMatchObject({ targetDown: true, hits: [] });
    expect(oneShotLoaded(b, 's:0')).toBe(0);
  });

  it('agony is not «out»: the target is alive (rulings 83, 172) — general rules, as before', () => {
    const b = scene(module, { wounds: 1 });
    attack(b, blow({ oneShot: true }), d100(1, 50, 1, 50));
    finish(b, d100(50));
    expect(getEngine(b).wounds.actors.t!.life.status).toBe('AGONY');
    const shot = shotOf(b);
    expect(shot.targetDown).toBeUndefined();
    expect(shot.hits).toHaveLength(1);
  });

  it('control: the target survives the blow — the shot wounds as before', () => {
    const b = scene(module, { wounds: 30 });
    attack(b, blow({ oneShot: true }), d100(1, 50, 1, 50));
    finish(b, d100(50));
    const shot = shotOf(b);
    expect(shot.targetDown).toBeUndefined();
    expect(shot.hits).toHaveLength(1);
    expect(getEngine(b).wounds.actors.t!.life.status).toBe('ALIVE');
    expect(journalSummary(b)).toMatch(/Модуль одного выстрела \(СД\): [А-Яа-я]+ — урон \d+\./);
  });
});

describe('F53: saving and handing over', () => {
  it('the character file keeps the pistol; a wrong type is refused', () => {
    const c = {
      ...emptyCharacter('s', 'Боец'),
      weapons: [{ name: 'Меч', ref: sword.id, ...module }],
    };
    expect(parseCharacterFile(serializeCharacter(c)).weapons[0]!.oneShotPistol).toBe(stub.id);
    const bad = JSON.parse(serializeCharacter(c));
    bad.character.weapons[0].oneShotPistol = 5;
    expect(() => parseCharacterFile(JSON.stringify(bad))).toThrow();
  });

  it('the generator build goes over; refused ones are reported, not kept', () => {
    const c = characterFromGenerator(
      {
        ...(generator as unknown as GeneratorCharacter),
        weapons: [
          { name: 'А', ref: sword.id, mods: [F53], oneShotPistol: bolt.id },
          { name: 'Б', ref: sword.id, mods: [F53], oneShotPistol: 'Лаз:Лазпистолет' },
          { name: 'В', ref: sword.id, mods: [], oneShotPistol: stub.id },
        ],
      },
      'g',
    );
    const by = (n: string) => c.weapons.find((w) => w.name === n)!;
    expect(by('А').oneShotPistol).toBe(bolt.id);
    expect(by('Б')).not.toHaveProperty('oneShotPistol');
    expect(by('В')).not.toHaveProperty('oneShotPistol');
    expect(c.notes).toMatch(/Б \(пистолет модуля не перенесён: .*болт- или стаб-/);
    expect(c.notes).toMatch(/В \(пистолет модуля не перенесён/);
  });
});

describe('A record made before ruling 215 (62476c8)', () => {
  const saved = structuredClone(fixture) as unknown as Replay;
  it('repeats as recorded; re-export unchanged', () => {
    const b = importReplay(structuredClone(saved));
    expect(b.log).toEqual(saved.log);
    expect(JSON.stringify(b.log)).not.toContain(':os');
    expect(exportReplay(b)).toEqual(saved);
  });
});
