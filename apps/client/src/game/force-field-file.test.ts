import { describe, expect, it } from 'vitest';
import { emptyCharacter, type CharacterDocument } from './character';
import { parseCharacterFile, serializeCharacter } from './character-file';

// Файл персонажа хранит силовое поле и его паттерн (решения 204–205); без них — как раньше.
const base = emptyCharacter('ff', 'Носитель поля');
const withField: CharacterDocument = {
  ...base,
  forceField: 'Силовые поля:Рефрактерное поле',
  forceFieldPattern: 'Корвус',
};

describe('Force field in the character file', () => {
  it('field and pattern survive save → open; the second save gives the same bytes', () => {
    const text = serializeCharacter(withField);
    const opened = parseCharacterFile(text);
    expect(opened.forceField).toBe('Силовые поля:Рефрактерное поле');
    expect(opened.forceFieldPattern).toBe('Корвус');
    expect(opened).toEqual(withField);
    expect(serializeCharacter(opened)).toBe(text);
  });
  it('a field without a pattern keeps only the field', () => {
    const conv = { ...base, forceField: 'Силовые поля:Конверсионное поле' };
    const opened = parseCharacterFile(serializeCharacter(conv));
    expect(opened.forceField).toBe('Силовые поля:Конверсионное поле');
    expect(opened).not.toHaveProperty('forceFieldPattern');
  });
  it('no field: neither key is written, the bytes are those of before', () => {
    const text = serializeCharacter(base);
    expect(text).not.toContain('forceField');
    const opened = parseCharacterFile(text);
    expect(opened).not.toHaveProperty('forceField');
    expect(opened).not.toHaveProperty('forceFieldPattern');
    expect(serializeCharacter(opened)).toBe(text);
  });
  it('an older file (no such keys) opens; a wrong pattern is still refused', () => {
    const old = JSON.parse(serializeCharacter(base));
    expect(Object.keys(old.character)).not.toContain('forceField');
    expect(() => parseCharacterFile(JSON.stringify(old))).not.toThrow();
    const bad = JSON.parse(serializeCharacter(withField));
    bad.character.forceFieldPattern = 'Неизвестный';
    expect(() => parseCharacterFile(JSON.stringify(bad))).toThrow(/повреждён/);
    const extra = JSON.parse(serializeCharacter(base));
    extra.character.somethingElse = 1;
    expect(() => parseCharacterFile(JSON.stringify(extra))).toThrow(/Лишние поля/);
  });
});
