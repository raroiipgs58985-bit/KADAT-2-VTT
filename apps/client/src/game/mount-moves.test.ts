import { describe, expect, it } from 'vitest';
import fixture from './fixtures/generator-human-a37.json';
import { characterProblems, type CharacterDocument } from './character';
import { parseCharacterFile, serializeCharacter } from './character-file';
import { characterFromGenerator, type GeneratorCharacter } from './generator-import';
import { createBattle, weaponOf } from './model';
import { mountMoveTargets, moveMountedModule } from './mount-moves';

// Перестановка уже размещённого модуля вне боя: только на свободную подходящую точку по тем
// же данным, что в Мастерской; список модулей и эффекты не меняются; файл хранит перестановку.
const a37 = fixture as unknown as GeneratorCharacter;
const doc = characterFromGenerator(
  {
    ...a37,
    weapons: [
      {
        name: 'Лазган на креплениях',
        ref: 'Лаз:Лазган',
        mods: ['Микро', 'Универсальное крепление', 'Инфра-прицел', 'ЛЦУ'],
        mounts: { top: 'Инфра-прицел', left: 'ЛЦУ' },
      },
      {
        name: 'Лазган со штыком',
        ref: 'Лаз:Лазган',
        mods: ['Универсальное крепление', 'Штык-нож', 'ЛЦУ'],
        mounts: { bottom: 'Штык-нож', right: 'ЛЦУ' },
      },
      { name: 'Старый лазган', ref: 'Лаз:Лазган', mods: ['Микро', 'Ночной прицел'] },
    ],
  },
  'gen-moves',
);
const [infraLcu, bayonetLcu, old] = doc.weapons as [
  CharacterDocument['weapons'][number],
  CharacterDocument['weapons'][number],
  CharacterDocument['weapons'][number],
];

describe('Targets by the workshop data', () => {
  it('ЛЦУ (top/bottom/left/right): only the empty points; Инфра-прицел (top only): none', () => {
    expect(mountMoveTargets(infraLcu, 'left')).toEqual(['bottom', 'right']);
    expect(mountMoveTargets(infraLcu, 'top')).toEqual([]);
  });
  it('occupied points are not offered; Штык-нож (bottom only) has nowhere to go', () => {
    expect(mountMoveTargets(bayonetLcu, 'right')).toEqual(['top', 'left']);
    expect(mountMoveTargets(bayonetLcu, 'bottom')).toEqual([]);
  });
  it('a weapon without a layout and an empty point offer nothing', () => {
    for (const p of ['top', 'bottom', 'left', 'right'] as const) {
      expect(mountMoveTargets(old, p)).toEqual([]);
      expect(mountMoveTargets(infraLcu, 'right')).toEqual([]);
    }
  });
});

describe('Move', () => {
  const moved = moveMountedModule(infraLcu, 'left', 'right');
  it('exact layout after the move; modules unchanged; no swap', () => {
    expect(moved.mounts).toEqual({ top: 'Инфра-прицел', right: 'ЛЦУ' });
    expect(Object.keys(moved.mounts!)).toEqual(['top', 'right']);
    expect(moved.mods).toEqual(infraLcu.mods);
    expect(infraLcu.mounts).toEqual({ top: 'Инфра-прицел', left: 'ЛЦУ' }); // input untouched
  });
  it('occupied, incompatible or empty source is refused', () => {
    expect(() => moveMountedModule(bayonetLcu, 'right', 'bottom')).toThrow(
      /занята или не подходит/,
    );
    expect(() => moveMountedModule(infraLcu, 'top', 'bottom')).toThrow();
    expect(() => moveMountedModule(infraLcu, 'right', 'bottom')).toThrow();
    expect(() => moveMountedModule(old, 'top', 'bottom')).toThrow();
  });
  it('the file keeps the move: save → open → the same layout and bytes', () => {
    const after: CharacterDocument = {
      ...doc,
      weapons: doc.weapons.map((w, i) => (i === 0 ? moved : w)),
    };
    expect(characterProblems(after)).toEqual([]);
    const text = serializeCharacter(after);
    const opened = parseCharacterFile(text);
    expect(opened.weapons[0]!.mounts).toEqual({ top: 'Инфра-прицел', right: 'ЛЦУ' });
    expect(opened.weapons[2]).not.toHaveProperty('mounts');
    expect(serializeCharacter(opened)).toBe(text);
  });
  it('the combat profile is the same before and after the move', () => {
    const profile = (w: CharacterDocument['weapons'][number]) =>
      weaponOf(
        createBattle([
          {
            character: { ...doc, id: 's', weapons: [w] },
            side: 'a',
            at: { x: 5.5, y: 10.5 },
            id: 's',
          },
        ]),
        's:0',
      );
    expect(profile(moved)).toEqual(profile(infraLcu));
  });
});
