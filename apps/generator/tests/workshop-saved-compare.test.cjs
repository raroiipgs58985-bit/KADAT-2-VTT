// Оружейная: сравнение двух сохранённых сборок бок о бок на настоящей странице. Пустая
// Оружейная, одна сборка, две разные сборки, совпадающий выбор; просмотр не меняет ни
// сохранённое, ни текущий черновик мастерской.
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers.cjs");
const KEY = "kadat.workshop.v1";
const saved = [
  { name: "Лазган базовый", ref: "Лаз:Лазган", mods: [] },
  {
    name: "Лазган компактный",
    ref: "Лаз:Лазган",
    mods: ["Компактная версия", "Ночной прицел"],
    quality: "Хорошее",
  },
  {
    name: "Меч с зубьями",
    ref: "ХТХ и примитив:Цепной меч",
    mods: ["Сверхпрочные зубья"],
  },
];

(async () => {
  // Empty and a single build: a plain statement, no table.
  const empty = await loadApp();
  await empty.click('[data-registry-mode="workshop"]');
  assert.match(
    empty.$(".ws-compare").textContent,
    /Для сравнения нужны две сохранённые сборки\./,
  );
  assert.equal(empty.$(".ws-compare-table"), null);
  const one = await loadApp({ [KEY]: JSON.stringify({ saved: [saved[0]] }) });
  await one.click('[data-registry-mode="workshop"]');
  assert.match(one.$(".ws-compare").textContent, /пока одна/);
  assert.equal(one.$(".ws-compare-table"), null);

  const stored = JSON.stringify({ saved });
  const { w, $, click, fill, errors } = await loadApp({ [KEY]: stored });
  assert.deepEqual(errors, []);
  await click('[data-registry-mode="workshop"]');
  // A draft in progress, to check that the comparison leaves it alone.
  await fill("#ws-query", "Болтер");
  await click('[data-ws-base="Болт:Болтер"]');
  await fill('input[data-ws-mod="Микро"]', true);
  const draftSummary = $("#workshop-summary").innerHTML;
  const draftStage = $("#workshop-stage").innerHTML;
  const armory = JSON.stringify(w.KadatWorkshopArmory());

  const rows = () =>
    Object.fromEntries(
      [...$(".ws-compare-table tbody").rows].map((r) => [
        r.cells[0].textContent,
        [...r.cells].slice(1).map((c) => c.textContent),
      ]),
    );
  // Default: A = 1, B = 2 — the same weapon, different modules and quality.
  assert.equal($("#ws-cmp-a").value, "0");
  assert.equal($("#ws-cmp-b").value, "1");
  let r = rows();
  const head = [
    ...w.document.querySelectorAll(".ws-compare-table thead th"),
  ].map((th) => th.textContent);
  assert.deepEqual(head, [
    "Характеристика",
    "A · Лазган базовый",
    "B · Лазган компактный",
    "B − A",
  ]);
  assert.deepEqual(r["Оружие"], ["Лазган", "Лазган", ""]);
  assert.deepEqual(r["Качество"], ["Обычное", "Хорошее", "≠"]);
  // Numbers from the same W.build: B − A only between numbers.
  const W = w.KadatWorkshop;
  const lasgun = W.weaponById("Лаз:Лазган");
  const a = W.build(lasgun, [], null, "Обычное", null).weapon;
  const b = W.build(
    lasgun,
    ["Компактная версия", "Ночной прицел"],
    null,
    "Хорошее",
    null,
  ).weapon;
  const fmt = (v) => String(v).replace(".", ",").replace("-", "−");
  const signed = (d) => (d > 0 ? `+${fmt(d)}` : fmt(d));
  assert.deepEqual(r["Дальность, м"], [
    fmt(a.range.meters),
    fmt(b.range.meters),
    signed(b.range.meters - a.range.meters),
  ]);
  assert.deepEqual(r["Магазин"], [
    fmt(a.magazine),
    fmt(b.magazine),
    signed(b.magazine - a.magazine),
  ]);
  assert.deepEqual(r["Урон"], [a.damageText, b.damageText, "≠"]);
  // Equal values: shown, but without a difference mark.
  assert.equal(r["ББ"][2], "");
  assert(
    $(".ws-compare-table tbody tr.is-same") &&
      $(".ws-compare-table tbody tr.is-diff"),
  );
  const sets = $(".ws-compare").textContent;
  assert.match(sets, /Только B: Компактная версия, Ночной прицел/);

  // Another weapon as B: names, numeric ББ difference, modules apart.
  await fill("#ws-cmp-b", "2");
  r = rows();
  assert.deepEqual(r["Оружие"], ["Лазган", "Цепной меч", "≠"]);
  const sword = W.build(
    W.weaponById("ХТХ и примитив:Цепной меч"),
    ["Сверхпрочные зубья"],
    null,
    "Обычное",
    null,
  ).weapon;
  assert.deepEqual(r["ББ"], [
    fmt(a.penetration),
    fmt(sword.penetration),
    signed(sword.penetration - a.penetration),
  ]);
  assert.match($(".ws-compare").textContent, /Только B: Сверхпрочные зубья/);

  // The same build on both sides: said so, no table.
  await fill("#ws-cmp-b", "0");
  assert.match(
    $(".ws-compare").textContent,
    /Выбрана одна и та же сборка — сравнивать не с чем/,
  );
  assert.equal($(".ws-compare-table"), null);

  // Nothing changed: storage, the builds for the VTT, the draft in progress.
  assert.equal(w.localStorage.getItem(KEY), stored);
  assert.equal(JSON.stringify(w.KadatWorkshopArmory()), armory);
  assert.equal($("#workshop-summary").innerHTML, draftSummary);
  assert.equal($("#workshop-stage").innerHTML, draftStage);
  assert($('input[data-ws-mod="Микро"]').checked, "draft keeps its module");
  assert.deepEqual(errors, []);
  console.log(
    "Workshop saved compare: empty, one, two builds, other weapon, same pick, nothing changed OK",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
