import { describe, expect, it } from 'vitest';
import { arsenal } from './arsenal';
import { emptyCharacter } from './character';
import { createBattle, weaponOf } from './model';
import { powerSuit, suitProblem, suitStat } from './power-armour';
import { addCombatant } from './engine';

// Ruling 207: power armour and servo suits in the fight.
const wearing = (name: string, talents: string[] = []) => {
  const a = arsenal.armour.find((x) => x.name.trim() === name)!;
  return {
    ...emptyCharacter('p', 'Носитель'),
    characteristics: {
      ...emptyCharacter('x').characteristics,
      СЛ: { value: 40, super: 0 },
      ЛВ: { value: 60, super: 0 },
    },
    talents,
    armourItems: [{ name: a.name, ref: a.id }],
  };
};

describe('power armour (ruling 207)', () => {
  it('«СЛ +Х» adds to СЛ, «Макс ЛВК» caps ЛВ', () => {
    const c = wearing('Средний СД');
    expect(suitStat(c, 'СЛ').value).toBe(60);
    expect(suitStat(c, 'ЛВ').value).toBe(50);
    expect(suitStat(c, 'НС')).toEqual(c.characteristics.НС);
    // Mk X Фобос: «Макс ЛВК: ЛВ+10» — no limit and +10.
    expect(suitStat(wearing('Mk X Фобос'), 'ЛВ').value).toBe(70);
  });
  it('a servo suit: СЛ and СверхСЛ of the «Серво-усилитель», its manipulator as a weapon', () => {
    const c = wearing('Серво-броня', ['Ношение брони (Серво-броня/Экзо-броня)']);
    expect(suitStat(c, 'СЛ')).toEqual({ value: 60, super: 5 });
    const b = createBattle([{ character: c, side: 'a', at: { x: 5.5, y: 5.5 }, id: 'p' }]);
    const arm = weaponOf(b, 'p:servo')!;
    expect(arm.arsenal!.damageText).toBe('2к10+15 У');
    expect(arm.arsenal!.penetration).toBe(4);
  });
  it('the second ОБ profile, ablative points and the gorget are read', () => {
    const td = powerSuit(wearing('Индоминус'))!;
    expect(td.secondProfile).toEqual({ head: 5, torso: 6, arms: 5, legs: 5 });
    expect(td.ablative).toBe(30);
    expect(td.autoStabilised).toBe(true);
    expect(powerSuit(wearing('Тяжелый СД'))!.gorget).toBe(8);
    expect(powerSuit(wearing('Mk VII Аквила'))!.field).toEqual({ dice: 3, sides: 10, plus: 5 });
  });
  it('without «Ношение брони» the suit cannot go into the fight', () => {
    expect(suitProblem(wearing('Средний СД'))).toMatch(/Ношение брони \(Силовая броня\/БСС\)/);
    expect(suitProblem(wearing('Средний СД', ['Ношение брони (Силовая броня/БСС)']))).toBeNull();
    const b = createBattle([
      { character: emptyCharacter('o', 'Другой'), side: 'b', at: { x: 9.5, y: 9.5 }, id: 'o' },
    ]);
    expect(() => addCombatant(b, wearing('Средний СД'), 'a')).toThrow(/Ношение брони/);
  });
});
