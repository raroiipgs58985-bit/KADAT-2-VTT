import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ArsenalDataset } from '../src/arsenal.js';
import {
  MAX_MOUNTS,
  MODULE_SWAP_OD,
  OMNI_INCLUDES,
  OMNI_SIGHT,
  UNIVERSAL_MOUNT,
  catalogMountPointsOf,
  mountPointsOf,
  omniDuplicates,
} from '../src/weapon-mounts.js';

const arsenal = JSON.parse(
  readFileSync(new URL('../dataset/arsenal.json', import.meta.url), 'utf8'),
) as ArsenalDataset;
const row = (name: string) => arsenal.attachments.find((a) => a.name === name)!;

describe('Universal mount by the catalog («Дополнения к оружию»)', () => {
  it('row 8 states the points, the limit of 4 and the 2 ОД swap', () => {
    const m = row(UNIVERSAL_MOUNT);
    expect(m.source.row).toBe(8);
    expect(m.effect).toContain('под стволом, по бокам и сверху ствольной коробки');
    expect(m.effect).toContain(`не более ${MAX_MOUNTS} креплений`);
    expect(m.effect).toContain(`занимает ${MODULE_SWAP_OD} ОД`);
  });
  it('catalog alone: top «Прицелы», bottom «Подствольные модули», sides none named', () => {
    const cat = (p: string) =>
      arsenal.attachments
        .filter((a) => catalogMountPointsOf(a).includes(p as never))
        .map((a) => a.name);
    expect(cat('left')).toEqual([]);
    expect(cat('right')).toEqual([]);
    expect(cat('bottom')).not.toContain('ЛЦУ');
  });
  it('with the author addition: ЛЦУ also bottom, left, right; no other side module', () => {
    expect(mountPointsOf(row('ЛЦУ'))).toEqual(['top', 'bottom', 'left', 'right']);
    const by = (p: string) =>
      arsenal.attachments.filter((a) => mountPointsOf(a).includes(p as never)).map((a) => a.name);
    expect(by('top')).toEqual([
      'ЛЦУ',
      'Ночной прицел',
      'Инфра-прицел',
      'Оптический прицел',
      'Омни-прицел',
      'Предсказатель движений',
      'Прицел следопыт',
      'Вид-передатчик',
    ]);
    expect(by('bottom')).toEqual([
      'ЛЦУ',
      'Подствольный гранатомёт',
      'Подствольный одиночный выстрел',
      'Подствольное оружие',
      'Сошки или тренога',
      'Тактическая рукоять',
      'Штык-нож',
    ]);
    expect(by('left')).toEqual(['ЛЦУ']);
    expect(by('right')).toEqual(['ЛЦУ']);
  });
  it('rows not marked «модуль» are not universal (Калиматорный, Баллистический, Глушитель)', () => {
    for (const name of ['Калиматорный прицел', 'Баллистический вычислитель', 'Глушитель'])
      expect(mountPointsOf(row(name))).toEqual([]);
  });
});

describe('«Омни-прицел» and its duplicates', () => {
  it('row 37 names every included attachment; each exists in the catalog', () => {
    const omni = row(OMNI_SIGHT);
    expect(omni.source.row).toBe(37);
    for (const x of OMNI_INCLUDES) {
      expect(omni.effect).toContain(x.phrase);
      expect(row(x.name)).toBeTruthy();
    }
  });
  it('duplicates are found in either order; unrelated attachments are not', () => {
    expect(omniDuplicates(['ЛЦУ', OMNI_SIGHT, 'Тактическая рукоять'])).toEqual(['ЛЦУ']);
    expect(omniDuplicates([OMNI_SIGHT, 'Инфра-прицел', 'Предсказатель движений'])).toEqual([]);
    expect(omniDuplicates(['ЛЦУ', 'Оптический прицел'])).toEqual([]);
  });
});
