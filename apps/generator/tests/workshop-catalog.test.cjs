// Мастерская: каталог «Базового оружия» без обязательного поиска. Список до ввода, «Все / ХтХ /
// Стрелковое / Метательное» по колонке класса Арсенала, разделы из листов и разделов Арсенала,
// поиск как дополнительный фильтр, пустой результат со сбросом, выбор из списка.
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers.cjs");

(async () => {
  const { w, $, click, fill, errors } = await loadApp();
  const all = (sel) => [...w.document.querySelectorAll(sel)];
  const rows = () => all(".ws-catalog-row").map((b) => b.dataset.wsBase);
  const W = w.KadatWorkshop;
  const list = JSON.parse(JSON.stringify(W.list()));
  await click('[data-registry-mode="workshop"]');

  // Before any input: the whole catalog, in a scrollable box.
  assert.equal($("#ws-query").value, "");
  assert.equal(rows().length, list.length);
  assert($(".ws-catalog-list"), "scroll box");
  assert.match(
    $(".ws-catalog-count").textContent,
    new RegExp(`«Все»: ${list.length}`),
  );

  // Nothing is lost: the top filters cover every weapon exactly once.
  const counts = {};
  for (const cat of ["melee", "ranged", "thrown"]) {
    await click(`[data-ws-cat="${cat}"]`);
    counts[cat] = rows();
  }
  const union = new Set(Object.values(counts).flat());
  assert.equal(union.size, list.length);
  assert.equal(
    Object.values(counts).reduce((n, r) => n + r.length, 0),
    list.length,
  );
  // Classes from the Arsenal column, not from names.
  for (const id of counts.melee)
    assert.equal(W.weaponById(id).weaponClass, "ББ", id);
  for (const id of counts.ranged)
    assert(["П", "ОС", "ТО", "СТ"].includes(W.weaponById(id).weaponClass), id);
  // Hybrid sheet: bows from «ХТХ и примитив» are ranged, by their class.
  assert(
    counts.ranged.some((id) => id.startsWith("ХТХ и примитив:")),
    "bows of the melee sheet are found among ranged",
  );

  // ХтХ → Цепное: exactly the Arsenal section «Цепное оружие…».
  await click('[data-ws-cat="melee"]');
  assert($('[data-ws-cat="melee"]').getAttribute("aria-pressed") === "true");
  const chainKey = [...$("#ws-sub").options].find((o) =>
    o.textContent.startsWith("Цепное"),
  ).value;
  await fill("#ws-sub", chainKey);
  const chain = list
    .filter(
      (x) =>
        x.weaponClass === "ББ" &&
        x.sheet === "ХТХ и примитив" &&
        x.group?.startsWith("Цепное"),
    )
    .map((x) => x.id);
  assert.deepEqual(rows(), chain);
  assert(rows().includes("ХТХ и примитив:Цепной меч"));
  assert(rows().some((id) => /Цепной топор/.test(id)));
  assert.match($(".ws-catalog-count").textContent, /«ХтХ → Цепное»/);
  // ХтХ → Все: back to every melee weapon.
  await fill("#ws-sub", "");
  assert.equal(rows().length, counts.melee.length);

  // Compact row: name, damage and ББ from the Arsenal values.
  const sword = W.weaponById("ХТХ и примитив:Цепной меч");
  const row = $('.ws-catalog-row[data-ws-base="ХТХ и примитив:Цепной меч"]');
  const cells = [...row.children].map((c) => c.textContent);
  assert.match(cells[0], /^Цепной меч/);
  assert.equal(cells[1], sword.damageText);
  assert.equal(cells[2], String(sword.penetration));

  // Ranged → Лаз.
  await click('[data-ws-cat="ranged"]');
  await fill("#ws-sub", "Лаз");
  assert(rows().length > 0 && rows().every((id) => id.startsWith("Лаз:")));

  // Search narrows the current filter; an empty result offers a reset.
  await fill("#ws-query", "лазган");
  assert(
    rows().length > 0 &&
      rows().every((id) => /азган/i.test(W.weaponById(id).name)),
  );
  await fill("#ws-query", "цепной");
  assert.equal(rows().length, 0);
  assert.match(
    $(".ws-catalog-empty").textContent,
    /В «Стрелковое → Лаз» ничего не найдено по запросу «цепной»\./,
  );
  await click("[data-ws-reset-filter]");
  assert.equal($("#ws-query").value, "");
  assert($('[data-ws-cat="all"]').classList.contains("is-active"));
  assert.equal(rows().length, list.length);
  // Search alone, from «Все», still works as before.
  await fill("#ws-query", "цепной меч");
  assert(rows().includes("ХТХ и примитив:Цепной меч"));

  // Pick from the list: the workshop opens it, the row is marked, profile on the right.
  await fill("#ws-query", "");
  await click('[data-ws-cat="melee"]');
  await click('.ws-catalog-row[data-ws-base="ХТХ и примитив:Цепной меч"]');
  assert.match($("#workshop-stage").textContent, /MODIFICATIO\s*Цепной меч/);
  assert(
    $(
      '.ws-catalog-row[data-ws-base="ХТХ и примитив:Цепной меч"]',
    ).classList.contains("is-active"),
  );
  assert.match($("#workshop-summary").textContent, /ИТОГОВЫЙ ПРОФИЛЬ/);
  assert.equal(
    w.document.activeElement,
    $('.ws-catalog-row[data-ws-base="ХТХ и примитив:Цепной меч"]'),
    "keyboard focus stays on the chosen row",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Workshop catalog: list before input, all/melee/ranged/thrown cover all, ХтХ → Цепное, search filter, empty + reset, pick OK",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
