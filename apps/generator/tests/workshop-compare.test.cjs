// Мастерская: сравнение до/после на настоящей странице генератора. Числа берутся из общего
// расчёта (W.build); неизменившиеся значения не показываются, ухудшения видны наравне с
// улучшениями, модуль без числовых изменений так и подписан.
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers.cjs");

(async () => {
  const { w, $, click, fill, errors } = await loadApp();
  assert.deepEqual(errors, []);
  await click('[data-registry-mode="workshop"]');
  await fill("#ws-query", "Лазган");
  const lasgun = w.KadatWorkshop.search("Лазган", 10).find(
    (x) => x.name === "Лазган",
  );
  await click(`[data-ws-base="${lasgun.id}"]`);
  const row = (name) => $(`input[data-ws-mod="${name}"]`).closest("label");
  const preview = (name) => row(name).querySelector(".ws-preview").textContent;

  // Before installing: what the module would change, worse and better alike.
  const compact = preview("Компактная версия");
  assert.match(compact, /^Изменит:/);
  assert.match(compact, /Дальность, м 100 → 67 \(−33\)/);
  assert.match(compact, /Масса, кг 3 → 1,5 \(−1,5\)/);
  assert.match(compact, /Магазин \d+ → \d+ \(−\d+\)/);
  // Damage is text: before → after without an invented numeric difference.
  assert.match(compact, /Урон 1к10\+3 Э → 1к10\+2 Э(?! \()/);
  assert.doesNotMatch(
    compact,
    /ББ|Р\/о|Перезарядка/,
    "unchanged values are not shown",
  );
  const worse = [
    ...row("Компактная версия").querySelectorAll(".ws-delta.is-worse"),
  ].map((e) => e.textContent);
  const better = [
    ...row("Компактная версия").querySelectorAll(".ws-delta.is-better"),
  ].map((e) => e.textContent);
  assert(
    worse.some((t) => t.startsWith("Дальность")) &&
      worse.some((t) => t.startsWith("Магазин")),
  );
  assert(better.some((t) => t.startsWith("Масса")));
  // No numeric change: said so, no invented numbers.
  assert.match(preview("Ночной прицел"), /игровые характеристики не меняются/);

  // Install: «До / После / Разница» in the summary, only changed rows.
  await fill('input[data-ws-mod="Компактная версия"]', true);
  const table = () =>
    [...$("#workshop-summary .ws-change-table tbody").rows].map((r) =>
      [...r.cells].map((c) => c.textContent),
    );
  assert.match(
    $("#workshop-summary .ws-change h4").textContent,
    /Установлено: Компактная версия/,
  );
  const installed = table();
  assert.deepEqual(
    installed.find((r) => r[0] === "Дальность, м"),
    ["Дальность, м", "100", "67", "−33"],
  );
  assert.deepEqual(
    installed.find((r) => r[0] === "Масса, кг"),
    ["Масса, кг", "3", "1,5", "−1,5"],
  );
  assert.deepEqual(
    installed.find((r) => r[0] === "Урон"),
    ["Урон", "1к10+3 Э", "1к10+2 Э", "—"],
  );
  assert(!installed.some((r) => r[0] === "ББ"));
  // An installed module previews its removal.
  assert.match(
    preview("Компактная версия"),
    /^Снятие: .*Дальность, м 67 → 100 \(\+33\)/,
  );

  // Remove: the reverse change.
  await fill('input[data-ws-mod="Компактная версия"]', false);
  assert.match(
    $("#workshop-summary .ws-change h4").textContent,
    /Снято: Компактная версия/,
  );
  assert.deepEqual(
    table().find((r) => r[0] === "Дальность, м"),
    ["Дальность, м", "67", "100", "+33"],
  );

  // A module without numeric effects: no table, a plain statement.
  await fill('input[data-ws-mod="Ночной прицел"]', true);
  assert.equal($("#workshop-summary .ws-change-table"), null);
  assert.match(
    $("#workshop-summary .ws-change").textContent,
    /Игровые характеристики не изменились/,
  );

  // Another base clears the comparison.
  await click(`[data-ws-base="${lasgun.id}"]`);
  assert.equal($("#workshop-summary .ws-change"), null);

  // A change of pattern or cartridge clears the table (its «До» is stale); the preview of the
  // modules is then counted with the new pattern / cartridge by the same W.build.
  const W = w.KadatWorkshop;
  const kg = (b) => String(b.weapon.mass.kg).replace(".", ",");
  for (const [select, value] of [
    ["#ws-pattern", "Лаз:Люций"],
    ["#ws-cartridge", "Лаз:Вспышка"],
    ["#ws-quality", "Хорошее"],
  ]) {
    await fill('input[data-ws-mod="Компактная версия"]', true);
    assert($("#workshop-summary .ws-change"), `table before ${select}`);
    await fill(select, value);
    assert.equal(
      $("#workshop-summary .ws-change"),
      null,
      `${select} clears the table`,
    );
    const pattern = $("#ws-pattern").value || null,
      quality = $("#ws-quality").value,
      cartridge = $("#ws-cartridge").value || null;
    const withMod = W.build(
      lasgun,
      ["Компактная версия"],
      pattern,
      quality,
      cartridge,
    );
    const without = W.build(lasgun, [], pattern, quality, cartridge);
    assert.notEqual(withMod.weapon.mass.kg, without.weapon.mass.kg);
    assert(
      preview("Компактная версия").includes(
        `Масса, кг ${kg(withMod)} → ${kg(without)}`,
      ),
      `${select}: removal preview counted with the new build`,
    );
    await fill('input[data-ws-mod="Компактная версия"]', false);
  }

  // Second weapon of another sheet: chainsword, «Сверхпрочные зубья» (ББ, урон, свойство).
  await fill("#ws-query", "Цепной меч");
  const chainsword = W.search("Цепной меч", 10).find(
    (x) => x.name === "Цепной меч",
  );
  await click(`[data-ws-base="${chainsword.id}"]`);
  const teeth = preview("Сверхпрочные зубья");
  assert.match(teeth, /ББ 2 → 4 \(\+2\)/);
  assert.match(teeth, /Урон 1к10\+5 Р → 1к10\+6 Р/);
  assert.match(teeth, /\+ Бритвенно острое/);
  assert.doesNotMatch(teeth, /Масса|Дальность|Магазин/);
  await fill('input[data-ws-mod="Сверхпрочные зубья"]', true);
  assert.deepEqual(
    table().find((r) => r[0] === "ББ"),
    ["ББ", "2", "4", "+2"],
  );
  assert.match(
    $("#workshop-summary .ws-change").textContent,
    /Добавлено: Бритвенно острое/,
  );
  await fill('input[data-ws-mod="Сверхпрочные зубья"]', false);
  assert.deepEqual(
    table().find((r) => r[0] === "ББ"),
    ["ББ", "4", "2", "−2"],
  );
  assert.match(
    $("#workshop-summary .ws-change").textContent,
    /Убрано: Бритвенно острое/,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Workshop compare: preview, install/remove before/after, worse and better, no-change module, pattern/cartridge/quality reset, chainsword OK",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
