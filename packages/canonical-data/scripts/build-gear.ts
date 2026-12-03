// Rebuilds dataset/arsenal-gear.json from the committed source snapshot (reproducible import).
import { readFileSync, writeFileSync } from 'node:fs';
import { importGear, type GearSnapshot } from '../src/gear.js';

const SNAPSHOT = new URL('../sources/arsenal-gear-2026-12-03.json', import.meta.url);
const OUT = new URL('../dataset/arsenal-gear.json', import.meta.url);
const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as GearSnapshot;
const dataset = importGear(snapshot);
writeFileSync(OUT, `${JSON.stringify(dataset, null, 1)}\n`);
const count = (sheet: string) => dataset.items.filter((i) => i.sheet === sheet).length;
console.log(
  `${['Инструменты и снаряжение', 'Химия', 'Аугметика'].map((s) => `${s} ${count(s)}`).join(', ')}, issues ${dataset.issues.length}`,
);
