/**
 * Weapon workshop: attachments of «Дополнения к оружию» and weapon patterns put on a base
 * weapon of the Arsenal (ruling 194). Every item is read from its text by hand into operations
 * on the weapon profile and combat effects; what is not read yet is kept as a note and listed,
 * never guessed. Installation (the ТехЮз test, rarity) stays with the GM.
 */
import {
  propertyRef,
  type ArsenalAmmunition,
  type ArsenalAttachment,
  type ArsenalDataset,
  type ArsenalPattern,
  type ArsenalWeapon,
  type PropertyRef,
  type WeaponClass,
} from './arsenal.js';

/** A combat effect the VTT applies in a fight (situational bonuses, ignored penalties …). */
export type CombatEffect =
  /** Bonus to НС: always, with both hands on the weapon, or at short/optimal range. */
  | { readonly kind: 'bs'; readonly value: number; readonly when: 'always' | 'two-hands' | 'close' }
  /** Bonus to ББ attacks and parries (melee). */
  | { readonly kind: 'ws'; readonly value: number }
  | { readonly kind: 'parry'; readonly value: number }
  /** Penalties ignored: target speed; range (at long/extreme only with a full aim). */
  | { readonly kind: 'ignore-speed' }
  | { readonly kind: 'ignore-range'; readonly fullAimOnly: boolean }
  /** The first jam of the fight does not happen. */
  | { readonly kind: 'first-jam-ignored' }
  /** Counts as standing on a support (heavy weapons). */
  | { readonly kind: 'braced' }
  /** Shooting at a target in melee with others: no −20 («Прицел следопыт», ruling 197). */
  | { readonly kind: 'ignore-engaged' }
  /** The −20 for a target in melee with others is −10 (Аккатран, ruling 200). */
  | { readonly kind: 'engaged-half' }
  /** «Бласт-модуль»: after its shot the weapon is worn while the module stays in. */
  | { readonly kind: 'blast-wear' }
  /** «Донна Анна»: on this roll or more the shell blows up in the weapon around the shooter. */
  | { readonly kind: 'weapon-explosion'; readonly from: number; readonly radius: number }
  /** «А-болт»: everyone within `kill` m destroyed, within `reach` m — `damage`. */
  | {
      readonly kind: 'annihilation';
      readonly kill: number;
      readonly reach: number;
      readonly damage: {
        readonly count: number;
        readonly sides: number;
        readonly modifier: number;
      };
    }
  /** Плазма Астартес: the maximal mode holds up to `limit` shots in a row, then overheats. */
  | { readonly kind: 'rmp-streak'; readonly limit: number }
  /** «Безотказный»: no jams (Востроя, ruling 200). */
  | { readonly kind: 'no-jam' }
  /** An overheat is only a miss — no harm, no cooling (Калибракс, ruling 200). */
  | { readonly kind: 'overheat-miss' }
  /** «Зубья-флешеты»: in an attack or a parry, 2к10 Р ББ 2 «Бритвенно острое», no avoidance. */
  | { readonly kind: 'flechettes'; readonly uses: number }
  /** «Био-Резонатор»: −10 to ВН and ЛВ tests of organics within 5 m; «Деструктор (1)» on them. */
  | { readonly kind: 'bio-resonator' }
  /** «Резонатор»: after an aim, hits ignore the target's ОБ (not implants), «Деструктор (2)». */
  | { readonly kind: 'resonator' }
  /**
   * «Незримое» (Гамма-сердечник, ruling 213): by the result of the shooter's Скрытность for
   * this target — not detected: the target may dodge with the usual −30 for an unseen attacker
   * (once); detected: no such penalty.
   */
  | { readonly kind: 'unseen' }
  /** «Аварийные клапаны»: an overheat is vented (charges a fight): ½ damage in a 30°/5 m cone. */
  | { readonly kind: 'vents'; readonly charges: number }
  /** A stock folded and unfolded for the Free Action; folded — this to НС. */
  | { readonly kind: 'folding-stock'; readonly folded: number }
  /** ОБ added to the arm holding the weapon against called attacks («Гарда», ruling 197). */
  | { readonly kind: 'hand-guard'; readonly ob: number }
  /** Cover for the one holding it (the gun shield of a mount): ОБ and covered zones. */
  | { readonly kind: 'cover'; readonly ob: number; readonly height: 'low' | 'medium' | 'high' };

export type ModOp =
  | { readonly op: 'damage'; readonly add?: number; readonly set?: number }
  | { readonly op: 'damage-dice'; readonly add: number }
  | { readonly op: 'pen'; readonly add?: number; readonly mul?: number; readonly set?: number }
  | { readonly op: 'range'; readonly mul?: number; readonly add?: number }
  | { readonly op: 'magazine'; readonly mul?: number; readonly add?: number; readonly set?: number }
  | { readonly op: 'mass'; readonly mul?: number; readonly add?: number }
  | {
      readonly op: 'rof';
      readonly single: number | null;
      readonly short: number | null;
      readonly long: number | null;
    }
  | { readonly op: 'reload'; readonly add: number }
  | { readonly op: 'damage-type'; readonly to: string }
  | {
      readonly op: 'damage-profile';
      readonly count: number;
      readonly sides: number;
      readonly modifier: number;
      readonly type: string;
    }
  | {
      readonly op: 'rof-add';
      readonly short?: number;
      readonly long?: number;
      readonly min?: number;
    }
  /** A numeric property value scaled: «Взрыв (/2)», «Взрыв (+2)». */
  | {
      readonly op: 'trait-scale';
      readonly name: string;
      readonly mul?: number;
      readonly add?: number;
    }
  /** Dice added to a property's value: «Огненное (2к10/3)» +1 → «Огненное (3к10/3)». */
  | { readonly op: 'trait-dice'; readonly name: string; readonly add: number }
  /** A property's value replaced: «Плав (ББ)» ↔ «Плав (У)». */
  | {
      readonly op: 'trait-param';
      readonly name: string;
      readonly from: string;
      readonly to: string;
    }
  | { readonly op: 'class'; readonly to: WeaponClass }
  | { readonly op: 'add'; readonly raw: string }
  | { readonly op: 'remove'; readonly name: string; readonly ifParam?: string }
  | { readonly op: 'sling' }
  | { readonly op: 'combat'; readonly effect: CombatEffect }
  /** Not part of the profile or not read yet: shown as written. */
  | { readonly op: 'note'; readonly text: string };

export interface ModRule {
  /** Which weapons it fits (from «Тип оружия» of the sheet). */
  readonly fits: (w: ArsenalWeapon) => boolean;
  /** Operations in order; `unless` — skipped when one of these attachments is on too. */
  readonly ops: readonly (ModOp & {
    readonly unless?: readonly string[];
    /** Applied only when the weapon has (or has not) this property at that moment. */
    readonly ifHas?: string;
    readonly unlessHas?: string;
    readonly ifClass?: readonly WeaponClass[];
  })[];
  /** A pattern changing the weapon's power modes. */
  readonly modes?: (modes: readonly PowerMode[]) => readonly PowerMode[];
  /** Patterns «высокого / только лучшего качества»: the lowest quality allowed. */
  readonly minQuality?: Quality;
  /** Left out of the calculation (awaits an author decision); shown as a note. */
  readonly open?: string;
}

const RANGED: readonly WeaponClass[] = ['П', 'ОС', 'ТО', 'СТ'];
const isRanged = (w: ArsenalWeapon) => RANGED.includes(w.weaponClass);
const cls =
  (...c: WeaponClass[]) =>
  (w: ArsenalWeapon) =>
    c.includes(w.weaponClass);
const has = (w: ArsenalWeapon, property: string) =>
  w.properties.some((p) => p.property === property);
const groupIs = (w: ArsenalWeapon, start: string) =>
  (w.group ?? '').toLowerCase().startsWith(start.toLowerCase());
const melee = (w: ArsenalWeapon) => w.weaponClass === 'ББ';
const n = (text: string): ModOp => ({ op: 'note', text });
const c = (effect: CombatEffect): ModOp => ({ op: 'combat', effect });

/** Attachments by name; two rows with one name are told apart by «Тип оружия». */
export const ATTACHMENT_RULES: Readonly<Record<string, ModRule>> = {
  Цепь: { fits: () => true, ops: [{ op: 'sling' }] },
  'Система голосового управления': {
    fits: () => true,
    ops: [n('Смена режимов, боеприпасов и выстрел по голосу владельца (один голос).')],
  },
  'Символ Святости': { fits: isRanged, ops: [c({ kind: 'first-jam-ignored' })] },
  'Универсальное крепление': {
    fits: isRanged,
    ops: [n('До 4 креплений под стволом, по бокам и сверху; замена модуля — 2 ОД.')],
  },
  'Аварийные клапаны': {
    fits: (w) => isRanged(w) && (has(w, 'Перегрев') || ['Плазма', 'Лаз'].includes(w.sheet)),
    // Срабатывают сами при перегреве; сброс — всем в конусе, с уклонением (решение 197).
    ops: [
      c({ kind: 'vents', charges: 3 }),
      n('После трёх срабатываний баллоны перезаряжают (р1).'),
    ],
  },
  Глушитель: {
    fits: (w) => isRanged(w) && (w.sheet === 'Стаб и РПУ' || w.sheet === 'Болт'),
    ops: [{ op: 'add', raw: 'Тихое' }],
  },
  'Складной приклад': {
    fits: cls('ОС'),
    // Складывается и раскладывается за СД (решение 197).
    ops: [{ op: 'mass', add: -1 }, c({ kind: 'folding-stock', folded: -5 })],
  },
  Приклад: {
    fits: cls('П', 'ОС'),
    ops: [c({ kind: 'bs', value: 5, when: 'two-hands' })],
  },
  'Грав-подвес': {
    fits: isRanged,
    ops: [{ op: 'mass', mul: 0.5 }, n('ТО считается закреплённым на опору.')],
  },
  'Запястное крепление': {
    fits: cls('П'),
    ops: [
      { op: 'mass', mul: 2 / 3 },
      { op: 'remove', name: 'Точное' },
      { op: 'add', raw: 'Неточное', unless: ['ЛЦУ', 'Вид-передатчик', 'Омни-прицел'] },
      { op: 'reload', add: 1 },
    ],
  },
  'Компактная версия': {
    fits: cls('П', 'ОС'),
    ops: [
      { op: 'mass', mul: 0.5 },
      { op: 'damage', add: -1 },
      { op: 'range', mul: 2 / 3 },
      { op: 'magazine', mul: 0.5 },
      n('Бдительность для обнаружения оружия −20.'),
    ],
  },
  Лафет: {
    fits: cls('ТО', 'СТ'),
    // «Щиток ОБ 8» — полуукрытие стрелка: ноги и торс (решение автора 196).
    ops: [c({ kind: 'braced' }), c({ kind: 'cover', ob: 8, height: 'medium' })],
  },
  'Маг-ускорение': {
    // «П/ОС огнестрельное и болт оружие» и «ТО/СТ»; режимы — `powerModes` (решение 197).
    fits: (w) => isRanged(w) && (w.sheet === 'Стаб и РПУ' || w.sheet === 'Болт'),
    ops: [
      { op: 'add', raw: 'Батарея (5)', ifClass: ['П', 'ОС'] },
      { op: 'add', raw: 'Батарея (3)', ifClass: ['ТО', 'СТ'] },
      { op: 'rof-add', short: -1, long: -5, min: 2, ifClass: ['ТО', 'СТ'] },
      n('Режим мощности выбирается при атаке.'),
    ],
  },
  Микро: {
    fits: cls('ОС', 'П'),
    ops: [
      { op: 'class', to: 'П' },
      { op: 'mass', mul: 0.75 },
      { op: 'damage', add: -2 },
      // «Дист (Опт)»: оптимальная дальность уменьшается на 1/4 (решение автора 196).
      { op: 'range', mul: 0.75 },
      n('Боеприпасы: редкость +2.'),
    ],
  },
  'Усиленный заряд': { fits: cls('СТ'), ops: [], open: 'заряды артиллерии' },
  'Доп заряд': { fits: cls('СТ'), ops: [], open: 'заряды артиллерии' },
  'Гамма-сердечник': {
    fits: (w) => isRanged(w) && w.sheet === 'Лаз',
    ops: [
      { op: 'damage', add: 1 },
      { op: 'pen', add: 2 },
      // «получает черту Перегрев, если оно уже имело его, то добавьте черту Ненадежное».
      { op: 'add', raw: 'Ненадёжное', ifHas: 'Перегрев' },
      { op: 'add', raw: 'Перегрев', unlessHas: 'Перегрев' },
      n('Расход энергии во всех режимах ×2.'),
      // «Атаки оружия становятся Незримыми, когда стрелок не виден для жертвы» (решение 213).
      c({ kind: 'unseen' }),
    ],
  },
  'Насадка-фокусировщик': {
    fits: (w) => isRanged(w) && (w.sheet === 'Плазма' || has(w, 'Мельта')),
    ops: [{ op: 'range', mul: 1.5 }],
  },
  'Насадка-распылитель': {
    fits: (w) => isRanged(w) && (w.sheet === 'Плазма' || has(w, 'Мельта')),
    ops: [
      { op: 'rof', single: 1, short: null, long: null },
      { op: 'damage-dice', add: -1 },
      { op: 'remove', name: 'Плавящее' },
      { op: 'remove', name: 'Взрыв' },
      { op: 'remove', name: 'Регулировка мощности плазмы' },
      { op: 'add', raw: 'Спрей' },
      { op: 'add', raw: 'Огненное (2к10/1)' },
      { op: 'range', mul: 0.5 },
    ],
  },
  'Фокус-Модуль': {
    fits: (w) => cls('П', 'ОС')(w) && groupIs(w, 'Волкит'),
    // «1/-/-, Перезарядка, Лэнс, ЛВ (0.5), Заряд (5), теряет черту Огненное, Взрыв»;
    // «ЛВ» — «Локальный взрыв» (решение автора 195).
    ops: [
      { op: 'rof', single: 1, short: null, long: null },
      { op: 'remove', name: 'Огненное' },
      { op: 'remove', name: 'Взрыв' },
      { op: 'add', raw: 'Перезарядка' },
      { op: 'add', raw: 'Лэнс' },
      { op: 'add', raw: 'Локальный взрыв (0.5)' },
      { op: 'add', raw: 'Заряд (5)' },
    ],
    open: 'стрельба модулем — как переключаемый режим',
  },
  ЛЦУ: {
    fits: isRanged,
    ops: [
      c({ kind: 'bs', value: 10, when: 'always' }),
      n('Союзникам НС +5; наводит ракеты «Охотник».'),
    ],
  },
  'Калиматорный прицел': {
    fits: cls('ОС', 'П'),
    ops: [c({ kind: 'bs', value: 5, when: 'close' })],
  },
  'Ночной прицел': {
    fits: cls('ОС', 'ТО', 'СТ'),
    ops: [n('Игнорирует штраф за плохое освещение.')],
  },
  'Инфра-прицел': {
    fits: cls('ОС', 'ТО', 'СТ'),
    ops: [n('Половина штрафа за плохое освещение; видны горячие и холодные объекты.')],
  },
  'Оптический прицел': {
    fits: cls('ОС', 'ТО', 'СТ'),
    ops: [c({ kind: 'ignore-range', fullAimOnly: true })],
  },
  'Омни-прицел': {
    fits: cls('ОС', 'ТО', 'СТ'),
    ops: [
      c({ kind: 'bs', value: 10, when: 'always' }),
      c({ kind: 'ignore-range', fullAimOnly: true }),
      n('Ещё: ночной прицел, баллистический вычислитель (для ТО/СТ), вид-передатчик.'),
    ],
  },
  'Предсказатель движений': {
    fits: cls('ОС', 'ТО', 'СТ'),
    ops: [c({ kind: 'ignore-speed' })],
  },
  'Прицел следопыт': {
    fits: cls('ОС', 'ТО', 'СТ'),
    // Попаданий по союзникам в VTT нет; прицел снимает −20 по цели в ближнем бою (решение 197).
    ops: [c({ kind: 'ignore-engaged' }), n('Нельзя открыть огонь по союзникам.')],
  },
  'Баллистический вычислитель': {
    fits: cls('ТО', 'СТ'),
    ops: [
      c({ kind: 'ignore-range', fullAimOnly: false }),
      c({ kind: 'ignore-speed' }),
      n('Игнорирует штраф за высоту цели.'),
    ],
  },
  'Вид-передатчик': {
    fits: cls('ОС', 'ТО', 'СТ'),
    ops: [
      c({ kind: 'bs', value: 10, when: 'always' }),
      n('Дальномер, запись до 24 ч; из ОС вне укрытия видны только руки.'),
    ],
  },
  // Часть оружия (решения 195, 197): второе оружие в списке, в руках вместе с основным;
  // граната выбирается в мастерской.
  'Подствольный гранатомёт': {
    fits: cls('ОС'),
    ops: [n('50 м, 1/-/-, маг 1, перезарядка 1 ОД, «Навесное»; урон и свойства — от гранаты.')],
  },
  'Подствольный одиночный выстрел': { fits: cls('П'), ops: [], open: 'второй профиль оружия' },
  // F45 (решение автора 2026-12-06): второе оружие под стволом — свой профиль, магазин и
  // свойства из записи Арсенала; огонь только раздельно (Комби-спуск не реализован).
  'Подствольное оружие': {
    fits: cls('ОС'),
    ops: [
      n(
        'Второй профиль — по оружию под стволом; огонь только раздельно (одновременно — лишь с Комби-спуском).',
      ),
    ],
  },
  'Сошки или тренога': {
    fits: cls('ОС', 'ТО', 'СТ'),
    ops: [n('Закреплено на ровной поверхности; сектор огня 90° (сошки) или 180° (тренога).')],
  },
  'Тактическая рукоять': {
    fits: cls('ОС'),
    ops: [c({ kind: 'bs', value: 5, when: 'two-hands' })],
  },
  'Штык-нож': {
    fits: cls('ОС'),
    ops: [n('Можно примкнуть штык (1 ОД) — штык берётся отдельным оружием.')],
  },
  'Моно-заточка': {
    fits: (w) => melee(w) && has(w, 'Примитивное'),
    ops: [
      { op: 'remove', name: 'Примитивное' },
      { op: 'pen', add: 2 },
    ],
  },
  'Генератор шокового поля': {
    fits: (w) => melee(w) && !has(w, 'Примитивное'),
    ops: [
      { op: 'add', raw: 'Шоковое (0)' },
      { op: 'add', raw: 'Батарея (10)' },
    ],
  },
  'Генератор силового поля': {
    fits: (w) => melee(w) && !has(w, 'Примитивное'),
    ops: [
      { op: 'add', raw: 'Силовое поле' },
      { op: 'add', raw: 'Батарея (10)' },
    ],
  },
  // F53 (решение автора 215): встроенный болт-/стаб-пистолет — 1/-/-, маг 1, пер. 2 ОД; масса
  // модуля 1 кг (масса пистолета не прибавляется). Выстрел — отдельный тест НС: за СД вместе с
  // атакой этим оружием или как обычный выстрел из пистолета.
  'Модуль одного выстрела': {
    fits: melee,
    ops: [
      { op: 'mass', add: 1 },
      n(
        'Встроенный пистолет 1/-/-, маг 1, пер. 2 ОД; за СД с атакой в ближнем бою — отдельный тест НС (без поправок дистанции и прицелов).',
      ),
    ],
  },
  Распылитель: { fits: melee, ops: [n('Ёмкость на 3 дозы жидкости, активация за СД.')] },
  'Гарда/Защита рукояти': {
    fits: melee,
    // Кисть — рука, держащая оружие (решение 197).
    ops: [{ op: 'remove', name: 'Не защищённое' }, c({ kind: 'hand-guard', ob: 4 })],
  },
  'Заплечный мотор': {
    fits: (w) => melee(w) && has(w, 'Цепное'),
    ops: [
      { op: 'damage', add: 3 },
      { op: 'pen', add: 3 },
      c({ kind: 'ws', value: -5 }),
      c({ kind: 'parry', value: -5 }),
    ],
  },
  // 2 раза за бой (решение 197).
  'Зубья-флешеты': {
    fits: (w) => melee(w) && has(w, 'Цепное'),
    ops: [c({ kind: 'flechettes', uses: 2 })],
  },
  'Бункер зубьев': {
    fits: (w) => melee(w) && has(w, 'Цепное'),
    ops: [n('За СД заменяет потерянные зубья, 5 раз.')],
  },
  'Сверхпрочные зубья': {
    fits: (w) => melee(w) && has(w, 'Цепное'),
    ops: [
      { op: 'damage', add: 1 },
      { op: 'pen', add: 2 },
      // «БО» — «Бритвенно острое» (решение автора 195).
      { op: 'add', raw: 'Бритвенно острое' },
    ],
  },
  'Генератор Бури': {
    fits: (w) => melee(w) && has(w, 'Силовое поле'),
    ops: [{ op: 'add', raw: 'Буря' }],
  },
  'Теневой генератор': {
    fits: (w) => melee(w) && has(w, 'Силовое поле'),
    ops: [
      { op: 'damage', add: -3 },
      { op: 'pen', add: -3 },
      { op: 'add', raw: 'Тихое' },
    ],
  },
  'Грозовой генератор': {
    fits: (w) => melee(w) && has(w, 'Силовое поле'),
    ops: [
      { op: 'add', raw: 'Ненадёжное' },
      { op: 'add', raw: 'Перегрев' },
      { op: 'add', raw: 'Громкое' },
      { op: 'add', raw: 'Буря' },
      { op: 'add', raw: 'Деструктор (1)' },
      // Значение «Дуги» не указано — как у громового молота (решение автора 196).
      { op: 'add', raw: 'Дуга (8/5)' },
    ],
  },
  Гармонизатор: {
    fits: (w) => melee(w) && groupIs(w, 'Вибро'),
    ops: [{ op: 'pen', mul: 2 }, n('Энергорасход на удар ×5.')],
  },
  // Действует постоянно, пока оружие в руках (решение 197).
  'Био-Резонатор': {
    fits: (w) => melee(w) && groupIs(w, 'Вибро'),
    ops: [c({ kind: 'bio-resonator' }), n('Расход энергии на атаку ×3.')],
  },
  // После прицеливания этим оружием (решение 197).
  Резонатор: {
    fits: (w) => melee(w) && groupIs(w, 'Вибро'),
    ops: [c({ kind: 'resonator' }), n('Расход энергии на атаку ×5.')],
  },
};

/** «Подствольное оружие» (Арсенал, «Дополнения к оружию», строка 45). */
export const UNDERBARREL_WEAPON = 'Подствольное оружие';
/** The only attachment the weapon under the barrel takes (F45: «Компактное»). */
export const UNDER_COMPACT = 'Компактная версия';
/**
 * Why a weapon cannot go under the barrel (F45), or null: «ОС оружие должно иметь модификацию
 * Компактное, Пистолеты можно устанавливать полноразмерные». Other classes and other
 * attachments on the weapon under the barrel are not in the row — refused, not guessed.
 */
export function underWeaponProblem(
  w: Pick<ArsenalWeapon, 'name' | 'weaponClass'>,
  mods: readonly string[] = [],
): string | null {
  const other = mods.filter((m) => m !== UNDER_COMPACT);
  if (other.length) return `Под стволом — только «${UNDER_COMPACT}» (не ${other.join(', ')})`;
  if (w.weaponClass === 'П') return null;
  if (w.weaponClass === 'ОС')
    return mods.includes(UNDER_COMPACT)
      ? null
      : `«${w.name}»: ОС под стволом — только с «${UNDER_COMPACT}»`;
  return `«${w.name}»: под ствол ставится пистолет или компактное ОС`;
}

/** «Модуль одного выстрела» (Арсенал, «Дополнения к оружию», строка 53). */
export const ONE_SHOT_MODULE = 'Модуль одного выстрела';
/**
 * Why a weapon cannot be built into the module (F53), or null: «Встраивается болт или стаб
 * пистолет» — a pistol (П) of the sheets «Болт» or «Стаб и РПУ».
 */
export function oneShotPistolProblem(
  w: Pick<ArsenalWeapon, 'name' | 'weaponClass' | 'sheet'>,
): string | null {
  return w.weaponClass === 'П' && (w.sheet === 'Болт' || w.sheet === 'Стаб и РПУ')
    ? null
    : `«${w.name}»: в модуль встраивается болт- или стаб-пистолет`;
}
/**
 * The built-in pistol (F53): «с выбранным профилем, однако: 1/-/-, Маг 1, Пер 2 ОД» — damage,
 * ББ, range and properties of the chosen record; rate, magazine and reload of the module.
 */
export function oneShotProfile(pistol: ArsenalWeapon): ArsenalWeapon {
  return {
    ...pistol,
    rof: { single: 1, short: null, long: null },
    magazine: 1,
    reload: { od: 2, text: '2 ОД' },
  };
}

/** The rule of an attachment; unknown ones fit nothing. */
export function attachmentRule(a: Pick<ArsenalAttachment, 'name'>): ModRule {
  return ATTACHMENT_RULES[a.name] ?? { fits: () => false, ops: [], open: 'не разобрано' };
}

export const QUALITIES = ['Низкое', 'Обычное', 'Хорошее', 'Лучшее'] as const;
export type Quality = (typeof QUALITIES)[number];
/**
 * «Качество предметов»: дальнее — Лучшее «Надёжное, теряет Примитив», Хорошее «Надёжное»,
 * Низкое «Ненадёжное»; холодное — Лучшее «Тесты +10, +1 урон, теряет Примитив», Хорошее
 * «Тесты +5», Низкое «−10 к тестам с оружием» (тесты — атаки и парирование оружием).
 */
function qualityOps(w: ArsenalWeapon, q: Quality): ModOp[] {
  const tests = (v: number): ModOp[] => [
    c({ kind: 'ws', value: v }),
    c({ kind: 'parry', value: v }),
  ];
  if (w.weaponClass === 'ББ')
    return q === 'Лучшее'
      ? [...tests(10), { op: 'damage', add: 1 }, { op: 'remove', name: 'Примитивное' }]
      : q === 'Хорошее'
        ? tests(5)
        : q === 'Низкое'
          ? tests(-10)
          : [];
  if (!isRanged(w)) return [];
  return q === 'Лучшее'
    ? [
        { op: 'add', raw: 'Надёжное' },
        { op: 'remove', name: 'Примитивное' },
      ]
    : q === 'Хорошее'
      ? [{ op: 'add', raw: 'Надёжное' }]
      : q === 'Низкое'
        ? [{ op: 'add', raw: 'Ненадёжное' }]
        : [];
}
/** Изменение редкости от качества: Лучшее — на 2 шага реже, Хорошее — на 1, Низкое — на 1 доступнее. */
export const qualityRarity: Record<Quality, number> = {
  Низкое: -1,
  Обычное: 0,
  Хорошее: 1,
  Лучшее: 2,
};

export interface WorkshopResult {
  readonly weapon: ArsenalWeapon;
  readonly combat: readonly CombatEffect[];
  readonly notes: readonly string[];
  /** Items not fully in the calculation: what is left out. */
  readonly open: readonly { readonly item: string; readonly what: string }[];
  /** Carried on a chain: let go, it hangs (rulings 81–82). */
  readonly sling: boolean;
  /** Added rarity of the pattern (attachments are bought separately). */
  readonly rarity: number | null;
}

const round = (x: number) => Math.round(x * 100) / 100;

/** One profile operation on a weapon (pure; shared by the workshop and the power modes). */
export function applyProfileOp(
  dataset: Pick<ArsenalDataset, 'properties' | 'attachments' | 'armourTraits'>,
  weapon: ArsenalWeapon,
  op: ModOp,
): ArsenalWeapon {
  let w = weapon;
  switch (op.op) {
    case 'damage':
      if (w.damage)
        w = {
          ...w,
          damage: { ...w.damage, modifier: op.set ?? w.damage.modifier + (op.add ?? 0) },
        };
      break;
    case 'damage-dice':
      if (w.damage)
        w = { ...w, damage: { ...w.damage, count: Math.max(0, w.damage.count + op.add) } };
      break;
    case 'pen':
      if (w.penetration !== null)
        w = {
          ...w,
          penetration: op.set ?? Math.max(0, w.penetration * (op.mul ?? 1) + (op.add ?? 0)),
        };
      break;
    case 'range':
      if (w.range.meters !== null) {
        const meters = Math.max(0, Math.round(w.range.meters * (op.mul ?? 1) + (op.add ?? 0)));
        w = { ...w, range: { ...w.range, meters, text: String(meters) } };
      }
      break;
    case 'magazine':
      if (w.magazine !== null)
        w = {
          ...w,
          magazine: op.set ?? Math.max(1, Math.floor(w.magazine * (op.mul ?? 1) + (op.add ?? 0))),
        };
      break;
    case 'mass':
      if (w.mass.kg !== null) {
        const kg = Math.max(0, round(w.mass.kg * (op.mul ?? 1) + (op.add ?? 0)));
        w = { ...w, mass: { kg, text: String(kg) } };
      }
      break;
    case 'rof':
      w = { ...w, rof: { single: op.single, short: op.short, long: op.long } };
      break;
    case 'reload':
      if (w.reload?.od != null) {
        const od = w.reload.od + op.add;
        w = { ...w, reload: { od, text: `${od} ОД` } };
      }
      break;
    case 'class':
      w = { ...w, weaponClass: op.to };
      break;
    case 'add': {
      const ref: PropertyRef = propertyRef(dataset, op.raw);
      const key = ref.property ?? ref.name;
      // «Надёжное» и «Ненадёжное» гасят друг друга (решение 197).
      const opposite = key === 'Надежное' ? 'Ненадежное' : key === 'Ненадежное' ? 'Надежное' : null;
      if (opposite && w.properties.some((p) => p.property === opposite)) {
        w = { ...w, properties: w.properties.filter((p) => p.property !== opposite) };
        break;
      }
      w = {
        ...w,
        properties: [...w.properties.filter((p) => (p.property ?? p.name) !== key), ref],
      };
      break;
    }
    case 'remove': {
      const key = propertyRef(dataset, op.name);
      const name = key.property ?? key.name;
      w = { ...w, properties: w.properties.filter((p) => (p.property ?? p.name) !== name) };
      break;
    }
    case 'rof-add':
      if (w.rof) {
        const adj = (v: number | null, d?: number) =>
          v === null || !d ? v : Math.max(op.min ?? 1, v + d);
        w = {
          ...w,
          rof: { ...w.rof, short: adj(w.rof.short, op.short), long: adj(w.rof.long, op.long) },
        };
      }
      break;
    case 'trait-scale': {
      const target = propertyRef(dataset, op.name);
      const name = target.property ?? target.name;
      w = {
        ...w,
        properties: w.properties.map((p) => {
          if (
            (p.property ?? p.name) !== name ||
            p.param === null ||
            !/^\d+([.,]\d+)?$/.test(p.param)
          )
            return p;
          const v = Number(p.param.replace(',', '.')) * (op.mul ?? 1) + (op.add ?? 0);
          const param = String(Math.round(v * 100) / 100);
          return { ...p, param, raw: `${p.name} (${param})` };
        }),
      };
      break;
    }
    case 'damage-type':
      if (w.damage) w = { ...w, damage: { ...w.damage, type: op.to as typeof w.damage.type } };
      break;
    case 'damage-profile':
      w = {
        ...w,
        damage: {
          count: op.count,
          sides: op.sides,
          modifier: op.modifier,
          type: op.type as NonNullable<ArsenalWeapon['damage']>['type'],
        },
      };
      break;
    case 'trait-dice': {
      const target = propertyRef(dataset, op.name);
      const name = target.property ?? target.name;
      w = {
        ...w,
        properties: w.properties.map((p) => {
          const m = p.param !== null ? /^(\d+)(к.*)$/.exec(p.param) : null;
          if ((p.property ?? p.name) !== name || !m) return p;
          const param = `${Number(m[1]) + op.add}${m[2]}`;
          return { ...p, param, raw: `${p.name} (${param})` };
        }),
      };
      break;
    }
    case 'trait-param': {
      const target = propertyRef(dataset, op.name);
      const name = target.property ?? target.name;
      w = {
        ...w,
        properties: w.properties.map((p) =>
          (p.property ?? p.name) === name && p.param === op.from
            ? { ...p, param: op.to, raw: `${p.name} (${op.to})` }
            : p,
        ),
      };
      break;
    }
    default:
      return w;
  }
  return w;
}
function withDamageText(w: ArsenalWeapon): ArsenalWeapon {
  if (!w.damage) return w;
  const d = w.damage;
  const text = `${d.count}к${d.sides}${d.modifier ? (d.modifier > 0 ? '+' : '') + d.modifier : ''} ${d.type}`;
  return text === w.damageText ? w : { ...w, damageText: text };
}

/**
 * The weapon with its pattern and attachments on. Attachments that do not fit the weapon are
 * an error: the workshop offers only those that fit.
 */
export function buildWeapon(
  dataset: Pick<
    ArsenalDataset,
    'properties' | 'attachments' | 'armourTraits' | 'patterns' | 'ammunition'
  >,
  base: ArsenalWeapon,
  mods: readonly string[],
  pattern?: string | null,
  quality: Quality = 'Обычное',
  /** Loaded ammunition (battery or shell, `ammunitionId`, ruling 202). */
  cartridge?: string | null,
  /** «Подствольное оружие» (F45): the built weapon under the barrel — its mass is added. */
  under?: ArsenalWeapon | null,
): WorkshopResult {
  let w: ArsenalWeapon = base;
  const combat: CombatEffect[] = [],
    notes: string[] = [],
    open: { item: string; what: string }[] = [];
  let sling = false;
  const apply = (item: string, op: ModOp) => {
    switch (op.op) {
      case 'sling':
        sling = true;
        break;
      case 'combat':
        combat.push(op.effect);
        break;
      case 'note':
        notes.push(`${item}: ${op.text}`);
        break;
      default:
        w = applyProfileOp(dataset, w, op);
    }
  };
  // Качество (Арсенал, «Доступность и цены»: «Качество предметов», решение автора 196).
  if (!QUALITIES.includes(quality)) throw new Error(`Нет такого качества: ${quality}`);
  // «Высокого / только лучшего качества» у паттерна (решение 197): качество не ниже этого.
  const patternRule = pattern ? PATTERN_RULES[pattern] : undefined;
  const floor = patternRule?.minQuality;
  if (floor && QUALITIES.indexOf(floor) > QUALITIES.indexOf(quality)) {
    notes.push(`Паттерн требует качество «${floor}» — применено оно.`);
    quality = floor;
  }
  for (const op of qualityOps(base, quality)) apply(`Качество «${quality}»`, op);
  let rarity: number | null = null;
  if (pattern) {
    const p = dataset.patterns.find((x) => patternId(x) === pattern);
    if (!p) throw new Error(`Нет такого паттерна: ${pattern}`);
    rarity = p.rarity;
    const rule = PATTERN_RULES[patternId(p)];
    if (!rule) open.push({ item: `Паттерн «${p.name}»`, what: p.text });
    else {
      if (!rule.fits(base)) throw new Error(`Паттерн «${p.name}» не подходит к ${base.name}`);
      for (const op of rule.ops)
        if (
          (!op.ifHas || has(w, op.ifHas)) &&
          (!op.unlessHas || !has(w, op.unlessHas)) &&
          (!op.ifClass || op.ifClass.includes(base.weaponClass))
        )
          apply(`Паттерн «${p.name}»`, op);
      if (rule.open) open.push({ item: `Паттерн «${p.name}»`, what: rule.open });
    }
  }
  for (const name of mods) {
    const a = dataset.attachments.find((x) => x.name === name);
    if (!a) throw new Error(`Нет такого дополнения: ${name}`);
    const rule = attachmentRule(a);
    if (!rule.fits(base)) throw new Error(`«${name}» не подходит к ${base.name}`);
    for (const op of rule.ops)
      if (
        !op.unless?.some((u) => mods.includes(u)) &&
        (!op.ifHas || has(w, op.ifHas)) &&
        (!op.unlessHas || !has(w, op.unlessHas)) &&
        (!op.ifClass || op.ifClass.includes(base.weaponClass))
      )
        apply(name, op);
    if (rule.open) open.push({ item: name, what: rule.open });
  }
  // Боеприпас (решение 202): последним — свойства и ёмкость батареи.
  if (cartridge) {
    const a = dataset.ammunition.find((x) => ammunitionId(x) === cartridge);
    const rule = AMMO_RULES[cartridge];
    if (!a || !rule) throw new Error(`Нет такого боеприпаса: ${cartridge}`);
    if (!rule.fits(base)) throw new Error(`«${a.name}» не подходит к ${base.name}`);
    for (const op of rule.ops)
      if ((!op.ifHas || has(w, op.ifHas)) && (!op.unlessHas || !has(w, op.unlessHas)))
        apply(a.name, op);
    if (rule.capacity) w = { ...w, magazine: rule.capacity(base) };
    if (rule.open) open.push({ item: a.name, what: rule.open });
    if (a.restriction) notes.push(`${a.name}: ${a.restriction}.`);
  }
  // «Подствольное оружие» (F45, масса «1+масса оружия»): итог — масса сборки + 1 + масса
  // оружия под стволом (его собственная сборка); без выбранного оружия — остаток, не догадка.
  if (mods.includes(UNDERBARREL_WEAPON)) {
    if (under?.mass.kg != null) apply(UNDERBARREL_WEAPON, { op: 'mass', add: 1 + under.mass.kg });
    else
      open.push({
        item: UNDERBARREL_WEAPON,
        what: under
          ? `масса «1+масса оружия»: у «${under.name}» нет массы в Арсенале`
          : 'масса «1+масса оружия»: оружие под стволом не выбрано',
      });
  }
  w = withDamageText(w);
  return { weapon: w, combat, notes, open, sling, rarity };
}

/** The patterns a weapon can take: those of its sheet that fit it. */
export const patternId = (p: Pick<ArsenalPattern, 'sheet' | 'name'>) => `${p.sheet}:${p.name}`;
const OMNI: ModOp[] = [
  c({ kind: 'bs', value: 10, when: 'always' }),
  c({ kind: 'ignore-range', fullAimOnly: true }),
  n('Омни-прицел: ещё ночной прицел и вид-передатчик.'),
];
const OPTICS: ModOp = c({ kind: 'ignore-range', fullAimOnly: true });
const LTSU: ModOp = c({ kind: 'bs', value: 10, when: 'always' });
const stub = (w: ArsenalWeapon) => w.sheet === 'Стаб и РПУ' && !w.group;
const sheetIs = (sheet: string) => (w: ArsenalWeapon) => w.sheet === sheet;
const meleeOf = (w: ArsenalWeapon) => w.sheet === 'ХТХ и примитив' && w.weaponClass === 'ББ';
/**
 * Pattern rules by `patternId` (rulings 183, 197): each pattern of its sheet read from its text.
 * «Высокого качества» — «Хорошее», «только лучшего качества» — «Лучшее» (as the lowest quality).
 * What changes a power mode, a weapon size or something without a rule stays a note or `open`.
 */
export const PATTERN_RULES: Readonly<Record<string, ModRule>> = {
  'ХТХ и примитив:Астартес': {
    fits: meleeOf,
    minQuality: 'Хорошее',
    ops: [
      { op: 'mass', mul: 2 },
      { op: 'add', raw: 'Прочное' },
      { op: 'add', raw: 'Моно' },
      // «Ращящее (4)» — «Разящее (4)».
      { op: 'add', raw: 'Разящее (4)' },
      { op: 'add', raw: 'Проверенное (4)' },
      { op: 'pen', add: 2, ifHas: 'Цепное' },
      { op: 'add', raw: 'Размер (1)' },
    ],
  },
  'ХТХ и примитив:Фенрис': {
    fits: meleeOf,
    minQuality: 'Хорошее',
    ops: [
      { op: 'add', raw: 'Прочное' },
      { op: 'add', raw: 'Моно' },
      // «Холод (2к10)» — как «Огненное» (решение 200), у силового оружия.
      { op: 'add', raw: 'Огненное (2к10)', ifHas: 'Силовое поле' },
      {
        op: 'note',
        text: '«Холод (2к10)» считается как «Огненное (2к10)».',
        ifHas: 'Силовое поле',
      },
    ],
  },
  'ХТХ и примитив:Сороритас': {
    fits: meleeOf,
    ops: [
      { op: 'add', raw: 'Освященное', ifHas: 'Силовое поле' },
      { op: 'add', raw: 'Разящее (4)', ifHas: 'Силовое поле' },
      { op: 'add', raw: 'Проверенное (4)', ifHas: 'Силовое поле' },
      n('Только для Сороритас.'),
    ],
  },
  'Стаб и РПУ:Армагеддон': {
    fits: (w) => stub(w) && cls('П', 'ОС')(w),
    ops: [
      n('Калибр 12,7 мм.'),
      { op: 'damage', set: 4, ifClass: ['П'] },
      { op: 'pen', set: 2, ifClass: ['П'] },
      { op: 'damage', set: 5, ifClass: ['ОС'] },
      { op: 'pen', set: 3, ifClass: ['ОС'] },
      { op: 'rof-add', short: -1, long: -2 },
      { op: 'add', raw: 'Надёжное' },
      { op: 'magazine', mul: 0.5 },
    ],
  },
  'Стаб и РПУ:Агриппина': {
    fits: (w) => stub(w) && cls('П', 'ОС')(w),
    ops: [
      { op: 'rof', single: 1, short: 5, long: 10 },
      { op: 'mass', add: 2 },
    ],
  },
  'Стаб и РПУ:Хакс-Ортлак': {
    fits: (w) => stub(w) && cls('П', 'ОС', 'ТО', 'СТ')(w),
    ops: [
      { op: 'range', mul: 2 / 3, ifClass: ['П', 'ОС'] },
      { op: 'mass', mul: 2 / 3 },
      { op: 'add', raw: 'Точное' },
      { op: 'combat', effect: { kind: 'folding-stock', folded: -5 }, ifClass: ['П', 'ОС'] },
      n('П и ОС: компактное, складной приклад, скрытое ношение.'),
    ],
  },
  'Стаб и РПУ:Скват': {
    fits: stub,
    ops: [
      { op: 'add', raw: 'Спаренное' },
      { op: 'magazine', mul: 2 },
      { op: 'mass', mul: 1.5 },
      { op: 'add', raw: 'Надёжное' },
      c({ kind: 'ignore-speed' }),
      LTSU,
    ],
  },
  'Стаб и РПУ:Люций': {
    fits: (w) => stub(w) && cls('П', 'ОС')(w) && /дроб/i.test(w.name),
    ops: [
      n('Калибр 23 мм; «Револьвер».'),
      { op: 'damage', set: 5 },
      { op: 'pen', set: 3 },
      { op: 'magazine', set: 4, ifClass: ['П'] },
      { op: 'magazine', set: 8, ifClass: ['ОС'] },
    ],
  },
  'Лаз:Астартес': {
    fits: sheetIs('Лаз'),
    ops: [
      { op: 'add', raw: 'Шторм (2)' },
      { op: 'mass', mul: 2 },
      { op: 'add', raw: 'Разящее (2)' },
      { op: 'add', raw: 'Проверенное (3)' },
      { op: 'damage-dice', add: 1 },
      { op: 'add', raw: 'Размер (1)' },
    ],
  },
  'Лаз:Люций': {
    fits: sheetIs('Лаз'),
    ops: [{ op: 'damage', add: 2 }],
    // РМ — только максимальный режим, без выбора (решение 200).
    modes: (modes) => modes.filter((m) => m.name === 'Максимальный'),
  },
  'Лаз:Аккатран': {
    fits: sheetIs('Лаз'),
    ops: [
      { op: 'mass', mul: 0.8 },
      LTSU,
      { op: 'damage', add: 1, ifClass: ['П'] },
      { op: 'trait-scale', name: 'Размер', add: -1 },
      n('Размер на шаг меньше (если у оружия есть «Размер»).'),
      // Обычный подствольный гранатомёт встроен (решение 201): граната — в мастерской.
      n('Встроенный подствольный гранатомёт.'),
      // Вместо −20 по цели в ближнем бою — −10 (решение 200).
      c({ kind: 'engaged-half' }),
    ],
  },
  'Лаз:Меровех': {
    fits: sheetIs('Лаз'),
    ops: [{ op: 'rof', single: 1, short: 3, long: 8 }, n('Встроен моно-штык; два слота батарей.')],
  },
  'Лаз:Триплекс-Фолл': {
    fits: sheetIs('Лаз'),
    ops: [],
    // «на усиленном режиме р/о 1/-/- + 100 м Точное. На максимальном +50 м Проверенное (5), Разящее».
    modes: (modes) =>
      modes.map((m) =>
        m.name === 'Усиленный'
          ? {
              ...m,
              ops: [
                ...m.ops,
                { op: 'rof', single: 1, short: null, long: null },
                { op: 'range', add: 100 },
                { op: 'add', raw: 'Точное' },
              ],
            }
          : m.name === 'Максимальный'
            ? {
                ...m,
                ops: [
                  ...m.ops,
                  { op: 'range', add: 50 },
                  { op: 'add', raw: 'Проверенное (5)' },
                  { op: 'add', raw: 'Разящее' },
                ],
              }
            : m,
      ),
  },
  'Лаз:Марс': {
    fits: sheetIs('Лаз'),
    ops: [{ op: 'add', raw: 'Надёжное' }, n('Тесты ремонта и модификации +10.')],
  },
  'Лаз:Востроя': {
    fits: sheetIs('Лаз'),
    minQuality: 'Лучшее',
    // «Безотказный» — без осечек (решение 200).
    ops: [
      { op: 'damage', add: 2 },
      c({ kind: 'no-jam' }),
      n('+10 к тестам Страха для востроянцев.'),
    ],
  },
  'Лаз:Фрактис': {
    fits: sheetIs('Лаз'),
    ops: [
      { op: 'rof', single: 1, short: 3, long: 6 },
      OPTICS,
      LTSU,
      { op: 'add', raw: 'Шторм (2)' },
      n('Два слота батарей; встроенный тепловизор.'),
    ],
  },
  'Лаз:Калибракс': {
    fits: sheetIs('Лаз'),
    minQuality: 'Лучшее',
    // «Вместо перегрева — промахивается»: перегрев — просто промах, без вреда (решение 200).
    ops: [{ op: 'damage', add: 3 }, c({ kind: 'overheat-miss' }), n('Тесты модификации +10.')],
  },
  'Лаз:Солекс': {
    fits: sheetIs('Лаз'),
    ops: [
      { op: 'damage', add: 2 },
      { op: 'pen', add: 1 },
    ],
    // Расход ×2 всегда; режимы выше штатного — Ненадёжное и Перегрев (решение 200).
    modes: (modes) =>
      modes.map((m) => ({
        ...m,
        ammo: m.ammo * 2,
        ops: m.ops.length
          ? [...m.ops, { op: 'add', raw: 'Ненадёжное' }, { op: 'add', raw: 'Перегрев' }]
          : m.ops,
      })),
  },
  'Лаз:Восс': {
    fits: sheetIs('Лаз'),
    // Всегда (решение 200).
    ops: [
      { op: 'mass', mul: 0.8 },
      { op: 'damage', add: -1 },
      { op: 'trait-scale', name: 'Размер', add: -1 },
      n('Складной приклад; размер на шаг меньше (если у оружия есть «Размер»).'),
    ],
  },
  'Лаз:Сдвоенный': {
    fits: sheetIs('Лаз'),
    ops: [
      { op: 'add', raw: 'Шторм (2)' },
      { op: 'add', raw: 'Ненадёжное' },
    ],
  },
  'Лаз:Скорлаз': {
    fits: sheetIs('Лаз'),
    ops: [
      { op: 'rof', single: 1, short: null, long: 5 },
      { op: 'add', raw: 'Неточное' },
      { op: 'add', raw: 'Ненадёжное' },
      { op: 'damage', add: -1 },
    ],
  },
  'Лаз:Шотлаз': {
    fits: sheetIs('Лаз'),
    ops: [
      { op: 'damage', add: 1 },
      { op: 'pen', add: 1 },
      { op: 'range', mul: 0.2 },
    ],
  },
  'Болт:Артифекс': {
    fits: sheetIs('Болт'),
    minQuality: 'Хорошее',
    ops: [...OMNI, n('Селектор боеприпасов; только для Дозора Смерти.')],
  },
  'Болт:Ангелус': {
    fits: sheetIs('Болт'),
    minQuality: 'Хорошее',
    ops: [
      ...(ATTACHMENT_RULES['Запястное крепление']?.ops ?? []),
      n('Только для Кровавых Ангелов и их наследников.'),
    ],
  },
  'Болт:Коул': {
    fits: sheetIs('Болт'),
    ops: [
      { op: 'range', add: 200 },
      { op: 'damage', add: 6 },
      { op: 'pen', add: 6 },
      n('Питание от силовой брони или батареи лазгана, 10 зарядов за выстрел.'),
    ],
  },
  'Болт:Хеш': {
    fits: sheetIs('Болт'),
    minQuality: 'Хорошее',
    ops: [
      ...(ATTACHMENT_RULES['Компактная версия']?.ops ?? []),
      c({ kind: 'folding-stock', folded: -5 }),
      ...OMNI,
    ],
  },
  'Болт:Штернгвард': {
    fits: sheetIs('Болт'),
    ops: [...OMNI, n('Селектор боеприпасов.')],
  },
  'Болт:Тигрус': {
    fits: sheetIs('Болт'),
    ops: [n('Калибр до 15,4 мм.'), { op: 'damage', add: -2 }, { op: 'magazine', mul: 1.25 }],
  },
  'Болт:Икарнос': {
    fits: sheetIs('Болт'),
    ops: [
      n('Калибр 12,7 мм.'),
      { op: 'damage', add: -4 },
      { op: 'add', raw: 'Отдача (4)' },
      { op: 'magazine', mul: 1.5 },
    ],
  },
  'Болт:Годвин Диаз': {
    fits: sheetIs('Болт'),
    minQuality: 'Хорошее',
    ops: [
      n(
        'Калибр 19 мм; встроенный моно-штык «Сарисса» (Моно, Бритвенно острое, Калечащее (2), Святое).',
      ),
      { op: 'add', raw: 'Надёжное' },
    ],
  },
  'Болт:Перинеус': {
    fits: sheetIs('Болт'),
    ops: [
      n('Калибр 12,7 мм.'),
      { op: 'damage', add: -4 },
      { op: 'magazine', mul: 1.25 },
      { op: 'add', raw: 'Надёжное' },
      { op: 'rof', single: 1, short: null, long: null },
      { op: 'add', raw: 'Точное' },
    ],
  },
  'Болт:Милитарум': {
    fits: (w) => w.sheet === 'Болт' && cls('П', 'ОС')(w),
    ops: [
      n('Калибр 12,7 мм; только болт-пистолеты и болтеры.'),
      { op: 'damage', add: -4 },
      { op: 'magazine', mul: 1.25 },
      { op: 'add', raw: 'Отдача (3)' },
    ],
  },
  'Термическое оружие:Аккатран': {
    fits: (w) => w.sheet === 'Термическое оружие' && has(w, 'Мельта'),
    ops: [{ op: 'mass', mul: 2 / 3 }, OPTICS, n('Встроенные сошки.')],
  },
  'Термическое оружие:Разрушитель': {
    fits: (w) => w.sheet === 'Термическое оружие' && groupIs(w, 'Огнем'),
    ops: [
      { op: 'damage', add: 3 },
      { op: 'magazine', mul: 1.5 },
      { op: 'trait-dice', name: 'Огненное', add: 1 },
    ],
  },
  'Плазма:Плазменное оружие Астартес': {
    fits: sheetIs('Плазма'),
    ops: [
      { op: 'magazine', mul: 2 },
      { op: 'mass', add: 7 },
      { op: 'add', raw: 'Надёжное' },
      { op: 'trait-scale', name: 'Взрыв', add: 1 },
      // Максимальный РМП (решения 200–201): до 10 выстрелов подряд, затем перегрев — клин и сброс
      // тепла 45°/3 м половиной урона; вернуть стандартный режим — тест НС+0.
      c({ kind: 'rmp-streak', limit: 10 }),
      n('Струю сброса можно перенаправить тестом ЛВ +0 (решает ведущий).'),
    ],
    // РМП по свойству; в максимальном режиме без «Перезарядки» и без случайного «Перегрева».
    modes: (modes) =>
      modes.map((m) =>
        m.name === 'Максимальный'
          ? {
              ...m,
              ops: m.ops.filter(
                (o) => !(o.op === 'add' && (o.raw === 'Перезарядка' || o.raw === 'Перегрев')),
              ),
            }
          : m,
      ),
  },
  'Плазма:Аккатарн': {
    fits: sheetIs('Плазма'),
    ops: [
      { op: 'mass', mul: 2 / 3 },
      OPTICS,
      n('Встроенные сошки; два слота водородных элементов, переключение за СД.'),
    ],
  },
  'Плазма:Солнечная ярость Марса': {
    fits: sheetIs('Плазма'),
    ops: [
      { op: 'trait-param', name: 'Плавящее', from: 'ББ', to: 'У' },
      { op: 'add', raw: 'Надёжное' },
    ],
    // «РМП +2к10 урон, Расход ×3 стандартный режим, ×9 РМП».
    modes: (modes) =>
      modes.map((m) =>
        m.name === 'Стандартный'
          ? { ...m, ammo: 3 }
          : m.name === 'Максимальный'
            ? { ...m, ammo: 9, ops: [...m.ops, { op: 'damage-dice', add: 1 }] }
            : m,
      ),
  },
  'Плазма:Кловис': {
    fits: sheetIs('Плазма'),
    ops: [
      { op: 'rof', single: 1, short: 3, long: 5 },
      { op: 'add', raw: 'Перегрев' },
      { op: 'damage', add: -3 },
      { op: 'pen', add: -3 },
    ],
    // «Режим огня на РМП 1/3/-».
    modes: (modes) =>
      modes.map((m) =>
        m.name === 'Максимальный'
          ? {
              ...m,
              ops: [
                ...m.ops.filter((o) => o.op !== 'rof'),
                { op: 'rof', single: 1, short: 3, long: null },
              ],
            }
          : m,
      ),
  },
  'Плазма:Риза': {
    fits: (w) => w.sheet === 'Плазма' && cls('П', 'ТО')(w),
    ops: [
      { op: 'damage', add: 3, ifClass: ['П'] },
      { op: 'rof', single: 1, short: 3, long: null, ifClass: ['П'] },
      { op: 'damage', add: 5, ifClass: ['ТО'] },
      { op: 'rof', single: 1, short: 2, long: null, ifClass: ['ТО'] },
    ],
  },
};

export function patternsFor(
  dataset: Pick<ArsenalDataset, 'patterns'>,
  w: ArsenalWeapon,
): ArsenalPattern[] {
  return dataset.patterns.filter(
    (p) => p.sheet === w.sheet && (PATTERN_RULES[patternId(p)]?.fits(w) ?? true),
  );
}
export function attachmentsFor(
  dataset: Pick<ArsenalDataset, 'attachments'>,
  w: ArsenalWeapon,
): ArsenalAttachment[] {
  const seen = new Set<string>();
  const out: ArsenalAttachment[] = [];
  for (const a of dataset.attachments) {
    if (seen.has(a.name) || !attachmentRule(a).fits(w)) continue;
    seen.add(a.name);
    out.push(attachmentRow(dataset, a.name, w) ?? a);
  }
  return out;
}

/**
 * The row of an attachment for this weapon. A name may have several rows by weapon class
 * («Маг-ускорение»: «Дополнения к оружию» row 18 «П/ОС огнестрельное и болт оружие», row 19
 * «ТО/СТ» — another rarity, mass and effect): the row whose «Тип оружия» names the weapon's
 * class; otherwise the first row of the name (as before).
 */
export function attachmentRow(
  dataset: Pick<ArsenalDataset, 'attachments'>,
  name: string,
  w: ArsenalWeapon,
): ArsenalAttachment | undefined {
  const rows = dataset.attachments.filter((a) => a.name === name);
  if (rows.length < 2) return rows[0];
  const classes = (a: ArsenalAttachment) => (a.weaponType ?? '').split(/[\s/,()]+/);
  return rows.find((a) => classes(a).includes(w.weaponClass)) ?? rows[0];
}

/**
 * A power mode (rulings 196–197): «Регулировка мощности», «Регулировка мощности плазмы»
 * (листы «Свойства оружия») and «Маг-ускорение» (лист «Дополнения к оружию»). The mode is
 * chosen with the attack; `ammo` — charges spent per shot.
 */
export interface PowerMode {
  readonly name: string;
  readonly ops: readonly ModOp[];
  readonly ammo: number;
}
const BO: ModOp = { op: 'add', raw: 'Бритвенно острое' };
const RM: readonly PowerMode[] = [
  { name: 'Штатный', ops: [], ammo: 1 },
  {
    name: 'Усиленный',
    ops: [
      { op: 'range', add: 50 },
      { op: 'damage', add: 1 },
      { op: 'pen', add: 1 },
    ],
    ammo: 2,
  },
  {
    name: 'Максимальный',
    ops: [
      { op: 'range', add: 100 },
      { op: 'damage', add: 2 },
      { op: 'pen', add: 2 },
      { op: 'add', raw: 'Разрывное' },
      { op: 'add', raw: 'Ненадёжное' },
    ],
    ammo: 4,
  },
];
const RMP: readonly PowerMode[] = [
  {
    name: 'Минимальный',
    ops: [
      { op: 'rof', single: 1, short: 3, long: 5 },
      { op: 'damage-dice', add: -1 },
      { op: 'trait-scale', name: 'Взрыв', mul: 0.5 },
      { op: 'add', raw: 'Надёжное' },
      { op: 'remove', name: 'Плавящее', ifParam: 'ББ' },
      { op: 'trait-param', name: 'Плавящее', from: 'У', to: 'ББ' },
    ],
    ammo: 1 / 3,
  },
  { name: 'Стандартный', ops: [], ammo: 1 },
  {
    name: 'Максимальный',
    ops: [
      { op: 'rof', single: 1, short: null, long: null },
      { op: 'range', add: 100 },
      { op: 'damage-dice', add: 1 },
      { op: 'pen', add: 2 },
      { op: 'trait-scale', name: 'Взрыв', add: 2 },
      { op: 'add', raw: 'Перегрев' },
      { op: 'add', raw: 'Перезарядка' },
      { op: 'trait-param', name: 'Плавящее', from: 'ББ', to: 'У' },
    ],
    ammo: 3,
  },
];
const MAG_SMALL: readonly PowerMode[] = [
  {
    name: 'Мин',
    ops: [
      { op: 'damage', add: 1 },
      { op: 'pen', add: 1 },
      { op: 'range', add: 50 },
    ],
    ammo: 1,
  },
  {
    name: 'Средний',
    ops: [{ op: 'damage', add: 2 }, { op: 'pen', add: 2 }, { op: 'range', add: 100 }, BO],
    ammo: 1,
  },
  {
    name: 'Макс',
    ops: [
      { op: 'damage', add: 3 },
      { op: 'pen', add: 3 },
      { op: 'range', add: 200 },
      BO,
      // «Дист (1)» — опечатка, «Дес (1)» (решение 196).
      { op: 'add', raw: 'Деструктор (1)' },
      { op: 'add', raw: 'Ненадёжное' },
      { op: 'add', raw: 'Перезарядка' },
    ],
    ammo: 1,
  },
];
const MAG_HEAVY: readonly PowerMode[] = [
  {
    name: 'Штатный',
    ops: [{ op: 'damage', add: 5 }, { op: 'pen', add: 5 }, BO],
    ammo: 1,
  },
  {
    name: 'Перегрузка',
    ops: [
      { op: 'rof', single: 1, short: null, long: null },
      { op: 'damage', add: 7 },
      { op: 'pen', add: 7 },
      BO,
      { op: 'add', raw: 'Деструктор (2)' },
      { op: 'add', raw: 'Ненадёжное' },
      { op: 'add', raw: 'Перезарядка' },
    ],
    ammo: 1,
  },
];
/**
 * The item's own profile overrides the general rule for this item (author, 2026-12-04): a
 * parameter of the property itself, «РМП (Макс: 1/2/-)» (Плазма, row 15 — «Плазменный
 * инжектор»), replaces the rate of fire of the maximal mode of the general РМП (row 71).
 * Only the rate of fire is written in such a parameter; everything else stays general.
 */
function withProfileModes(w: ArsenalWeapon, modes: readonly PowerMode[]): readonly PowerMode[] {
  const param = w.properties.find(
    (p) => p.property === 'Регулировка мощности плазмы' || p.property === 'Регулировка мощности',
  )?.param;
  const m = param?.match(/^Макс:\s*(\d+|-)\/(\d+|-)\/(\d+|-)$/);
  if (!m) return modes;
  const n = (v: string) => (v === '-' ? null : Number(v));
  const rof = { op: 'rof', single: n(m[1]!), short: n(m[2]!), long: n(m[3]!) } as const;
  return modes.map((mode) =>
    mode.name === 'Максимальный'
      ? { ...mode, ops: [rof, ...mode.ops.filter((o) => o.op !== 'rof')] }
      : mode,
  );
}
/** The power modes of a weapon (with its attachments); empty — no modes. */
export function powerModes(
  w: ArsenalWeapon,
  mods: readonly string[] = [],
  pattern?: string | null,
): readonly PowerMode[] {
  const base = mods.includes('Маг-ускорение')
    ? w.weaponClass === 'ТО' || w.weaponClass === 'СТ'
      ? MAG_HEAVY
      : MAG_SMALL
    : w.properties.some((p) => p.property === 'Регулировка мощности плазмы')
      ? RMP
      : w.properties.some((p) => p.property === 'Регулировка мощности')
        ? RM
        : [];
  const own = mods.includes('Маг-ускорение') ? base : withProfileModes(w, base);
  const rule = pattern ? PATTERN_RULES[pattern] : undefined;
  return own.length && rule?.modes ? rule.modes(own) : own;
}
/** The weapon in a power mode. */
export function applyPowerMode(
  dataset: Pick<ArsenalDataset, 'properties' | 'attachments' | 'armourTraits'>,
  w: ArsenalWeapon,
  mode: PowerMode,
): ArsenalWeapon {
  let out = w;
  for (const op of mode.ops) {
    if (op.op === 'remove' && op.ifParam) {
      const target = propertyRef(dataset, op.name);
      const name = target.property ?? target.name;
      out = {
        ...out,
        properties: out.properties.filter(
          (p) => !((p.property ?? p.name) === name && p.param === op.ifParam),
        ),
      };
    } else out = applyProfileOp(dataset, out, op);
  }
  return withDamageText(out);
}

/** An ammunition of «Лаз» (batteries) or «Болт» (shells): its id is `sheet:name` (ruling 202). */
export const ammunitionId = (a: Pick<ArsenalAmmunition, 'sheet' | 'name'>) =>
  `${a.sheet}:${a.name}`;
interface AmmoRule extends ModRule {
  /** Charges a battery holds for this weapon; absent — the weapon's own magazine. */
  readonly capacity?: (w: ArsenalWeapon) => number;
}
const las = (w: ArsenalWeapon) => w.sheet === 'Лаз';
const hotShot = (w: ArsenalWeapon) => /хот-?шот/i.test(w.name);
const multiLas = (w: ArsenalWeapon) => /мультилазер/i.test(w.name);
const lascannon = (w: ArsenalWeapon) => /лазпушк|лаз-пушк/i.test(w.name);
/** Batteries «в основном для стандартных лазганов … редко для лазпистолетов» — П и ОС. */
const battery = (w: ArsenalWeapon) => las(w) && cls('П', 'ОС')(w);
/** «Силовые блоки применимы к лаз оружию П, ОС и ТО класса». */
const powerPack = (w: ArsenalWeapon) => las(w) && cls('П', 'ОС', 'ТО')(w);
const bolt = (w: ArsenalWeapon) => w.sheet === 'Болт' && isRanged(w);
/**
 * Ammunition rules by `ammunitionId` (ruling 202), read from the «Свойства» text of each row.
 * What does not change the profile (charging, restrictions) is a note; what needs a rule not in
 * the VTT is `open`.
 */
export const AMMO_RULES: Readonly<Record<string, AmmoRule>> = {
  'Лаз:Вспышка': {
    fits: (w) => battery(w) && !hotShot(w),
    capacity: () => 1,
    ops: [
      { op: 'damage', add: 1 },
      { op: 'pen', add: 5 },
      { op: 'add', raw: 'Разрывное' },
      { op: 'add', raw: 'Деструктор (1)' },
      { op: 'add', raw: 'Ненадёжное' },
    ],
  },
  'Лаз:Бласт-модуль': {
    fits: battery,
    capacity: () => 1,
    ops: [
      { op: 'damage-dice', add: 2 },
      { op: 'pen', add: 4 },
      { op: 'add', raw: 'Перегрев' },
      { op: 'add', raw: 'Разрывное' },
      { op: 'add', raw: 'Разящее (4)' },
      { op: 'add', raw: 'Ненадёжное' },
      { op: 'add', raw: 'Перезарядка' },
      // Пока стоит бласт-модуль, после выстрела: без Надёжного и Точного, с Ненадёжным и
      // Неточным (решение 203).
      c({ kind: 'blast-wear' }),
    ],
  },
  'Лаз:Укреплённая': {
    fits: battery,
    capacity: () => 60,
    ops: [
      { op: 'add', raw: 'Надёжное' },
      n('Зарядка от света +1 заряд за 5 минут; после зарядки в огне теряет Надёжность.'),
    ],
  },
  'Лаз:Стандартная': {
    fits: battery,
    capacity: () => 60,
    ops: [n('Зарядка от света и тепла; от огня — оружие получает Ненадёжное.')],
  },
  'Лаз:Увеличенная': {
    fits: battery,
    capacity: () => 90,
    ops: [n('Зарядка от света и тепла; от огня — оружие получает Ненадёжное.')],
  },
  'Лаз:Малый силовой блок': {
    fits: powerPack,
    // «Вмещает 30 зарядов для хэл оружия, 6 для мультилазера, и 1 для лаз пушки».
    capacity: (w) => (lascannon(w) ? 1 : multiLas(w) ? 6 : hotShot(w) ? 30 : 240),
    ops: [n('Носится на поясе; полный заряд от сети за 1 час.')],
  },
  'Лаз:Силовой блок': {
    fits: powerPack,
    // «лаз оружия 2000 зарядов; Хотшот оружия 250 зарядов; Мультилазеров 50, Лаз пушек 10».
    capacity: (w) => (lascannon(w) ? 10 : multiLas(w) ? 50 : hotShot(w) ? 250 : 2000),
    ops: [
      n('Блок имеет 6 ОБ и при пробитии брони выходит из строя; восполняется генератором вне боя.'),
    ],
  },
  'Лаз:Батарея Святого Олания': {
    fits: battery,
    capacity: () => 40,
    ops: [
      { op: 'add', raw: 'Освященное' },
      { op: 'add', raw: 'Надёжное' },
      { op: 'add', raw: 'Разящее' },
      n('«Святое» считается свойством «Освящённое».'),
    ],
  },
  'Лаз:Одноразовая': {
    fits: battery,
    capacity: () => 20,
    ops: [{ op: 'add', raw: 'Ненадёжное' }, n('Нельзя перезаряжать.')],
  },
  'Болт:Крак': {
    fits: bolt,
    ops: [
      { op: 'pen', add: 3 },
      { op: 'trait-scale', name: 'Взрыв', add: 1 },
      { op: 'add', raw: 'Деструктор (1)', unlessHas: 'Деструктор' },
    ],
  },
  'Болт:Драконий огонь': {
    fits: bolt,
    ops: [
      { op: 'add', raw: 'Взрыв (2)' },
      { op: 'add', raw: 'Оглушающее (0)' },
      { op: 'remove', name: 'Деструктор' },
      n('Поражает цели в негерметичных укрытиях.'),
    ],
  },
  'Болт:Буря': {
    fits: bolt,
    ops: [
      { op: 'damage-type', to: 'Э' },
      { op: 'add', raw: 'ЭМИ (0)' },
      { op: 'add', raw: 'Шоковое (1)' },
      { op: 'pen', add: 2 },
    ],
  },
  'Болт:Инферно': {
    fits: bolt,
    ops: [
      { op: 'add', raw: 'Огненное (2к10)' },
      { op: 'add', raw: 'След (1к5)' },
      { op: 'remove', name: 'Взрыв' },
      { op: 'add', raw: 'Локальный взрыв (0.25)' },
    ],
  },
  'Болт:Тихие болты': {
    fits: bolt,
    ops: [
      { op: 'range', mul: 2 / 3 },
      { op: 'add', raw: 'Тихое' },
      { op: 'damage', add: -2 },
      { op: 'remove', name: 'Взрыв' },
      { op: 'remove', name: 'Деструктор' },
    ],
  },
  'Болт:Кракен': {
    fits: bolt,
    ops: [
      { op: 'remove', name: 'Взрыв' },
      { op: 'pen', add: 5 },
      { op: 'range', mul: 1.5 },
    ],
  },
  'Болт:Метал Шторм': {
    fits: bolt,
    ops: [
      { op: 'trait-scale', name: 'Взрыв', add: 2 },
      { op: 'damage', add: -2 },
      { op: 'pen', add: -2 },
      { op: 'remove', name: 'Деструктор' },
    ],
  },
  'Болт:Месть': {
    fits: bolt,
    ops: [
      { op: 'damage-type', to: 'Э' },
      { op: 'pen', add: 6 },
      { op: 'trait-scale', name: 'Деструктор', add: 1, ifHas: 'Деструктор' },
      { op: 'add', raw: 'Деструктор (1)', unlessHas: 'Деструктор' },
      { op: 'add', raw: 'Перегрев' },
    ],
  },
  'Болт:Гиена огненная': {
    fits: bolt,
    ops: [
      { op: 'add', raw: 'Токсичное (5/5)' },
      { op: 'add', raw: 'Разящее (4)' },
    ],
  },
  'Болт:Искатель': {
    fits: bolt,
    ops: [c({ kind: 'bs', value: 10, when: 'always' }), n('Тепловое наведение через авточувства.')],
  },
  'Болт:Корвид': {
    fits: bolt,
    ops: [
      c({ kind: 'bs', value: 10, when: 'always' }),
      { op: 'range', mul: 3 },
      { op: 'damage', add: 2 },
      { op: 'pen', add: 2 },
      n('Половина штрафов за маскировку цели; наведение через авточувства.'),
    ],
  },
  'Болт:Осколки Крови': {
    fits: bolt,
    ops: [
      { op: 'add', raw: 'Калечащее (5)' },
      { op: 'add', raw: 'Разящее' },
    ],
  },
  'Болт:Донна Анна': {
    fits: bolt,
    ops: [
      { op: 'damage-profile', count: 6, sides: 10, modifier: 20, type: 'Э' },
      { op: 'pen', set: 20 },
      { op: 'add', raw: 'Плавящее (У)' },
      { op: 'add', raw: 'Рад' },
      { op: 'add', raw: 'Фон (5)' },
      { op: 'add', raw: 'Взрыв (5)' },
      // На 98–100 взрыв в оружии: урон выстрела, «Взрыв (5)» с центром на стрелке (решение 203).
      c({ kind: 'weapon-explosion', from: 98, radius: 5 }),
    ],
  },
  'Болт:А-болт': {
    fits: bolt,
    // Огромный взрыв (решение 203): в 50 м всё уничтожено, в 51–250 м — 5к10+50 В; защита полями
    // пока не учитывается.
    ops: [
      c({
        kind: 'annihilation',
        kill: 50,
        reach: 250,
        damage: { count: 5, sides: 10, modifier: 50 },
      }),
    ],
  },
};
export function ammunitionFor(
  dataset: Pick<ArsenalDataset, 'ammunition'>,
  w: ArsenalWeapon,
): ArsenalAmmunition[] {
  return dataset.ammunition.filter((a) => AMMO_RULES[ammunitionId(a)]?.fits(w));
}
