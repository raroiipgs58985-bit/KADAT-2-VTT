import { describe, expect, it } from 'vitest';
import { createBattle } from './model';
import { matchWeaponByName, weaponTraits } from './arsenal';
import {
  activeEmis,
  emiSensitive,
  emiStage,
  getEngine,
  nextTurn,
  previewAttack,
  startCombat,
  turnInfo,
  type AttackCommand,
} from './engine';
import { fixedDice } from './dice';

// Ruling 186: «ЭМИ (Х)» — a field of radius Х; к10 for the stage; one stage less every round;
// technological ranged weapons inside: weak −10, serious −20, dead zone — no shot.
const shot: AttackCommand = {
  id: 'shot',
  actor: 'kelus-drakar',
  target: 'pak',
  weapon: 'kelus-drakar:0',
  targetActivity: 'REST',
  defense: 'DECLINE',
};
const withField = (roll: number) => {
  const b = createBattle();
  startCombat(b, fixedDice('10:9,10:2'));
  const round = getEngine(b).wounds.combat.session.roundNumber;
  getEngine(b).emis = [{ id: 'f', x: 5.5, y: 10.5, r: 2, roll, fromRound: round }];
  return b;
};
const emiMod = (b: ReturnType<typeof createBattle>) => {
  const p = previewAttack(b, shot);
  return p.status === 'ready'
    ? p.modifiers.find((m) => m.label.startsWith('ЭМИ'))?.value
    : p.reason;
};

describe('EMI', () => {
  it('stages by the к10', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(emiStage)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it('mechanical and primitive weapons are not disturbed; las is', () => {
    const las = matchWeaponByName('Хот-шот лазган')!;
    const stub = matchWeaponByName('Стаб-пистолет')!;
    expect(emiSensitive(las, weaponTraits(las).traits)).toBe(true);
    expect(emiSensitive(stub, weaponTraits(stub).traits)).toBe(false);
  });
  it('weak −10, serious −20, dead zone — no shot', () => {
    expect(emiMod(withField(3))).toBe(-10);
    expect(emiMod(withField(5))).toBe(-20);
    expect(emiMod(withField(7))).toMatch(/Мёртвая зона ЭМИ/);
  });
  it('the field weakens by one stage each round and ends', () => {
    const b = withField(5);
    expect(activeEmis(b)[0]!.stage).toBe(2);
    for (let i = 0; i < 2; i++) nextTurn(b, fixedDice(''));
    expect(turnInfo(b).round).toBe(2);
    expect(activeEmis(b)[0]!.stage).toBe(1);
    for (let i = 0; i < 2; i++) nextTurn(b, fixedDice(''));
    expect(activeEmis(b)).toEqual([]);
  });
});

describe('EMI on technological melee weapons (ruling 189)', () => {
  it('counterparts: a power sword fights as a «Меч», a heavy hammer as a two-handed one', async () => {
    const { plainCounterpart, arsenal } = await import('./arsenal');
    const find = (name: string) => arsenal.weapons.find((w) => w.name === name);
    expect(plainCounterpart(find('Силовой меч')!)?.name).toBe('Меч');
    expect(plainCounterpart(find('Тяжёлый громовой молот')!)?.name).toBe('Двуручный боевой молот');
    expect(plainCounterpart(find('Меч')!)).toBeNull();
  });
  it('in a serious failure the chainsword strikes as a «Меч»; its own profile comes back after', async () => {
    const { placeActor, takeWeapon, attack } = await import('./engine');
    const b = createBattle();
    placeActor(b, 'pak', 6.5, 10.5);
    takeWeapon(b, { id: 'sw', actor: 'kelus-drakar', weapon: 'kelus-drakar:1' });
    startCombat(b, fixedDice('10:9,10:2'));
    const round = getEngine(b).wounds.combat.session.roundNumber;
    getEngine(b).emis = [{ id: 'f', x: 5.5, y: 10.5, r: 2, roll: 5, fromRound: round }];
    const before = getEngine(b).wounds.combat.melee!.weapons['kelus-drakar:1']!.template;
    attack(
      b,
      { ...shot, id: 'blow', weapon: 'kelus-drakar:1' },
      { roll: (sides: number) => (sides === 100 ? 99 : 5) },
    );
    const entry = JSON.stringify(b.log.at(-1));
    expect(entry).toContain('emi-plain');
    expect(getEngine(b).wounds.combat.melee!.weapons['kelus-drakar:1']!.template).toEqual(before);
  });
});

describe('EMI and power armour (ruling 191)', () => {
  const armoured = async () => {
    const { arsenal } = await import('./arsenal');
    const { emptyCharacter } = await import('./character');
    const suit = arsenal.armour.find((a) => a.name === 'Средний СД')!;
    const las = arsenal.weapons.find((w) => w.name === 'Хот-шот лазган')!;
    const b = createBattle([
      {
        character: {
          ...emptyCharacter('p', 'В броне'),
          movement: { options: [{ label: 'Базовый', skr: 5 }], current: 0 },
          armourItems: [{ name: suit.name, ref: suit.id }],
          weapons: [{ name: las.name, ref: las.id }],
        },
        side: 'a',
        at: { x: 5.5, y: 10.5 },
        id: 'p',
      },
      { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 12.5, y: 10.5 }, id: 't' },
    ]);
    startCombat(b, fixedDice('10:9,10:2'));
    return b;
  };
  it('a power armour wearer in a field: −20 to the attack, СКР − 3', async () => {
    const { movementOptions, powerArmoured } = await import('./engine');
    const b = await armoured();
    expect(powerArmoured(b, 'p')).toBe(true);
    const half = () => movementOptions(b, 'p').find((m) => m.mode === 'half-move')!.maxDistance;
    const free = half();
    const round = getEngine(b).wounds.combat.session.roundNumber;
    getEngine(b).emis = [{ id: 'f', x: 5.5, y: 10.5, r: 2, roll: 3, fromRound: round }];
    expect(half()).toBe(free! - 3);
    const p = previewAttack(b, { ...shot, actor: 'p', target: 't', weapon: 'p:0' });
    const emi = p.status === 'ready' ? p.modifiers.filter((m) => m.label.startsWith('ЭМИ')) : [];
    expect(emi.map((m) => m.value)).toEqual([-20]);
  });
});

describe('«Дуга (Х)» with one number (ruling 191)', () => {
  it('is read with a 1 m arc', async () => {
    const { arsenal } = await import('./arsenal');
    const taser = arsenal.weapons.find((w) => w.name === 'Тазерная пика')!;
    expect(weaponTraits(taser).traits.find((t) => t.name === 'Дуга')).toMatchObject({
      value: 7,
      text: '1',
    });
  });
});

describe('«Машина (Х)» and Mechanicus allies under EMI (ruling 192)', () => {
  const scene = async (attackerFactions: string[]) => {
    const { arsenal } = await import('./arsenal');
    const { emptyCharacter } = await import('./character');
    const arc = arsenal.weapons.find((w) => w.name === 'Дуговой пистолет')!;
    const b = createBattle([
      {
        character: {
          ...emptyCharacter('m', 'Техножрец'),
          factions: attackerFactions,
          weapons: [{ name: arc.name, ref: arc.id }],
        },
        side: 'a',
        at: { x: 5.5, y: 10.5 },
        id: 'm',
      },
      {
        character: { ...emptyCharacter('s', 'Сервитор'), traits: 'Машина (4)' },
        side: 'a',
        at: { x: 9.5, y: 10.5 },
        id: 's',
      },
      { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 9.5, y: 11.5 }, id: 't' },
    ]);
    startCombat(b, fixedDice('10:9,10:5,10:2'));
    return b;
  };
  it('reads the trait', async () => {
    const { machineTrait } = await import('./engine');
    const b = await scene([]);
    expect(machineTrait(b, 's')).toBe(4);
    expect(machineTrait(b, 't')).toBeNull();
  });
  it('a field spares the side the Mechanicus took out of it', async () => {
    const { emiLevelFor } = await import('./engine');
    const b = await scene(['Механикус']);
    const round = getEngine(b).wounds.combat.session.roundNumber;
    getEngine(b).emis = [
      { id: 'f', x: 9.5, y: 11, r: 2, roll: 5, fromRound: round, sparesSide: 'a' },
    ];
    expect(emiLevelFor(b, getEngine(b), 's')).toBe(0);
    expect(emiLevelFor(b, getEngine(b), 't')).toBe(2);
  });
  it('a machine in the impulse failing ВН −10 is stunned and tired by the degrees', async () => {
    const { attack } = await import('./engine');
    const b = await scene([]);
    let hundreds = 0;
    const out = attack(
      b,
      { ...shot, actor: 'm', target: 't', weapon: 'm:0' },
      { roll: (sides: number) => (sides === 100 ? (hundreds++ === 0 ? 5 : 99) : 5) },
    );
    const entry = JSON.stringify(b.log.at(-1));
    expect(out).toBeDefined();
    expect(entry).toContain('emi-machine');
    expect(getEngine(b).wounds.combat.actors['s']!.fatigue).toBeGreaterThan(0);
  });
});
