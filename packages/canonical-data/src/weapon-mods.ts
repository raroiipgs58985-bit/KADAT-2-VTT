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
  | { readonly op: 'class'; readonly to: WeaponClass }
  | { readonly op: 'add'; readonly raw: string }
  | { readonly op: 'remove'; readonly name: string }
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
    ops: [],
    open: 'как клапаны снимают перегрев в бою',
  },
  Глушитель: {
    fits: (w) => isRanged(w) && (w.sheet === 'Стаб и РПУ' || w.sheet === 'Болт'),
    ops: [{ op: 'add', raw: 'Тихое' }],
  },
  'Складной приклад': {
    fits: cls('ОС'),
    ops: [{ op: 'mass', add: -1 }],
    open: 'НС −5 со сложенным прикладом (переключение в бою)',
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
    fits: (w) => isRanged(w) && w.sheet !== 'Лаз' && w.sheet !== 'Плазма',
    ops: [],
    open: 'режимы мощности маг-ускорения',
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
    ops: [],
    open: 'стрельба в ближний бой без попаданий по союзникам',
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
  'Подствольный гранатомёт': { fits: cls('ОС'), ops: [], open: 'второй профиль оружия' },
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
    ops: [{ op: 'remove', name: 'Не защищённое' }],
    open: 'ОБ 4 кисти против целевых атак',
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
  'Зубья-флешеты': { fits: (w) => melee(w) && has(w, 'Цепное'), ops: [], open: 'активация зубьев' },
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
  'Био-Резонатор': { fits: (w) => melee(w) && groupIs(w, 'Вибро'), ops: [], open: 'резонатор' },
  Резонатор: { fits: (w) => melee(w) && groupIs(w, 'Вибро'), ops: [], open: 'резонатор' },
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
      case 'sling':
        sling = true;
        break;
      case 'combat':
        combat.push(op.effect);
        break;
      case 'note':
        notes.push(`${item}: ${op.text}`);
        break;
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
        (!op.unlessHas || !has(w, op.unlessHas))
      )
        apply(name, op);
    if (rule.open) open.push({ item: name, what: rule.open });
  }
  if (w.damage && w !== base)
    w = {
      ...w,
      damageText: `${w.damage.count}к${w.damage.sides}${
        w.damage.modifier ? (w.damage.modifier > 0 ? '+' : '') + w.damage.modifier : ''
      } ${w.damage.type}`,
    };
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
