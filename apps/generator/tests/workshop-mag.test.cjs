// Мастерская: питание «Маг-ускорения» (решение автора): отдельный источник из батарей лазгана
// и силовых блоков, 12 (П/ОС) / 20 (ТО/СТ) зарядов за выстрел, «Выкл.» без эффектов модуля;
// сохранение, повторное открытие и передача в VTT.
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers.cjs");
const KEY = "kadat.workshop.v1";

(async () => {
  const { w, $, click, fill, errors } = await loadApp();
  await click('[data-registry-mode="workshop"]');
  const open = async (id) => {
    await fill("#ws-query", "");
    await click(`[data-ws-base="${id}"]`);
  };
  const mag = 'input[data-ws-mod="Маг-ускорение"]';
  await open("Стаб и РПУ:Автоган");
  assert.equal(
    $("#ws-mag-source"),
    null,
    "no source control without the module",
  );
  await fill(mag, true);

  // Not connected: modes unavailable in battle, only «Выкл.».
  assert.match(
    $(".ws-mag-missing").textContent,
    /Источник не подключён: режимы ускорителя недоступны, в бою — только «Выкл\.»/,
  );
  assert.match(
    $(".ws-mag").textContent,
    /12 зарядов отдельного источника за выстрел/,
  );
  const opts = [...$("#ws-mag-source").options].map((o) => o.textContent);
  assert.deepEqual(opts.slice(1), [
    "Стандартная (Лаз, строка 56): 60 зарядов — 5 выстр.",
    "Укреплённая (Лаз, строка 55): 60 зарядов — 5 выстр.",
    "Увеличенная (Лаз, строка 57): 90 зарядов — 7 выстр., остаток 6",
    "Батарея Святого Олания (Лаз, строка 60): 40 зарядов — 3 выстр., остаток 4",
    "Одноразовая (Лаз, строка 61): 20 зарядов — 1 выстр., остаток 8",
    "Малый силовой блок (Лаз, строка 58): 240 зарядов — 20 выстр.",
    "Силовой блок (Лаз, строка 59): 2000 зарядов — 166 выстр., остаток 8",
  ]);
  // «Выкл.» row: the build without the module (the bare autogun profile).
  const first = [...$(".ws-power-table tbody tr").cells].map((c) =>
    c.textContent.trim(),
  );
  assert.deepEqual(first, ["Выкл.", "100 м", "1к10+3 У", "1"]);

  await fill("#ws-mag-source", "Лаз:Увеличенная");
  assert.match(
    $(".ws-mag-ready").textContent,
    /Подключено: Увеличенная — 90 зарядов — 7 выстр\., остаток 6/,
  );
  // Save → reopen: the source comes back; export to the VTT carries it.
  await fill("#ws-name", "Ускоренный автоган");
  await click("#ws-save");
  const stored = JSON.parse(w.localStorage.getItem(KEY));
  assert.equal(stored.saved.at(-1).magSource, "Лаз:Увеличенная");
  assert.match(
    $("#workshop-saved").textContent,
    /питание ускорителя: Увеличенная/,
  );
  assert.equal(w.KadatWorkshopArmory().at(-1).magSource, "Лаз:Увеличенная");
  await open("Болт:Болтер");
  await click(`[data-ws-edit="${stored.saved.length - 1}"]`);
  assert.equal($("#ws-mag-source").value, "Лаз:Увеличенная");

  // Heavy (ТО/СТ): 20 per shot; «Выкл.» has no constant р/о change.
  await open("Стаб и РПУ:Тяжелый стаббер");
  await fill(mag, true);
  assert.match(
    $(".ws-mag").textContent,
    /20 зарядов отдельного источника за выстрел/,
  );
  await fill("#ws-mag-source", "Лаз:Стандартная");
  assert.match($(".ws-mag-ready").textContent, /60 зарядов — 3 выстр\./);
  const off = [...$(".ws-power-table tbody tr").cells].map((c) =>
    c.textContent.trim(),
  );
  assert.deepEqual(off.slice(0, 2), ["Выкл.", "1/3/10"]);
  // Removing the module drops the source from the build.
  await fill(mag, false);
  assert.equal($("#ws-mag-source"), null);
  await fill("#ws-name", "Без ускорителя");
  await click("#ws-save");
  assert.equal(
    "magSource" in JSON.parse(w.localStorage.getItem(KEY)).saved.at(-1),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Workshop mag power: sources, off row, save/edit, export, heavy OK",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
