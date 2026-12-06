import { describe, expect, it } from 'vitest';
import { createBattle, weaponOf, type Battle } from './model';
import { emptyCharacter, type CharacterDocument } from './character';
import { arsenal, matchWeaponByName, weaponById } from './arsenal';
import {
  attack,
  nextTurn,
  otherWeaponInHand,
  startCombat,
  takeWeapon,
  turnAction,
  turnInfo,
  weaponInHand,
  weaponState,
} from './engine';
import { fixedDice } from './dice';
import { exportReplay, importReplay } from './replay';
import { parseCharacterFile, serializeCharacter } from './character-file';
import { characterFromGenerator, type GeneratorCharacter } from './generator-import';
import generator from './fixtures/generator-human-a37.json';
import {
  buildWeapon,
  underWeaponProblem,
} from '../../../../packages/canonical-data/src/weapon-mods';

// F45 «Подствольное оружие» (Арсенал, «Дополнения к оружию», строка 45; решение автора
// 2026-12-06): «Оружие получает второй профиль согласно установленному под стволом, ОС оружие
// должно иметь модификацию Компактное, Пистолеты можно устанавливать полноразмерные. Огонь
// одновременно … только после установки Комби-спуска …, в остальном … только раздельно».
// Масса «1+масса оружия».

type W = CharacterDocument['weapons'][number];
const F45 = 'Подствольное оружие';
const lasgun = matchWeaponByName('Лазган')!;
const stub = weaponById('Стаб и РПУ:Стаб-пистолет')!;
const pump = weaponById('Стаб и РПУ:Помповый дробовик')!;

function scene(weapon: Partial<W>): Battle {
  const b = createBattle([
    {
      character: {
        ...emptyCharacter('s', 'Стрелок'),
        weapons: [{ name: 'Комби', ref: lasgun.id, ...weapon }],
      },
      side: 'a',
      at: { x: 5.5, y: 10.5 },
      id: 's',
    },
    { character: emptyCharacter('t', 'Цель'), side: 'b', at: { x: 12.5, y: 10.5 }, id: 't' },
  ]);
  if (!weaponInHand(b, 's:0')) takeWeapon(b, { id: 'take', actor: 's', weapon: 's:0' });
  startCombat(b, fixedDice('10:9,10:2'));
  return b;
}
const miss = { roll: (s: number) => (s === 100 ? 95 : 3) };
const shot = (id: string, weapon: string) => ({
  id,
  actor: 's',
  target: 't',
  weapon,
  mode: 'single' as const,
  targetActivity: 'REST' as const,
  defense: 'DECLINE' as const,
  answers: { 'cover:t': 0 },
});
/** Back to the shooter's turn. */
const round = (b: Battle) => {
  do nextTurn(b, { roll: () => 5 });
  while (turnInfo(b).active !== 's');
};

describe('F45: what may go under the barrel', () => {
  it('a pistol goes full-size; an ОС only with «Компактная версия»', () => {
    expect(underWeaponProblem(stub)).toBeNull();
    expect(underWeaponProblem(stub, ['Компактная версия'])).toBeNull();
    expect(underWeaponProblem(pump, ['Компактная версия'])).toBeNull();
    expect(underWeaponProblem(pump)).toMatch(/только с «Компактная версия»/);
    expect(underWeaponProblem(weaponById('Лаз:Лазган')!)).toMatch(/Компактная версия/);
    expect(underWeaponProblem(matchWeaponByName('Цепной меч')!)).toMatch(/пистолет или/);
    // Other attachments on the weapon under the barrel are not in the row: refused.
    expect(underWeaponProblem(stub, ['Глушитель'])).toMatch(/только «Компактная версия»/);
  });

  it('the mass is the total «1 + масса оружия», added once; no weapon — a remainder', () => {
    const plain = buildWeapon(arsenal, lasgun, [F45]);
    expect(plain.weapon.mass.kg).toBe(3);
    expect(plain.open.map((o) => o.what)).toEqual([
      'масса «1+масса оружия»: оружие под стволом не выбрано',
    ]);
    expect(buildWeapon(arsenal, lasgun, [F45], null, 'Обычное', null, stub).weapon.mass.kg).toBe(
      5.5,
    );
    const compact = buildWeapon(arsenal, pump, ['Компактная версия']).weapon;
    expect(compact.mass.kg).toBe(2.5);
    const r = buildWeapon(arsenal, lasgun, [F45], null, 'Обычное', null, compact);
    expect(r.weapon.mass.kg).toBe(6.5);
    expect(r.open).toEqual([]);
    // «Автопистолет» weighs 1.5 kg (author, 2026-12-06; the Excel date is corrected on import):
    // 3 + 1 + 1.5, once, nothing left open.
    const auto = weaponById('Стаб и РПУ:Автопистолет')!;
    expect(auto.mass).toEqual({ kg: 1.5, text: '1.5' });
    const a = buildWeapon(arsenal, lasgun, [F45], null, 'Обычное', null, auto);
    expect(a.weapon.mass.kg).toBe(5.5);
    expect(a.open).toEqual([]);
    // A weapon without a mass in the Arsenal: reported, not guessed.
    const unknown = { ...auto, name: 'Без массы', mass: { kg: null, text: '' } };
    const u = buildWeapon(arsenal, lasgun, [F45], null, 'Обычное', null, unknown);
    expect(u.weapon.mass.kg).toBe(3);
    expect(u.open[0]!.what).toMatch(/нет массы/);
  });
});

describe('F45 in a fight: a second profile, its own ammunition, fired separately', () => {
  const pistol = { mods: [F45], underWeapon: { ref: stub.id } };

  it('the second weapon has the pistol profile, in hand with the lasgun', () => {
    const b = scene(pistol);
    const ub = weaponOf(b, 's:0:ub')!;
    expect(ub.mountedOn).toBe('s:0');
    expect(ub.name).toBe('Комби — подствольное: Стаб-пистолет');
    expect(ub.arsenal!.magazine).toBe(9);
    expect(ub.arsenal!.damageText).toBe(stub.damageText);
    expect(ub.arsenal!.range.meters).toBe(stub.range.meters);
    expect(weaponOf(b, 's:0')!.arsenal!.mass.kg).toBe(5.5);
    expect(weaponInHand(b, 's:0:ub')).toBe(true);
    // One weapon in the hands: no second-weapon pairing (no double shot).
    expect(otherWeaponInHand(b, 's', 's:0')).toBeNull();
    expect(otherWeaponInHand(b, 's', 's:0:ub')).toBeNull();
  });

  it('a compact shotgun: its compact profile', () => {
    const b = scene({ mods: [F45], underWeapon: { ref: pump.id, mods: ['Компактная версия'] } });
    const ub = weaponOf(b, 's:0:ub')!;
    expect(ub.arsenal!.magazine).toBe(6);
    expect(ub.capacity).toBe(6);
    expect(weaponOf(b, 's:0')!.arsenal!.mass.kg).toBe(6.5);
  });

  it('a full-size ОС under the barrel gives no second weapon', () => {
    const b = scene({ mods: [F45], underWeapon: { ref: pump.id } });
    expect(weaponOf(b, 's:0:ub')).toBeNull();
    expect(weaponOf(b, 's:0')!.arsenal!.mass.kg).toBe(3);
  });

  it('each shot spends its own magazine; reloads are separate', () => {
    const b = scene(pistol);
    attack(b, shot('u1', 's:0:ub'), miss);
    expect(weaponState(b, 's:0:ub').rounds).toBe(8);
    expect(weaponState(b, 's:0').rounds).toBe(60);
    round(b);
    attack(b, shot('l1', 's:0'), miss);
    expect(weaponState(b, 's:0').rounds).toBe(59);
    expect(weaponState(b, 's:0:ub').rounds).toBe(8);
    round(b);
    turnAction(b, { id: 'r1', actor: 's', type: 'reload', weapon: 's:0:ub' });
    expect(weaponState(b, 's:0:ub').rounds).toBe(9);
    expect(weaponState(b, 's:0').rounds).toBe(59);
  });

  it('the replay repeats both weapons and the journal', () => {
    const b = scene(pistol);
    attack(b, shot('u1', 's:0:ub'), miss);
    const again = importReplay(structuredClone(exportReplay(b)));
    expect(again.log).toEqual(b.log);
    expect(weaponState(again, 's:0:ub').rounds).toBe(8);
  });
});

describe('F45: saving and handing over', () => {
  const doc = (weapon: Partial<W>) => ({
    ...emptyCharacter('s', 'Стрелок'),
    weapons: [{ name: 'Комби', ref: lasgun.id, ...weapon }],
  });
  it('the character file keeps the weapon under the barrel', () => {
    const c = doc({ mods: [F45], underWeapon: { ref: pump.id, mods: ['Компактная версия'] } });
    expect(parseCharacterFile(serializeCharacter(c)).weapons[0]!.underWeapon).toEqual({
      ref: pump.id,
      mods: ['Компактная версия'],
    });
    const bad = JSON.parse(serializeCharacter(c));
    bad.character.weapons[0].underWeapon = { ref: 5 };
    expect(() => parseCharacterFile(JSON.stringify(bad))).toThrow();
  });

  it('the generator build goes over; a refused one is reported, not kept', () => {
    const c = characterFromGenerator(
      {
        ...(generator as unknown as GeneratorCharacter),
        weapons: [
          { name: 'А', ref: lasgun.id, mods: [F45], underWeapon: { ref: stub.id } },
          {
            name: 'Б',
            ref: lasgun.id,
            mods: [F45],
            underWeapon: { ref: pump.id, mods: ['Компактная версия'] },
          },
          { name: 'В', ref: lasgun.id, mods: [F45], underWeapon: { ref: pump.id } },
          { name: 'Г', ref: lasgun.id, mods: [], underWeapon: { ref: stub.id } },
        ],
      },
      'g',
    );
    const by = (n: string) => c.weapons.find((w) => w.name === n)!;
    expect(by('А').underWeapon).toEqual({ ref: stub.id });
    expect(by('Б').underWeapon).toEqual({ ref: pump.id, mods: ['Компактная версия'] });
    expect(by('В')).not.toHaveProperty('underWeapon');
    expect(by('Г')).not.toHaveProperty('underWeapon');
    expect(c.notes).toMatch(/В \(оружие под стволом не перенесено: .*Компактная версия/);
    expect(c.notes).toMatch(/Г \(оружие под стволом не перенесено: без «Подствольное оружие»/);
  });

  it('«Автопистолет» under the barrel: imported, mass 3 + 1 + 1.5 once in the fight', () => {
    const c = characterFromGenerator(
      {
        ...(generator as unknown as GeneratorCharacter),
        weapons: [
          {
            name: 'Лазган с автопистолетом',
            ref: lasgun.id,
            mods: [F45],
            underWeapon: { ref: 'Стаб и РПУ:Автопистолет' },
          },
        ],
      },
      'g',
    );
    const w = c.weapons.find((x) => x.name === 'Лазган с автопистолетом')!;
    expect(w.underWeapon).toEqual({ ref: 'Стаб и РПУ:Автопистолет' });
    expect(c.notes).not.toMatch(/Лазган с автопистолетом \(/);
    const b = scene({ mods: w.mods!, underWeapon: w.underWeapon! });
    expect(weaponOf(b, 's:0')!.arsenal!.mass.kg).toBe(5.5);
    expect(weaponOf(b, 's:0:ub')!.arsenal!.mass.kg).toBe(1.5);
    expect(weaponOf(b, 's:0:ub')!.capacity).toBe(18);
  });
});

describe('F43 is unchanged', () => {
  it('the launcher stays the second weapon; old builds without underWeapon as before', () => {
    const b = scene({ mods: ['Подствольный гранатомёт'], underbarrel: 'Взрывчатка:Дым' });
    const ub = weaponOf(b, 's:0:ub')!;
    expect(ub.name).toMatch(/подствольный гранатомёт/);
    expect(ub.arsenal!.range.meters).toBe(50);
    expect(ub.capacity).toBe(1);
    const old = scene({ mods: [F45] }); // a build saved before F45: no weapon under the barrel
    expect(weaponOf(old, 's:0:ub')).toBeNull();
    expect(weaponOf(old, 's:0')!.arsenal!.mass.kg).toBe(3);
  });
});
