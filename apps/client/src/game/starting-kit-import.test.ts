import { describe, expect, it } from 'vitest';
import fixture from './fixtures/generator-human-a37.json';
import { characterProblems, emptyCharacter, type CharacterDocument } from './character';
import { parseCharacterFile, serializeCharacter } from './character-file';
import { matchArmourByName, matchWeaponByName } from './arsenal';
import {
  characterFromGenerator,
  isGeneratorCharacter,
  type GeneratorCharacter,
} from './generator-import';

// The fixture is the real outbox of the generator (apps/generator/tests/starting-kit.test.cjs
// checks that it still produces exactly this kit): Человек A37, five picks and «Вокс-бусина».
const a37 = fixture as unknown as GeneratorCharacter;

describe('Starting kit: generator export → VTT import', () => {
  const c = characterFromGenerator(a37, 'gen-a37');
  it('«Вокс-бусина» of A37 is kept beyond the five picks', () => {
    expect(isGeneratorCharacter(a37)).toBe(true);
    const vox = c.inventory!.filter((i) => i.name === 'Вокс-бусина');
    expect(vox).toEqual([
      {
        name: 'Вокс-бусина',
        ref: 'инструменты-и-снаряжение:вокс-бусина',
        sheet: 'Инструменты и снаряжение',
        quantity: 1,
        massText: '-',
        origin: 'Именная выдача',
      },
    ]);
  });
  it('picks keep their quality: low stays low, good and best stay apart, equal ones merge', () => {
    const picks = c.inventory!.filter((i) => i.origin === 'Стартовый выбор');
    expect(picks.map((i) => [i.name, i.quality, i.quantity])).toEqual([
      ['Генератор помех', 'Низкое', 1],
      ['Гравишют', 'Хорошее', 1],
      ['Гравишют', 'Лучшее', 1],
      ['Вокс-маячок', 'Обычное', 2],
    ]);
    // Mass as the generator gave it; no unit — kept as text, never guessed.
    for (const i of picks) expect(i.massKg !== undefined || i.massText !== undefined).toBe(true);
  });
  it('the sheet is valid and the source of the kit is in the notes', () => {
    expect(characterProblems(c)).toEqual([]);
    expect(c.notes).toContain('Стартовые предметы расы (Кадат (Персонаж) A37)');
    expect(c.notes).not.toContain('Замечания стартового набора');
  });
  it('the character file keeps the inventory: save → open gives the same bytes', () => {
    const text = serializeCharacter(c);
    const opened = parseCharacterFile(text);
    expect(opened).toEqual(c);
    expect(serializeCharacter(opened)).toBe(text);
  });
});

describe('Starting kit: weapons, armour, unknown positions', () => {
  const lasgun = matchWeaponByName('Лазган')!;
  const flak = matchArmourByName('Флак-форма')!;
  const entry = (over: Record<string, unknown>) => ({
    id: null,
    kind: null,
    name: '',
    sheet: null,
    quality: null,
    massKg: null,
    massText: '',
    ...over,
  });
  const g = {
    ...a37,
    equipment: [],
    startingKit: {
      race: 'Скват',
      source: 'Кадат (Персонаж) K64',
      text: 'Пустотная броня Родичей обычного качества, …',
      named: [
        entry({ name: 'Пустотная броня Родичей', quality: 'Обычное', text: '…' }),
        entry({ name: 'Флак-форма' }),
      ],
      items: [
        entry({ id: lasgun.id, kind: 'weapon', name: lasgun.name, quality: 'Хорошее' }),
        entry({ id: flak.id, kind: 'armour', name: flak.name, quality: 'Низкое' }),
        entry({ id: 'нет-такого', kind: 'gear', name: 'Странная вещь', quality: 'Чудесное' }),
        null,
      ],
      problems: ['Выбрано 4 из 5 («5 предметов редкости до 1 включительно»)'],
    },
  } as unknown as GeneratorCharacter;
  const c = characterFromGenerator(g, 'gen-kit');
  it('a picked Arsenal weapon goes to the weapons with its quality (workshop path)', () => {
    expect(c.weapons).toEqual([{ name: lasgun.name, ref: lasgun.id, quality: 'Хорошее' }]);
  });
  it('picked and named Arsenal armour go to the armour, quality as a mark', () => {
    expect(c.armourItems).toEqual([
      { name: flak.name, ref: flak.id },
      { name: flak.name, ref: flak.id, quality: 'Низкое' },
    ]);
  });
  it('a named item without an Arsenal position is kept by its name, without properties', () => {
    expect(c.inventory).toContainEqual({
      name: 'Пустотная броня Родичей',
      ref: null,
      quantity: 1,
      quality: 'Обычное',
      origin: 'Именная выдача',
    });
  });
  it('an unknown quality is not invented; an unreadable position is written to the notes', () => {
    expect(c.inventory).toContainEqual({
      name: 'Странная вещь',
      ref: 'нет-такого',
      quantity: 1,
      origin: 'Стартовый выбор',
    });
    expect(c.notes).toContain('позиция стартового набора без названия');
    expect(c.notes).toContain('Замечания стартового набора: Выбрано 4 из 5');
    expect(characterProblems(c)).toEqual([]);
  });
});

describe('Starting kit: older characters and saves still open', () => {
  it('a generator entry without a kit imports as before, without an inventory', () => {
    const oldSample: Record<string, unknown> = {
      ...a37,
      equipment: ['Лазган', 'Флак-форма', 'Фляга'],
    };
    delete oldSample.startingKit;
    expect(isGeneratorCharacter(oldSample)).toBe(true);
    const c = characterFromGenerator(oldSample as unknown as GeneratorCharacter, 'gen-old');
    expect('inventory' in c).toBe(false);
    expect(c.weapons.map((w) => w.name)).toEqual(['Лазган']);
    expect(c.armourItems.map((a) => a.name)).toEqual(['Флак-форма']);
    expect(c.notes).toContain('Фляга');
    expect(characterProblems(c)).toEqual([]);
  });
  it('a character without an inventory saves the same bytes as before (no new key)', () => {
    const text = serializeCharacter(emptyCharacter('old'));
    expect(text).not.toContain('inventory');
    const opened = parseCharacterFile(text);
    expect('inventory' in opened).toBe(false);
  });
  it('a version 1 file (no armour items, no inventory) still opens', () => {
    const v2 = JSON.parse(serializeCharacter(emptyCharacter('v1'))) as {
      schemaVersion: number;
      character: Record<string, unknown>;
    };
    v2.schemaVersion = 1;
    v2.character.schemaVersion = 1;
    delete v2.character.armourItems;
    delete v2.character.undersuit;
    const opened = parseCharacterFile(JSON.stringify(v2));
    expect(opened.armourItems).toEqual([]);
    expect('inventory' in opened).toBe(false);
  });
  it('a damaged inventory is refused with a reason', () => {
    const bad = {
      ...emptyCharacter('bad'),
      inventory: [{ name: 'Фляга', ref: null, quantity: 0 }],
    } as CharacterDocument;
    expect(characterProblems(bad)).toContain('Инвентарь: до 80 записей');
    const badQuality = {
      ...emptyCharacter('bad'),
      armourItems: [{ name: 'Флак-форма', ref: null, quality: 'Чудесное' }],
    } as unknown as CharacterDocument;
    expect(characterProblems(badQuality)).toContain(
      'Качество брони: Низкое, Обычное, Хорошее или Лучшее',
    );
  });
});
