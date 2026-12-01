/**
 * Weapon workshop: attachments of «Дополнения к оружию» and weapon patterns put on a base
 * weapon of the Arsenal (ruling 194). Every item is read from its text by hand into operations
 * on the weapon profile and combat effects; what is not read yet is kept as a note and listed,
 * never guessed. Installation (the ТехЮз test, rarity) stays with the GM.
 */
import {
  propertyRef,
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
  /** «Зубья-флешеты»: in an attack or a parry, 2к10 Р ББ 2 «Бритвенно острое», no avoidance. */
  | { readonly kind: 'flechettes'; readonly uses: number }
  /** «Био-Резонатор»: −10 to ВН and ЛВ tests of organics within 5 m; «Деструктор (1)» on them. */
  | { readonly kind: 'bio-resonator' }
  /** «Резонатор»: after an aim, hits ignore the target's ОБ (not implants), «Деструктор (2)». */
  | { readonly kind: 'resonator' }
  /** «Аварийные клапаны»: an overheat is vented (charges a fight): ½ damage in a 30°/5 m cone. */
  | { readonly kind: 'vents'; readonly charges: number }
  /** A stock folded and unfolded for the Free Action; folded — this to НС. */
  | { readonly kind: 'folding-stock'; readonly folded: number }
  /** ОБ added to the arm holding the weapon against called attacks («Гарда», ruling 197). */
  | { readonly kind: 'hand-guard'; readonly ob: number }
  /** Cover for the one holding it (the gun shield of a mount): ОБ and covered zones. */
  | { readonly kind: 'cover'; readonly ob: number; readonly height: 'low' | 'medium' | 'high' };

export type ModOp =
  | { readonly op: 'damage'; readonly add: number }
  | { readonly op: 'damage-dice'; readonly add: number }
  | { readonly op: 'pen'; readonly add?: number; readonly mul?: number }
  | { readonly op: 'range'; readonly mul?: number; readonly add?: number }
  | { readonly op: 'magazine'; readonly mul?: number; readonly add?: number }
  | { readonly op: 'mass'; readonly mul?: number; readonly add?: number }
  | {
      readonly op: 'rof';
      readonly single: number | null;
      readonly short: number | null;
      readonly long: number | null;
    }
  | { readonly op: 'reload'; readonly add: number }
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
    ],
    open: 'Незримое, когда стрелок не виден',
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
  'Подствольное оружие': { fits: cls('ОС'), ops: [], open: 'второй профиль оружия' },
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
  'Модуль одного выстрела': { fits: melee, ops: [], open: 'второй профиль оружия' },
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
          damage: { ...w.damage, modifier: w.damage.modifier + op.add },
        };
      break;
    case 'damage-dice':
      if (w.damage)
        w = { ...w, damage: { ...w.damage, count: Math.max(0, w.damage.count + op.add) } };
      break;
    case 'pen':
      if (w.penetration !== null)
        w = { ...w, penetration: Math.max(0, w.penetration * (op.mul ?? 1) + (op.add ?? 0)) };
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
          magazine: Math.max(1, Math.floor(w.magazine * (op.mul ?? 1) + (op.add ?? 0))),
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
  dataset: Pick<ArsenalDataset, 'properties' | 'attachments' | 'armourTraits' | 'patterns'>,
  base: ArsenalWeapon,
  mods: readonly string[],
  pattern?: string | null,
  quality: Quality = 'Обычное',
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
      for (const op of rule.ops) apply(`Паттерн «${p.name}»`, op);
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
  w = withDamageText(w);
  return { weapon: w, combat, notes, open, sling, rarity };
}

/** The patterns a weapon can take: those of its sheet that fit it. */
export const patternId = (p: Pick<ArsenalPattern, 'sheet' | 'name'>) => `${p.sheet}:${p.name}`;
/** Pattern rules by `patternId`; patterns without one are offered but listed as not read. */
export const PATTERN_RULES: Readonly<Record<string, ModRule>> = {};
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
  return dataset.attachments.filter((a) => {
    if (seen.has(a.name) || !attachmentRule(a).fits(w)) return false;
    seen.add(a.name);
    return true;
  });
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
/** The power modes of a weapon (with its attachments); empty — no modes. */
export function powerModes(w: ArsenalWeapon, mods: readonly string[] = []): readonly PowerMode[] {
  if (mods.includes('Маг-ускорение'))
    return w.weaponClass === 'ТО' || w.weaponClass === 'СТ' ? MAG_HEAVY : MAG_SMALL;
  if (w.properties.some((p) => p.property === 'Регулировка мощности плазмы')) return RMP;
  if (w.properties.some((p) => p.property === 'Регулировка мощности')) return RM;
  return [];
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
