// Мастерская: таблица режимов мощности на настоящей странице генератора. Строки — из общего
// расчёта VTT (powerModes/applyPowerMode); паттерн меняет режимы по-своему; у предмета без
// режимов таблицы нет; пробелы канона перечислены, а не заполнены.
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers.cjs");

(async () => {
  const { $, click, fill, errors } = await loadApp();
  assert.deepEqual(errors, []);
  await click('[data-registry-mode="workshop"]');
  const open = async (id) => {
    await fill("#ws-query", "");
    await click(`[data-ws-base="${id}"]`);
  };
  const power = () => $("#workshop-summary .ws-power");
  const rows = () =>
    [...power().querySelectorAll(".ws-power-table tbody tr")].map((r) =>
      [...r.cells].map((c) => c.textContent.trim()),
    );
  const heads = () =>
    [...power().querySelectorAll(".ws-power-table thead th")].map((c) =>
      c.textContent.trim(),
    );

  // Lasgun: РМ (Свойства оружия, строка 70), three modes; р/о does not change — no column.
  await open("Лаз:Лазган");
  assert(power(), "table shown for the lasgun");
  assert(!heads().includes("Р/о"));
  assert.deepEqual(
    rows().map((r) => r[0]),
    ["Штатный", "Усиленный", "Максимальный"],
  );
  assert.match(rows()[2].join(" "), /200 м.*1к10\+5 Э.*×4/);
  assert.match(power().textContent, /Свойства оружия, строка 70/);
  assert.equal(power().querySelector(".ws-power-gaps"), null);

  // Pattern «Люций» (Лаз, строка 36): only the maximal mode; the bare one is named.
  await fill("#ws-pattern", "Лаз:Люций");
  assert.match(
    power().querySelector(".ws-power-base").textContent,
    /Штатный ×1, Усиленный ×2, Максимальный ×4/,
  );
  assert.match(power().textContent, /Лаз, строка 36/);
  // The only mode is compared with the profile without a mode (reference row).
  assert.deepEqual(
    rows().map((r) => r[0]),
    ["Профиль (сравнение)", "Максимальный"],
  );
  assert.match(rows()[0].join(" "), /100 м.*1к10\+5 Э/);
  assert.match(rows()[1].join(" "), /200 м.*1к10\+7 Э/);

  // Pattern «Триплекс-Фолл» (строка 39): a different change — р/о and range now differ.
  await fill("#ws-pattern", "Лаз:Триплекс-Фолл");
  assert(heads().includes("Р/о"));
  assert.match(rows()[1].join(" "), /250 м.*1\/-\/-/);
  // Traits gained/lost by mode are listed under the table, keeping the numbers on one line.
  assert.match(
    power().querySelector(".ws-power-traits").textContent,
    /Усиленный: \+Точное.*Максимальный: .*\+Разящее/s,
  );

  // Hot-shot: no invented cell; the open question is listed with the rows of the source.
  await open("Лаз:Хот-шот лазган");
  const gaps = power().querySelector(".ws-power-gaps").textContent;
  assert.match(gaps, /отдельной ячейки нет/);
  assert.match(gaps, /строка 59.*строка 58.*строка 56/s);

  // Plasma gun: the third of a charge is shown as a fraction.
  await open("Плазма:Плазмоган");
  assert.match(rows()[0].join(" "), /×1\/3/);

  // Плазменный инжектор: the item profile (Плазма, строка 15) wins — max р/о 1/2/-.
  await open("Плазма:Плазменный инжектор");
  assert.match(rows()[2].join(" "), /^Максимальный.*1\/2\/-/);
  assert.match(
    power().querySelector(".ws-power-note").textContent,
    /Плазма, строка 15.*важнее общего правила/,
  );
  assert.doesNotMatch(
    power().querySelector(".ws-power-gaps")?.textContent ?? "",
    /РМП \(Макс/,
  );
  await open("Плазма:Плазмоган");
  assert.match(rows()[2].join(" "), /^Максимальный.*1\/-\/-/);
  assert.equal(power().querySelector(".ws-power-note"), null);

  // «Маг-ускорение» (Дополнения к оружию, строки 18–19): before / installed / removed.
  const mag = 'input[data-ws-mod="Маг-ускорение"]';
  const card = () => $(mag).closest("label").textContent;
  await open("Стаб и РПУ:Автоган");
  assert.equal(
    power(),
    null,
    "the bare autogun has no modes (no РМ by analogy)",
  );
  assert.match(card(), /редкость 2 · 1 кг.*Батарея \(5\)/s);
  await fill(mag, true);
  assert.deepEqual(
    rows().map((r) => r[0]),
    ["Выкл.", "Мин", "Средний", "Макс"],
  );
  assert.match(rows()[3].join(" "), /300 м.*1к10\+6 У.*4/);
  assert.match(power().textContent, /Дополнения к оружию, строка 18/);
  assert.match(
    power().querySelector(".ws-power-traits").textContent,
    /Макс: .*\+Деструктор \(1\).*\+Перезарядка/s,
  );
  assert.match($("#workshop-summary .ws-change").textContent, /Батарея \(5\)/);
  await fill(mag, false);
  assert.equal(power(), null);

  await open("Стаб и РПУ:Тяжелый стаббер");
  assert.match(
    card(),
    /редкость 3 · 1\/3 массы оружия(?! кг).*Батарея \(3\), Режим огня короткой -1/s,
  );
  await fill(mag, true);
  assert.deepEqual(
    rows().map((r) => r[0]),
    ["Выкл.", "Штатный", "Перегрузка"],
  );
  assert.match(rows()[2].join(" "), /1\/-\/-.*1к10\+14 У.*11/);
  assert.match(
    power().querySelector(".ws-power-note").textContent,
    /строка 19\): «Батарея \(3\), Режим огня короткой -1 и длинной очереди -5 до минимума 2»/,
  );
  // The constant effect is in the final profile, with the exact difference.
  const change = $("#workshop-summary .ws-change").textContent;
  assert.match(change, /Р\/о короткая\s*3\s*2\s*−1/);
  assert.match(change, /Р\/о длинная\s*10\s*5\s*−5/);
  await fill(mag, false);
  assert.equal(power(), null);

  // No power modes: no table at all.
  await open("Болт:Болтер");
  assert.equal(power(), null);
  await open("ХТХ и примитив:Цепной меч");
  assert.equal(power(), null);
  assert.deepEqual(errors, []);
  console.log("workshop power modes: ok");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
