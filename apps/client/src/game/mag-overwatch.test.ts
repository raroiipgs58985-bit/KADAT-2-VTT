import { describe, expect, it } from 'vitest';
import { createBattle } from './model';
import { emptyCharacter, type CharacterDocument } from './character';
import { matchWeaponByName } from './arsenal';
import {
  attack,
  declareOverwatch,
  getEngine,
  magStatus,
  moveActor,
  nextTurn,
  pendingWatch,
  skipOverwatch,
  startCombat,
  takeWeapon,
  turnInfo,
  watchChoice,
  watchProblem,
  weaponInHand,
  weaponState,
} from './engine';
import { fixedDice } from './dice';
import { exportReplay, importReplay } from './replay';

// «Маг-ускорение» in «Дозор» (author, 2026-12-04; ruling 210): the player picks the power (or
// «Выкл.») and the shots when declaring; nothing is spent then; at the shot the charge is checked
// again and 12/20 per round spent; a shortage refuses the shot with the reason, nothing spent.
type W = CharacterDocument['weapons'][number];
const scene = (weapon: Partial<W> & { mods: string[] }) => {
  const w = matchWeaponByName('Автоган')!;
  const b = createBattle([
    {
      character: {
        ...emptyCharacter('s', 'Стрелок'),
        weapons: [{ name: w.name, ref: w.id, ...weapon }],
      },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 15.5, y: 10.5 }, id: 't' },
  ]);
  if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
  startCombat(b, fixedDice('10:9,10:2'));
  expect(turnInfo(b).active).toBe('s');
  return b;
};
const roll = { roll: (s: number) => (s === 100 ? 50 : 1) };
const watch = (
  b: ReturnType<typeof scene>,
  mode: 'single' | 'short-burst' | 'full-auto',
  power?: string,
) =>
  declareOverwatch(b, {
    id: 'ow',
    actor: 's',
    weapon: 's:0',
    mode,
    heading: 0,
    triggers: ['move'],
    ...(power !== undefined ? { power } : {}),
  });
/** The watcher passes the turn; the target steps inside the sector — the shot is owed. */
const trigger = (b: ReturnType<typeof scene>) => {
  nextTurn(b, roll);
  expect(turnInfo(b).active).toBe('t');
  moveActor(b, { id: 'm', actor: 't', mode: 'half-move', to: { x: 14.5, y: 10.5 } });
  expect(pendingWatch(b)).toMatchObject({ watcher: 's', actor: 't', fired: false });
};
const shot = (extra: Record<string, unknown> = {}) => ({
  id: 'ow-shot',
  actor: 's',
  target: 't',
  weapon: 's:0',
  overwatch: true,
  targetActivity: 'PHYSICAL_ACTION' as const,
  defense: 'DECLINE' as const,
  answers: { 'cover:t': 0 },
  ...extra,
});
const charge = (b: ReturnType<typeof scene>) => magStatus(b, 's:0')!.left;
const reaction = (b: ReturnType<typeof scene>) => turnInfo(b).reactions['s'];
const logOf = (b: ReturnType<typeof scene>) => JSON.stringify(b.log.at(-1));

describe('«Маг-ускорение» in «Дозор»', () => {
  it('on: the chosen mode and shots are stored; nothing spent when declaring; 12 per round at the shot', () => {
    const b = scene({ mods: ['Маг-ускорение'], magSource: 'Лаз:Стандартная' });
    watch(b, 'short-burst', 'Средний');
    expect(charge(b)).toBe(60); // declaring spends no charge
    expect(weaponState(b, 's:0').rounds).toBe(30);
    expect(getEngine(b).watch?.['s']).toEqual({ triggers: ['move'], power: 'Средний' });
    expect(watchChoice(b, 's')).toMatchObject({ power: 'Средний', mode: 'short-burst', shots: 3 });
    trigger(b);
    attack(b, shot(), roll); // the UI sends no power: the stored one is used, not a default
    expect(charge(b)).toBe(60 - 3 * 12);
    expect(weaponState(b, 's:0').rounds).toBe(27);
    expect(logOf(b)).toContain('"mode":"Средний"');
    expect(logOf(b)).toContain('"type":"mag-charge"');
    expect(pendingWatch(b)!.fired).toBe(true);
    expect(reaction(b)).toBeFalsy();
  });

  it('off: «Выкл.» fires the profile without the module; no charge; the ammunition as before', () => {
    const b = scene({ mods: ['Маг-ускорение'], magSource: 'Лаз:Стандартная' });
    watch(b, 'short-burst', 'Выкл.');
    trigger(b);
    attack(b, shot(), roll);
    expect(charge(b)).toBe(60);
    expect(getEngine(b).magCharge).toBeUndefined();
    expect(weaponState(b, 's:0').rounds).toBe(27);
    expect(logOf(b)).toContain('"mode":"Выкл."');
    expect(logOf(b)).not.toContain('mag-charge');
  });

  it('the chosen volume is not substituted: another mode or power at the shot is refused', () => {
    const b = scene({ mods: ['Маг-ускорение'], magSource: 'Лаз:Стандартная' });
    watch(b, 'single', 'Макс');
    trigger(b);
    expect(() => attack(b, shot({ mode: 'short-burst' }), roll)).toThrow(
      /В дозоре выбран режим огня «одиночный»/,
    );
    expect(() => attack(b, shot({ power: 'Выкл.' }), roll)).toThrow(
      /В дозоре выбран режим мощности «Макс»/,
    );
    expect(charge(b)).toBe(60);
    attack(b, shot({ mode: 'single', power: 'Макс' }), roll);
    expect(charge(b)).toBe(48);
    expect(weaponState(b, 's:0').rounds).toBe(29);
  });

  it('not enough charge when declaring: refused with the reason; nothing changes', () => {
    const b = scene({ mods: ['Маг-ускорение'], magSource: 'Лаз:Одноразовая' }); // 20: 1 shot
    expect(watchProblem(b, 's:0', 'short-burst', 'Мин')).toMatch(
      /хватит на 1 выстр\. \(20 зар\., 12 на выстрел\), а нужно 3/,
    );
    expect(() => watch(b, 'short-burst', 'Мин')).toThrow(/хватит на 1 выстр/);
    expect(getEngine(b).wounds.combat.actors['s']!.overwatch).toBeUndefined();
    expect(getEngine(b).turnEnded).toBeFalsy();
    expect(turnInfo(b).active).toBe('s');
    // A mode the chosen profile does not have is refused too; no source — only «Выкл.».
    expect(watchProblem(b, 's:0', 'single', 'Нет такого')).toMatch(/Нет режима мощности/);
    const none = scene({ mods: ['Маг-ускорение'] });
    expect(() => watch(none, 'single', 'Мин')).toThrow(/не подключён источник питания/);
    watch(none, 'single', 'Выкл.');
    expect(getEngine(none).watch?.['s']?.power).toBe('Выкл.');
  });

  it('not enough charge at the shot: refused with the reason, nothing spent; passing spends nothing', () => {
    const b = scene({ mods: ['Маг-ускорение'], magSource: 'Лаз:Одноразовая' });
    watch(b, 'single', 'Мин'); // 20 ≥ 12 — allowed when declaring
    trigger(b);
    getEngine(b).magCharge = { 's:0': 8 }; // the source ran down meanwhile
    expect(watchChoice(b, 's')!.problem).toMatch(/разряжен \(8 зар\., нужно 12 на выстрел\)/);
    expect(() => attack(b, shot(), roll)).toThrow(/разряжен/);
    // No partial shot, no silent «Выкл.»: the charge, the rounds and the reaction stay.
    expect(charge(b)).toBe(8);
    expect(weaponState(b, 's:0').rounds).toBe(30);
    expect(reaction(b)).toBeTruthy();
    expect(pendingWatch(b)!.fired).toBe(false);
    skipOverwatch(b, { watcher: 's' });
    expect(charge(b)).toBe(8);
    expect(weaponState(b, 's:0').rounds).toBe(30);
    expect(reaction(b)).toBeTruthy();
  });

  it('without the module: as before; a power is refused; an old overwatch without power still works', () => {
    const plain = scene({ mods: [] });
    expect(() => watch(plain, 'single', 'Выкл.')).toThrow(/Нет режима мощности «Выкл\.»/);
    watch(plain, 'short-burst');
    expect(getEngine(plain).watch?.['s']).toEqual({ triggers: ['move'] });
    expect(watchChoice(plain, 's')).toMatchObject({ power: null, problem: null });
    trigger(plain);
    attack(plain, shot({ mode: 'short-burst' }), roll);
    expect(weaponState(plain, 's:0').rounds).toBe(27);

    // An overwatch declared before ruling 210 (no power): the shot goes by the attack's default.
    const old = scene({ mods: ['Маг-ускорение'], magSource: 'Лаз:Стандартная' });
    watch(old, 'single');
    expect(getEngine(old).watch?.['s']).toEqual({ triggers: ['move'] });
    trigger(old);
    attack(old, shot({ mode: 'single' }), roll);
    expect(charge(old)).toBe(48);
  });

  it('a replay repeats the declared choice and the charge', () => {
    const b = scene({ mods: ['Маг-ускорение'], magSource: 'Лаз:Стандартная' });
    watch(b, 'short-burst', 'Мин');
    trigger(b);
    attack(b, shot(), roll);
    const again = importReplay(exportReplay(b));
    expect(magStatus(again, 's:0')!.left).toBe(24);
    expect(weaponState(again, 's:0').rounds).toBe(27);
  });
});
