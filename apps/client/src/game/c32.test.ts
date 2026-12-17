import { applyStunned } from '@kadat/rules-engine';
import { expect, it, vi } from 'vitest';
import { createBattle, type Battle } from './model';
import { emptyCharacter } from './character';
import { attack, previewAttack, getEngine, startCombat, weaponInHand, takeWeapon } from './engine';
import { fixedDice } from './dice';
import { describeEntry } from './journal';
import { exportReplay, importReplay } from './replay';
import * as catalog from './arsenal';

const shot = {
  id: 'shot',
  actor: 's',
  target: 't',
  weapon: 's:0',
  targetActivity: 'REST' as const,
  defense: 'DECLINE' as const,
  answers: { 'cover:t': 0 },
};
const pistol = 'Стаб и РПУ:Стаб-пистолет';
function scene(
  distance = 1,
  mods = ['ЛЦУ'],
  ref = pistol,
  cartridge?: string,
  pattern?: string,
  third = false,
) {
  const b = createBattle([
    {
      character: {
        ...emptyCharacter('s', 'Стрелок'),
        weapons: [
          {
            name: 'Пистолет',
            ref,
            mods,
            ...(pattern ? { pattern } : {}),
            ...(cartridge ? { cartridge } : {}),
          },
        ],
      },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    {
      character: emptyCharacter('t', 'Цель'),
      side: 'b',
      at: { x: 5.5 + distance, y: 10.5 },
      id: 't',
    },
    ...(third
      ? [
          {
            character: emptyCharacter('u', 'Третий'),
            side: 'a' as const,
            at: { x: 6.5 + distance, y: 10.5 },
            id: 'u',
          },
        ]
      : []),
  ]);
  if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
  startCombat(b, fixedDice(third ? '10:9,10:2,10:1' : '10:9,10:2'));
  return b;
}
function preview(b: Battle) {
  const p = previewAttack(b, shot);
  if (p.status !== 'ready') throw Error(JSON.stringify(p));
  return p;
}
const fire = (b: Battle) => attack(b, shot, { roll: (s) => (s === 100 ? 89 : 3) });
it('C32: preview, roll, journal and replay agree', () => {
  const b = scene(),
    p = preview(b);
  expect(p.modifiers).toContainEqual(
    expect.objectContaining({ id: 'ranged:range', included: false }),
  );
  expect(p.modifiers).toContainEqual(
    expect.objectContaining({ id: 'shot:own-melee', value: -20, included: true }),
  );
  expect(p.modifiers.some((m) => m.label.includes('Прицел'))).toBe(false);
  fire(b);
  const entry = b.log.at(-1)!;
  expect(entry.detail).toMatchObject({
    result: { attack: { check: { target: p.target, rawRoll: 89 } } },
  });
  expect(JSON.stringify(describeEntry(entry))).toContain('Промах');
  expect(importReplay(exportReplay(b)).log).toEqual(b.log);
});
it('nearby without contact and pre-C32 replay retain +30 and laser +10', () => {
  const b = scene(),
    near = preview(scene(2));
  delete b.pistolMeleeRule;
  delete b.shootingMeleeRule;
  expect(preview(b).target).toBe(near.target);
  const prior = scene();
  delete prior.shootingMeleeRule;
  expect(near.target - preview(prior).target).toBe(40);
  fire(prior);
  expect(importReplay(exportReplay(prior)).log).toEqual(prior.log);
  fire(b);
  expect(importReplay(exportReplay(b)).log).toEqual(b.log);
});
it('prone retains its modifier and does not prevent fighting', () => {
  const b = scene();
  Object.assign(getEngine(b).wounds.combat.actors.t!, { posture: 'prone' });
  expect(preview(b).modifiers).toContainEqual(
    expect.objectContaining({ id: 'shot:target-prone', included: true }),
  );
  expect(preview(b).modifiers).toContainEqual(
    expect.objectContaining({ id: 'ranged:range', included: false }),
  );
});
it.each(['AGONY', 'STABILIZED'])('contact with %s is not melee', (status) => {
  const b = scene();
  Object.assign(getEngine(b).wounds.actors.t!.life, { status });
  expect(preview(b).target).toBe(preview(scene(2)).target);
});
it('buckshot stays point-blank even when centres are over 3 m apart', () => {
  const lookup = catalog.weaponById;
  const stub = lookup(pistol)!;
  const trait = lookup('Стаб и РПУ:Помповый дробовик')!.properties.find(
    (p) => p.name === 'Картечь',
  )!;
  const mock = vi
    .spyOn(catalog, 'weaponById')
    .mockImplementation((id) =>
      id === pistol ? { ...stub, properties: [...stub.properties, trait] } : lookup(id),
    );
  try {
    const b = scene(4, []);
    b.footprints.t = { width: 7, height: 1 };
    expect(preview(b).target).toBe(preview(scene(1, [])).target);
    fire(b);
    expect(b.log.at(-1)!.detail).toMatchObject({
      result: { attack: { range: { distance: 4, band: 'point-blank', modifier: 0 } } },
    });
  } finally {
    mock.mockRestore();
  }
});

it('kneeling and diagonal contact count', () => {
  const b = scene();
  b.positions.t!.y += 1;
  Object.assign(getEngine(b).wounds.combat.actors.t!, { posture: 'kneeling' });
  expect(preview(b).target).toBe(preview(scene()).target);
});
it('stun with restricted reactions leaves +20, laser and point-blank in place', () => {
  const b = scene();
  const combat = getEngine(b).wounds.combat;
  const source = { kind: 'weapon-property', id: 'stun' };
  const { result } = applyStunned(combat.session, {
    id: 'stun',
    actor: { actorId: 't' },
    durationRounds: 1,
    source,
    provenance: { source, reason: 'Оглушение' },
  });
  Object.assign(combat, { session: result });
  const p = preview(b);
  for (const [id, value] of [
    ['shot:target-stunned', 20],
    ['ranged:range', 30],
    ['shot:mod-bs', 10],
  ])
    expect(p.modifiers).toContainEqual(expect.objectContaining({ id, value, included: true }));
});

it('preserves guided ammunition alongside an excluded laser sight', () => {
  const b = scene(1, ['ЛЦУ'], 'Болт:Болт-пистолет', 'Болт:Искатель');
  const p = preview(b);
  expect(p.modifiers).toContainEqual(
    expect.objectContaining({ id: 'shot:mod-ammo', value: 10, included: true }),
  );
  expect(p.modifiers.some((m) => m.id === 'shot:mod-bs')).toBe(false);
});

const las = (distance = 1, pattern?: string, third = false) =>
  scene(distance, [], 'Лаз:Хот-шот лазган', undefined, pattern, third);
const included = (b: Battle) =>
  Object.fromEntries(
    preview(b)
      .modifiers.filter((m) => m.included)
      .map((m) => [m.id, m.value]),
  );
it.each([undefined, 'Лаз:Аккатран'])('own melee penalty and actual roll: %s', (pattern) => {
  const b = las(1, pattern);
  const mods = included(b);
  expect(mods['shot:own-melee']).toBe(pattern ? -10 : -20);
  expect(mods['ranged:range']).toBeUndefined();
  expect(mods['ranged:mode']).toBe(10);
  if (pattern) expect(mods['shot:mod-bs']).toBe(10);
  const p = preview(b);
  fire(b);
  expect(b.log.at(-1)!.detail).toMatchObject({
    result: { attack: { check: { target: p.target, rawRoll: 89 } } },
  });
  expect(importReplay(exportReplay(b)).log).toEqual(b.log);
});
it('third-party melee is independent, including for Аккатран', () => {
  const pattern = 'Лаз:Аккатран';
  const both = included(las(1, pattern, true));
  expect(both['shot:target-engaged']).toBe(-20);
  expect(both['shot:own-melee']).toBe(-10);
  const b = las(2, pattern, true);
  expect(included(b)['shot:target-engaged']).toBe(-20);
  expect(included(b)['shot:own-melee']).toBeUndefined();
  expect(included(b)['ranged:range']).toBe(30);
  delete b.shootingMeleeRule;
  expect(included(b)['shot:target-engaged']).toBe(-10);
  fire(b);
  expect(importReplay(exportReplay(b)).log).toEqual(b.log);
});
it('helpless at contact and a gap both retain point-blank', () => {
  const b = las();
  Object.assign(getEngine(b).wounds.actors.t!, { conditions: [{ type: 'Helpless', effects: [] }] });
  for (const battle of [b, las(2)]) {
    const mods = included(battle);
    expect(mods['shot:own-melee']).toBeUndefined();
    expect(mods['ranged:range']).toBe(30);
  }
});
