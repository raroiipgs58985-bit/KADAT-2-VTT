// Мастерская: точки «Универсального крепления» (Арсенал, строка 8) и дубликаты «Омни-прицела»
// (строка 37) на настоящей странице. Обе последовательности, возврат вариантов, одно место на
// точку, лимит, ЛЦУ на низе и боках (решение автора), справка 2 ОД, старая сборка и сохранение.
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers.cjs");
const KEY = "kadat.workshop.v1";

(async () => {
  const legacy = [
    {
      name: "Старый лазган",
      ref: "Лаз:Лазган",
      mods: ["Микро", "Ночной прицел"],
    },
    {
      name: "Старый омни",
      ref: "Лаз:Лазган",
      mods: ["Омни-прицел", "ЛЦУ", "Тактическая рукоять"],
    },
  ];
  const stored = JSON.stringify({ saved: legacy });
  const { w, $, click, fill, errors } = await loadApp({ [KEY]: stored });
  const all = (sel) => [...w.document.querySelectorAll(sel)];
  const options = (p) =>
    all(`select[data-ws-mount="${p}"] option`)
      .map((o) => o.value)
      .filter(Boolean);
  const plain = () => all("input[data-ws-mod]").map((i) => i.dataset.wsMod);
  const mount = (p, v) => fill(`select[data-ws-mount="${p}"]`, v);
  await click('[data-registry-mode="workshop"]');

  // Old builds load and export as they were.
  const exported = w.KadatWorkshopArmory();
  assert.deepEqual(
    JSON.parse(JSON.stringify(exported.map((s) => s.mods))),
    legacy.map((s) => s.mods),
  );
  assert(exported.every((s) => !("mounts" in s)));

  await fill("#ws-query", "Лазган");
  await click('[data-ws-base="Лаз:Лазган"]');
  assert.match($(".workshop-mounts legend").textContent, /0 из 4/);
  assert.deepEqual(options("top"), [
    "ЛЦУ",
    "Ночной прицел",
    "Инфра-прицел",
    "Оптический прицел",
    "Омни-прицел",
    "Предсказатель движений",
    "Прицел следопыт",
    "Вид-передатчик",
  ]);
  assert.deepEqual(options("bottom"), [
    "ЛЦУ",
    "Подствольный гранатомёт",
    "Подствольное оружие",
    "Сошки или тренога",
    "Тактическая рукоять",
    "Штык-нож",
  ]);
  // Sides: only ЛЦУ (author's addition), nothing else invented.
  for (const p of ["left", "right"]) {
    assert(!$(`select[data-ws-mount="${p}"]`).disabled, p);
    assert.deepEqual(options(p), ["ЛЦУ"]);
  }
  assert.match(
    $(".workshop-mounts").textContent,
    /Сбоку — только ЛЦУ \(решение автора\)/,
  );

  // ЛЦУ on the left: one point at a time, gone from the other points; moving it is a choice.
  await mount("left", "ЛЦУ");
  assert.equal($('select[data-ws-mount="left"]').value, "ЛЦУ");
  for (const p of ["top", "bottom", "right"])
    assert(!options(p).includes("ЛЦУ"), `${p}: ЛЦУ already on the left`);
  assert(!plain().includes("ЛЦУ"), "a mounted module is not in the plain list");
  await mount("left", "");
  await mount("right", "ЛЦУ");
  assert(!options("left").includes("ЛЦУ") && !options("top").includes("ЛЦУ"));
  await mount("right", "");
  for (const p of ["top", "bottom", "left", "right"])
    assert(options(p).includes("ЛЦУ"), `${p}: ЛЦУ back`);
  assert.match(
    $(".workshop-mounts").textContent,
    /замена модуля на установленном креплении — 2 ОД/,
  );
  // The mount itself is given by the points, not by the plain list.
  assert(!plain().includes("Универсальное крепление"));
  assert(plain().includes("Калиматорный прицел"));

  // ЛЦУ on the right first: omni on top is blocked with the reason, nothing removed silently.
  await mount("right", "ЛЦУ");
  const blocked = $('select[data-ws-mount="top"] option[value="Омни-прицел"]');
  assert(blocked.disabled);
  assert.match(blocked.textContent, /сначала снимите: ЛЦУ/);
  assert($('input[data-ws-mod="Омни-прицел"]').disabled);
  await mount("top", "Омни-прицел"); // forced attempt: refused with a notice
  assert.equal($('select[data-ws-mount="top"]').value, "");
  assert.equal($('select[data-ws-mount="right"]').value, "ЛЦУ");
  await mount("right", "");

  // Order 1: omni first — duplicates vanish everywhere, unrelated stay.
  await mount("top", "Омни-прицел");
  assert.match($(".workshop-mounts legend").textContent, /1 из 4/);
  assert.match($(".ws-change").textContent, /Верх: установлено Омни-прицел/);
  assert.deepEqual(options("top"), [
    "Инфра-прицел",
    "Омни-прицел",
    "Предсказатель движений",
    "Прицел следопыт",
  ]);
  for (const d of [
    "ЛЦУ",
    "Оптический прицел",
    "Ночной прицел",
    "Баллистический вычислитель",
    "Вид-передатчик",
  ])
    for (const p of ["bottom", "left", "right"])
      assert(!plain().includes(d) && !options(p).includes(d), `${p}: ${d}`);
  for (const p of ["left", "right"]) {
    assert($(`select[data-ws-mount="${p}"]`).disabled, `${p}: nothing left`);
    assert.match(
      $(`select[data-ws-mount="${p}"]`).parentElement.textContent,
      /Подходящих модулей сейчас нет/,
    );
  }
  assert(plain().includes("Калиматорный прицел"), "unrelated optics stay");
  assert(options("bottom").includes("Тактическая рукоять"));
  assert(!plain().includes("Омни-прицел"), "a mounted module is not repeated");
  // The calculation sees the mount and the module (their notes are in the summary).
  assert.match($("#workshop-summary").textContent, /Омни-прицел/);

  // Removing omni brings the options back.
  await mount("top", "");
  assert.match($(".ws-change").textContent, /Верх: снято Омни-прицел/);
  assert.deepEqual(options("top").length, 8);
  for (const p of ["bottom", "left", "right"])
    assert(options(p).includes("ЛЦУ"), `${p}: ЛЦУ back after omni`);
  assert(plain().includes("Ночной прицел"));

  // Order 2: ЛЦУ first — omni is offered but disabled with the reason; no silent removal.
  await mount("top", "ЛЦУ");
  await fill('input[data-ws-mod="Ночной прицел"]', true);
  assert.match($(".workshop-mounts legend").textContent, /1 из 4/);
  const omniTop = $('select[data-ws-mount="top"] option[value="Омни-прицел"]');
  // On the top point ЛЦУ itself is being replaced, so only the other blocker counts.
  assert(omniTop.disabled);
  assert.match(
    omniTop.textContent,
    /сначала снимите: Ночной прицел/,
  );
  // The plain list (as before this stage) also offers omni: disabled with both blockers.
  const omniPlain = $('input[data-ws-mod="Омни-прицел"]');
  assert(omniPlain.disabled);
  assert.match(
    omniPlain.parentElement.textContent,
    /Сначала снимите: Ночной прицел, ЛЦУ/,
  );
  await fill('input[data-ws-mod="Ночной прицел"]', false);
  // ЛЦУ on top: swapping to omni is a replacement, allowed, and reported with 2 ОД.
  assert(
    !$('select[data-ws-mount="top"] option[value="Омни-прицел"]').disabled,
  );
  await mount("top", "Омни-прицел");
  assert.match(
    $(".ws-change").textContent,
    /Верх: ЛЦУ → Омни-прицел \(замена модуля — 2 ОД\)/,
  );
  await mount("top", "");

  // One module per point, no module on two points, at most 4 mounts.
  await mount("bottom", "Штык-нож");
  await mount("top", "Инфра-прицел");
  assert.equal($('select[data-ws-mount="bottom"]').value, "Штык-нож");
  assert.equal($('select[data-ws-mount="top"]').value, "Инфра-прицел");
  assert.match($(".workshop-mounts legend").textContent, /2 из 4/);
  assert(all("select[data-ws-mount]").length === 4);
  assert(
    all("select[data-ws-mount]").every((s) => !s.multiple),
    "one module per point",
  );

  // Save keeps the full list for the engine and the points; edit restores them.
  await fill("#ws-name", "Лазган на креплениях");
  await click("#ws-save");
  const saved = JSON.parse(w.localStorage.getItem(KEY)).saved.at(-1);
  assert.deepEqual(saved.mounts, { top: "Инфра-прицел", bottom: "Штык-нож" });
  assert.deepEqual(saved.mods, [
    "Универсальное крепление",
    "Инфра-прицел",
    "Штык-нож",
  ]);
  assert.deepEqual(
    JSON.parse(JSON.stringify(w.KadatWorkshopArmory().at(-1).mounts)),
    saved.mounts,
  );
  assert.match(
    $("#workshop-saved").textContent,
    /Верх: Инфра-прицел, Низ: Штык-нож/,
  );
  const idx = JSON.parse(w.localStorage.getItem(KEY)).saved.length - 1;
  await click(`[data-ws-edit="${idx}"]`);
  assert.equal($('select[data-ws-mount="top"]').value, "Инфра-прицел");
  assert.equal($('select[data-ws-mount="bottom"]').value, "Штык-нож");
  assert(!plain().includes("Универсальное крепление"));

  // Old conflicting build (Омни + ЛЦУ as plain modules): loads intact, conflict shown,
  // save blocked until the duplicate is removed by hand.
  await click('[data-ws-edit="1"]');
  assert(plain().includes("ЛЦУ") && plain().includes("Омни-прицел"));
  assert($('input[data-ws-mod="ЛЦУ"]').checked);
  assert.match(
    $(".ws-omni-conflict").textContent,
    /Омни-прицел уже включает:.*ЛЦУ \(дополнения\) — снимите вручную/s,
  );
  assert($("#ws-save").disabled);
  await click('[data-ws-drop="ЛЦУ"]');
  assert.equal($(".ws-omni-conflict"), null);
  assert(!$("#ws-save").disabled);
  assert(!plain().includes("ЛЦУ"), "omni installed: ЛЦУ is no longer offered");
  assert($('input[data-ws-mod="Тактическая рукоять"]').checked);

  assert.deepEqual(errors, []);
  console.log(
    "Workshop mounts: points by catalog, omni first/duplicate first, options restored, one per point, 2 ОД note, old builds, save/edit OK",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
