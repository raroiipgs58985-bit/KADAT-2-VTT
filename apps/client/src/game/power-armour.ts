/**
 * Power armour and servo suits (листы «Силовая броня» и «Серво-костюмы», ruling 207): what the
 * worn suit gives in a fight, read from its Arsenal record.
 */
import {
  propertyRef,
  type ArsenalArmour,
  type ArsenalWeapon,
} from '../../../../packages/canonical-data/src/arsenal';
import { arsenal, armourById } from './arsenal';
import type { CharacterDocument } from './character';
import { canonicalTalents } from './talents';

export interface PowerSuit {
  readonly armour: ArsenalArmour;
  /** «Серво-костюмы» (servo) or «Силовая броня» (power). */
  readonly kind: 'servo' | 'power';
  /** «СЛ +Х»: added to СЛ while worn. */
  readonly strength: number;
  /** «Макс ЛВК»: ЛВ not above it; null — no limit. */
  readonly maxAgility: number | null;
  /** «Макс ЛВК: ЛВ+10» (Mk X Фобос): no limit and +10 to ЛВ (ruling 207). */
  readonly agilityBonus: number;
  /** «Серво-усилитель (Х/Y)»: СЛ Х and СверхСЛ Y. */
  readonly servo: { readonly sl: number; readonly superSl: number } | null;
  /** «СП (3к10+5)» — like a refractor; «СП (35/1)» — −35, overloaded for 1 round (ruling 207). */
  readonly field: { readonly dice: number; readonly sides: number; readonly plus: number } | null;
  readonly flatField: { readonly value: number; readonly overload: number } | null;
  /** «ТД (Х)», «Аблятив (Х)»: ablative points spent before wounds. */
  readonly ablative: number;
  /** «ТД»: the second ОБ profile by zones (head/torso/arms/legs) — halves damage of low ББ. */
  readonly secondProfile: {
    readonly head: number;
    readonly torso: number;
    readonly arms: number;
    readonly legs: number;
  } | null;
  /** «Горжет (Х)»: a head hit — к10 above Х goes to the torso. */
  readonly gorget: number | null;
  /** «Авто-стабилизация» (built into «ТД»): heavy weapons fire as braced. */
  readonly autoStabilised: boolean;
  /** «Ношение брони (…)» needed to wear it. */
  readonly talent: string;
}

const num = (re: RegExp, raws: readonly string[]) => {
  for (const r of raws) {
    const m = re.exec(r);
    if (m) return m;
  }
  return null;
};

/** The suit worn (the first item of these sheets). */
export function powerSuit(c: Pick<CharacterDocument, 'armourItems'>): PowerSuit | null {
  for (const item of c.armourItems) {
    const a = item.ref ? armourById(item.ref) : undefined;
    const sheet = a?.sheet.trim();
    if (!a || (sheet !== 'Силовая броня' && sheet !== 'Серво-костюмы')) continue;
    const raws = a.properties.map((p) => p.raw.trim());
    const str = num(/^СЛ\s*\+\s*(\d+)/i, raws);
    const servo = num(/^Серво-усилитель\s*\((\d+)\/(\d+)\)/i, raws);
    const diceField = num(/^СП[^(]*\((\d+)к(\d+)\+(\d+)\)/i, raws);
    const flatField = num(/^СП\s*\((\d+)\/(\d+)\)/i, raws);
    const td = num(/^ТД\s*\((\d+)\)/i, raws);
    const abl = num(/^Аблятив\s*\((\d+)\)/i, raws);
    const gorget = num(/^Горжет\s*\((\d+)\)/i, raws);
    const profiles = a.armourText.trim().split(/\s+/);
    const second = td && profiles[1] ? profiles[1].split('/').map(Number) : null;
    const max = Number(a.maxAgility);
    const plus = /^ЛВ\s*\+\s*(\d+)$/i.exec((a.maxAgility ?? '').trim());
    return {
      armour: a,
      kind: sheet === 'Серво-костюмы' ? 'servo' : 'power',
      strength: str ? Number(str[1]) : 0,
      maxAgility: Number.isFinite(max) && (a.maxAgility ?? '').trim() !== '' ? max : null,
      agilityBonus: plus ? Number(plus[1]) : 0,
      servo: servo ? { sl: Number(servo[1]), superSl: Number(servo[2]) } : null,
      field: diceField
        ? { dice: Number(diceField[1]), sides: Number(diceField[2]), plus: Number(diceField[3]) }
        : null,
      flatField: flatField ? { value: Number(flatField[1]), overload: Number(flatField[2]) } : null,
      ablative: (td ? Number(td[1]) : 0) + (abl ? Number(abl[1]) : 0),
      secondProfile:
        second && second.length === 4 && second.every(Number.isFinite)
          ? { head: second[0]!, torso: second[1]!, arms: second[2]!, legs: second[3]! }
          : null,
      gorget: gorget ? Number(gorget[1]) : null,
      autoStabilised: !!td || raws.some((r) => /^Авто-?стабилизация/i.test(r)),
      talent:
        sheet === 'Серво-костюмы'
          ? 'Ношение брони (Серво-броня/Экзо-броня)'
          : 'Ношение брони (Силовая броня/БСС)',
    };
  }
  return null;
}

/** Ruling 207: without the «Ношение брони (…)» talent the suit cannot be worn in a fight. */
export function suitProblem(c: Pick<CharacterDocument, 'armourItems' | 'talents'>): string | null {
  const suit = powerSuit(c);
  if (!suit || canonicalTalents(c.talents).includes(suit.talent)) return null;
  return `${suit.armour.name}: нужен талант «${suit.talent}» (решение 207)`;
}
/**
 * «Серво-усилитель (Х/Y)» (ruling 207): its manipulator attack — 0–1 м, 2к10+4+бХ+Y У, ББ 4,
 * «Громоздкое», «Оглушающее (0)», «Разрывное»; a worn manipulator takes no hand.
 */
export function servoManipulator(suit: PowerSuit): ArsenalWeapon | null {
  if (!suit.servo) return null;
  const modifier = 4 + Math.floor(suit.servo.sl / 10) + suit.servo.superSl;
  return {
    id: `${suit.armour.id}:servo`,
    name: `Серво-манипулятор (${suit.armour.name})`,
    sheet: 'Серво-усилитель',
    group: null,
    weaponClass: 'ББ',
    classNote: null,
    range: { meters: 1, text: '0-1', formula: false },
    rof: null,
    damage: { count: 2, sides: 10, modifier, type: 'У' },
    damageText: `2к10+${modifier} У`,
    penetration: 4,
    magazine: null,
    reload: null,
    properties: ['Громоздкое', 'Оглушающее (0)', 'Разрывное', 'Свободная ладонь'].map((raw) =>
      propertyRef(arsenal, raw),
    ),
    ammoDependent: false,
    mass: { kg: null, text: '' },
    rarity: null,
    modeModifiers: null,
    source: suit.armour.source,
  };
}

type Key = keyof CharacterDocument['characteristics'];
/**
 * A characteristic in the suit (ruling 207): «СЛ +Х» added; «Серво-усилитель (Х/Y)» — СЛ Х and
 * СверхСЛ Y when higher (a «ТД» adds half of Х instead); ЛВ not above «Макс ЛВК».
 */
export function suitStat(
  c: Pick<CharacterDocument, 'armourItems' | 'characteristics'>,
  key: Key,
): { value: number; super: number } {
  const base = c.characteristics[key];
  const suit = powerSuit(c);
  if (!suit) return base;
  if (key === 'СЛ') {
    let value = base.value + suit.strength;
    let superSl = base.super;
    if (suit.servo) {
      if (suit.ablative && suit.secondProfile) value += Math.floor(suit.servo.sl / 2);
      else {
        value = Math.max(value, suit.servo.sl);
        superSl = Math.max(superSl, suit.servo.superSl);
      }
    }
    return { value, super: superSl };
  }
  if (key === 'ЛВ' && suit.maxAgility !== null)
    return { value: Math.min(base.value, suit.maxAgility), super: base.super };
  if (key === 'ЛВ' && suit.agilityBonus)
    return { value: base.value + suit.agilityBonus, super: base.super };
  return base;
}
