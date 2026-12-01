import { describe, expect, it } from 'vitest';
import { createBattle, weaponOf } from './model';
import { emptyCharacter } from './character';
import { arsenal, matchWeaponByName, weaponTraits } from './arsenal';
import { attack, getEngine, previewAttack, startCombat, takeWeapon, weaponInHand } from './engine';
import { fixedDice } from './dice';
import {
  attachmentsFor,
  buildWeapon,
  patternsFor,
} from '../../../../packages/canonical-data/src/weapon-mods';

// Ruling 194: the weapon workshop — attachments and patterns change the Arsenal weapon.
const lasgun = matchWeaponByName('Лазган')!;
const scene = (mods: string[], name = 'Лазган') => {
  const w = matchWeaponByName(name)!;
  const b = createBattle([
    {
      character: {
        ...emptyCharacter('s', 'Стрелок'),
        weapons: [{ name: w.name, ref: w.id, mods }],
      },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 25.5, y: 10.5 }, id: 't' },
  ]);
  if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
};
const shot = {
  id: 'shot',
  actor: 's',
  target: 't',
  weapon: 's:0',
  targetActivity: 'REST' as const,
  defense: 'DECLINE' as const,
};

describe('weapon workshop (ruling 194)', () => {
  it('offers only what fits', () => {
    const names = attachmentsFor(arsenal, lasgun).map((a) => a.name);
    expect(names).toContain('ЛЦУ');
    expect(names).toContain('Гамма-сердечник');
    expect(names).not.toContain('Глушитель');
    expect(names).not.toContain('Моно-заточка');
    expect(patternsFor(arsenal, lasgun).map((p) => p.name)).toContain('Люций');
  });
  it('«Компактная версия»: mass ½, damage −1, range −⅓, magazine ½', () => {
    const r = buildWeapon(arsenal, lasgun, ['Компактная версия']);
    expect(r.weapon.damageText).toBe('1к10+2 Э');
    expect(r.weapon.range.meters).toBe(67);
    expect(r.weapon.magazine).toBe(30);
    expect(r.weapon.mass.kg).toBe(1.5);
    expect(r.notes.some((x) => x.includes('Бдительность'))).toBe(true);
  });
  it('a stub gun with a silencer is «Тихое»', () => {
    const stub = matchWeaponByName('Стаб-пистолет')!;
    const r = buildWeapon(arsenal, stub, ['Глушитель']);
    expect(weaponTraits(r.weapon).traits.map((t) => t.name)).toContain('Тихое');
  });
  it('unfit attachments are refused; unread items are listed, not guessed', () => {
    expect(() => buildWeapon(arsenal, lasgun, ['Моно-заточка'])).toThrow(/не подходит/);
    const r = buildWeapon(arsenal, lasgun, ['Гамма-сердечник']);
    expect(r.weapon.penetration).toBe(3);
    expect(r.open.map((o) => o.item)).toEqual(['Гамма-сердечник']);
  });
  it('the battle takes the built profile and the chain', () => {
    const b = scene(['Компактная версия', 'Цепь']);
    expect(weaponOf(b, 's:0')!.arsenal!.magazine).toBe(30);
    expect(weaponOf(b, 's:0')!.sling).toBe(true);
  });
  it('a laser sight gives НС +10 in the attack', () => {
    const p = previewAttack(scene(['ЛЦУ']), shot);
    expect(p.status).toBe('ready');
    if (p.status === 'ready')
      expect(p.modifiers.find((m) => m.label.includes('Прицел'))?.value).toBe(10);
  });
  it('«Символ Святости»: the first jam of the fight does not happen, the second does', () => {
    const b = scene(['Символ Святости']);
    const jamRoll = { roll: (sides: number) => (sides === 100 ? 100 : 1) };
    attack(b, shot, jamRoll);
    expect(getEngine(b).wounds.combat.weapons['s:0']!.jammed).toBe(false);
    expect(getEngine(b).jamSpared?.['s:0']).toBe(true);
  });
  it('quality (ruling 196): best melee — tests +10 and +1 damage; poor ranged — «Ненадёжное»', () => {
    const sword = matchWeaponByName('Меч')!;
    const best = buildWeapon(arsenal, sword, [], null, 'Лучшее');
    expect(best.weapon.damage!.modifier).toBe(sword.damage!.modifier + 1);
    expect(best.combat).toEqual([
      { kind: 'ws', value: 10 },
      { kind: 'parry', value: 10 },
    ]);
    const poor = buildWeapon(arsenal, lasgun, [], null, 'Низкое');
    expect(weaponTraits(poor.weapon).traits.map((t) => t.name)).toContain('Ненадежное');
  });
  it('«Микро» — range −¼; «Грозовой генератор» — «Дуга (8/5)» (ruling 196)', () => {
    expect(buildWeapon(arsenal, lasgun, ['Микро']).weapon.range.meters).toBe(75);
    const sword = arsenal.weapons.find((w) => w.name === 'Силовой меч')!;
    const storm = buildWeapon(arsenal, sword, ['Грозовой генератор']);
    expect(weaponTraits(storm.weapon).traits.find((t) => t.name === 'Дуга')).toMatchObject({
      value: 8,
      text: '5',
    });
  });
});
