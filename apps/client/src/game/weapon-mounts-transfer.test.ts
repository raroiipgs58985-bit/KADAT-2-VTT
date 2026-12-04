import { describe, expect, it } from 'vitest';
import fixture from './fixtures/generator-human-a37.json';
import { characterProblems, type CharacterDocument } from './character';
import { parseCharacterFile, serializeCharacter } from './character-file';
import { characterFromGenerator, type GeneratorCharacter } from './generator-import';
import { createBattle, weaponOf } from './model';

// Мастерская → Оружейная → лист VTT → файл персонажа: раскладка модулей по точкам
// «Универсального крепления» переносится точно; старые сборки без раскладки — как раньше.
const a37 = fixture as unknown as GeneratorCharacter;
// Exactly what `KadatWorkshopArmory()` hands over (apps/generator/tests/workshop-mounts).
const armory = [
  {
    name: 'Лазган на креплениях',
    ref: 'Лаз:Лазган',
    mods: ['Микро', 'Универсальное крепление', 'Инфра-прицел', 'ЛЦУ'],
    mounts: { top: 'Инфра-прицел', left: 'ЛЦУ' },
  },
  { name: 'Старый лазган', ref: 'Лаз:Лазган', mods: ['Микро', 'Ночной прицел'] },
  {
    name: 'Битая раскладка',
    ref: 'Лаз:Лазган',
    mods: ['Универсальное крепление', 'ЛЦУ'],
    mounts: { top: 'Омни-прицел' },
  },
];
const generated = characterFromGenerator({ ...a37, weapons: armory }, 'gen-mounts');
const weapon = (c: CharacterDocument, name: string) => c.weapons.find((w) => w.name === name)!;

describe('Workshop layout → VTT sheet', () => {
  it('two points filled, the other two absent (empty), modules once and unchanged', () => {
    const w = weapon(generated, 'Лазган на креплениях');
    expect(w.mounts).toEqual({ top: 'Инфра-прицел', left: 'ЛЦУ' });
    expect(Object.keys(w.mounts!)).toEqual(['top', 'left']);
    expect(w.mounts).not.toHaveProperty('bottom');
    expect(w.mounts).not.toHaveProperty('right');
    expect(w.mods).toEqual(['Микро', 'Универсальное крепление', 'Инфра-прицел', 'ЛЦУ']);
    expect(new Set(w.mods).size).toBe(w.mods!.length);
    expect(characterProblems(generated)).toEqual([]);
  });
  it('a build without a layout gets none; a layout that does not fit is dropped, noted', () => {
    expect(weapon(generated, 'Старый лазган')).not.toHaveProperty('mounts');
    expect(weapon(generated, 'Старый лазган').mods).toEqual(['Микро', 'Ночной прицел']);
    const broken = weapon(generated, 'Битая раскладка');
    expect(broken).not.toHaveProperty('mounts');
    expect(broken.mods).toEqual(['Универсальное крепление', 'ЛЦУ']);
    expect(generated.notes).toContain('Битая раскладка (раскладка креплений не совпадает');
  });
});

describe('Character file: save → open', () => {
  it('keeps the exact positions, the same bytes on the second save', () => {
    const text = serializeCharacter(generated);
    const opened = parseCharacterFile(text);
    expect(weapon(opened, 'Лазган на креплениях').mounts).toEqual({
      top: 'Инфра-прицел',
      left: 'ЛЦУ',
    });
    expect(opened).toEqual(generated);
    expect(serializeCharacter(opened)).toBe(text);
  });
  it('an older file without layouts opens as before, nothing is invented', () => {
    const old = characterFromGenerator({ ...a37, weapons: [armory[1]!] }, 'gen-old');
    const text = serializeCharacter(old);
    expect(text).not.toContain('mounts');
    const opened = parseCharacterFile(text);
    expect(opened.weapons.every((w) => !('mounts' in w))).toBe(true);
    expect(serializeCharacter(opened)).toBe(text);
  });
  it('a hand-edited file with a wrong layout is refused, not repaired', () => {
    const bad = (mounts: unknown) => {
      const doc = JSON.parse(serializeCharacter(generated));
      doc.character.weapons.find(
        (w: { name: string }) => w.name === 'Лазган на креплениях',
      ).mounts = mounts;
      return () => parseCharacterFile(JSON.stringify(doc));
    };
    expect(bad({ side: 'ЛЦУ' })).toThrow(/Оружие/);
    expect(bad({ top: 'Омни-прицел' })).toThrow(/Оружие/);
    expect(bad({ top: 'ЛЦУ', left: 'ЛЦУ' })).toThrow(/Оружие/);
    expect(bad({})).toThrow(/Оружие/);
    expect(bad({ top: 'Инфра-прицел', left: 'ЛЦУ' })).not.toThrow();
  });
});

describe('Combat: the layout adds no effect of its own', () => {
  it('the same weapon profile with and without the positions (effects come from mods once)', () => {
    const w = weapon(generated, 'Лазган на креплениях');
    const withoutLayout = { ...w };
    delete withoutLayout.mounts;
    const profile = (x: CharacterDocument['weapons'][number]) => {
      const b = createBattle([
        {
          character: { ...generated, id: 's', weapons: [x] },
          side: 'a',
          at: { x: 5.5, y: 10.5 },
          id: 's',
        },
      ]);
      return weaponOf(b, 's:0');
    };
    expect(profile(w)).toEqual(profile(withoutLayout));
  });
});
