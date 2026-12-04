/**
 * The «Снаряжение» line of every race in «Профили персонажей» → «Кадат (Персонаж)», copied
 * as written (the cell beside the label «Снаряжение:»). Read with `parseStartingKit`.
 *
 * The generator catalog keeps an older pre-split copy of these lines; it differs from the sheet
 * for Астартес (named items) and Эльдар («3 хорошего»). The sheet text below is used for the
 * starting kit; the catalog copy is left as it is (reported to the author).
 */
import { parseStartingKit, type StartingKit } from './starting-kit.js';

export interface RaceKitSource {
  /** Race name as in the sheet and in the generator catalog. */
  readonly race: string;
  /** Cell of the label «Снаряжение:» as the author cites it (the text is in the next cell). */
  readonly cell: string;
  readonly text: string;
}

const COMMON =
  '5 предметов редкости до 1 включительно. Из них 2 хорошего качества, 1 лучшего. Вокс-бусина. ';

export const RACE_KITS: readonly RaceKitSource[] = [
  { race: 'Человек', cell: 'A37', text: COMMON },
  {
    race: 'Астартес',
    cell: 'F37',
    text: 'Ячеистая форма ордена, Болтер и болт-пистолет Астартес, боевой нож астартес, 8 предметов редкости до 2 вкл. Из них 2 хорошего качества, 1 лучшего. Вокс-бусина. ',
  },
  {
    race: 'Зверолюд',
    cell: 'A64',
    text: '3 предмета редкости до 1 вкл. Из них 1 хорошего качества, 1 лучшего, Вокс-бусина. ',
  },
  { race: 'Ратлинг', cell: 'F64', text: COMMON },
  {
    race: 'Скват',
    cell: 'K64',
    text: 'Пустотная броня Родичей обычного качества, 5 предметов редкости до 1 включительно. Из них 2 хорошего качества, 1 лучшего. Вокс-бусина. ',
  },
  {
    race: 'Огрин',
    cell: 'P64',
    text: '5 предметов редкости до 1 вкл. Из них 2 хорошего качества, 1 лучшего, адаптированы под размер огрина. Вокс-бусина. ',
  },
  {
    race: 'Мутант',
    cell: 'U64',
    text: '5 предметов редкости до 0 вкл. Из них 1 хорошего качества',
  },
  {
    race: 'Эльдар',
    cell: 'A89',
    text: '5 предметов редкости до 1 включительно. Из них 3 хорошего качества, 1 лучшего. Камень души, амулет общения. ',
  },
  {
    race: 'Друкхари',
    cell: 'F89',
    text: '5 предметов редкости до 1 включительно. Из них 2 хорошего качества, 1 лучшего. Камень души, амулет общения. ',
  },
  { race: 'Тау', cell: 'K89', text: COMMON },
];

/** The starting kit of a race by its name; null when the sheet has no line for it. */
export function raceStartingKit(
  race: string,
): (StartingKit & { readonly race: string; readonly cell: string }) | null {
  const src = RACE_KITS.find((k) => k.race === race.trim());
  return src ? { ...parseStartingKit(src.text), race: src.race, cell: src.cell } : null;
}
