// Стартовые предметы расы через настоящий вход генератора: Человек A37 — «Вокс-бусина» сверх
// выбора, пять предметов до редкости 1 (низкое качество при допуске, хорошее и лучшее от
// группы), выгрузка в VTT и старый черновик без выбора.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadApp, plain } = require("./helpers.cjs");
const FIXTURE = path.resolve(
  __dirname,
  "../../client/src/game/fixtures/generator-human-a37.json",
);

(async () => {
  const app = await loadApp();
  const { w, $, click, fill, errors, storage } = app;
  assert.deepEqual(errors, []);
  const K = w.KadatStartingKit;
  assert(K, "rules bundle exposes the starting kit");
  await fill("#character-name", "Комплект A37");
  await fill("#race", "human");
  for (const e of [
    ...w.document.querySelectorAll('select[data-choice-kind="race"]'),
  ]) {
    const selector = `select[data-choice="${e.dataset.choice}"][data-index="${e.dataset.index}"]`;
    const option = [...$(selector).options].find((o) => o.value && !o.disabled);
    await fill(selector, option.value);
  }
  await click("#wizard-next");
  assert.match($("#stage-title").textContent, /Специальность/);
  const section = $(".starting-kit");
  assert(section, "kit section on the specialty step");
  assert.match(section.textContent, /A37/);
  assert.match($(".kit-named").textContent, /Вокс-бусина/);
  assert.match(section.textContent, /Выбрано 0 из 5/);

  const id = (name) => K.named(name).item.id;
  const add = async (name) => {
    await fill('input[data-ui="kitSearch"]', name);
    await click(`[data-kit-add="0"][data-kit-id="${id(name)}"]`);
  };
  const quality = async (index, value) =>
    fill(`[data-kit-quality="0:${index}"]`, value);

  // Base rarity 2 under ceiling 1: admitted only in «Низкое» and stays low.
  await add("Генератор помех");
  const lowSelect = $('[data-kit-quality="0:0"]');
  assert.deepEqual(
    [...lowSelect.options].map((o) => o.value),
    ["Низкое"],
  );
  assert.equal(lowSelect.value, "Низкое");
  // Base rarity 1: good and best from the group, no second check of the raised rarity.
  await add("Гравишют");
  await quality(1, "Хорошее");
  await add("Гравишют");
  await quality(2, "Лучшее");
  await add("Вокс-маячок");
  await add("Вокс-маячок");
  assert.match($(".starting-kit").textContent, /Выбрано 5 из 5/);
  assert.equal($(".kit-problems"), null, "no problems for the confirmed cases");
  // The group is full: further picks are refused in the interface.
  await fill('input[data-ui="kitSearch"]', "Вокс-маячок");
  assert($(`[data-kit-add="0"][data-kit-id="${id("Вокс-маячок")}"]`).disabled);
  // Too many good places is shown, not hidden.
  await quality(3, "Хорошее");
  await quality(4, "Хорошее");
  assert.match($(".kit-problems").textContent, /«Хорошее»: 3 при 2/);
  await quality(4, "Обычное");
  await quality(3, "Обычное");
  assert.equal($(".kit-problems"), null);

  // Old draft without the kit (saved before this stage): still loads, nothing picked.
  const saved = storage();
  const key = Object.keys(saved).find((k) =>
    saved[k].includes('"startingKit"'),
  );
  assert(key, "the kit is kept in the saved draft");
  const old = JSON.parse(saved[key]);
  delete old.draft.startingKit;

  await click("#wizard-next");
  const stats = w.KADAT_DATA.stats;
  for (const [i, stat] of stats.entries())
    await fill(`input[data-stat="${stat}"]`, i === 0 ? 20 : 10);
  await click("#wizard-next");
  await click("#wizard-next");
  assert.match($("#stage-title").textContent, /Досье/);
  await click("#wizard-submit");
  assert(!$("#result-view").classList.contains("hidden"), "dossier formed");
  await click("#export-vtt");
  const outbox = JSON.parse(
    w.localStorage.getItem("kadat.generator-outbox.v1"),
  );
  const sent = outbox[0];
  assert.equal(sent.name, "Комплект A37");
  const kit = sent.startingKit;
  assert.equal(kit.source, "Кадат (Персонаж) A37");
  assert.deepEqual(
    kit.named.map((x) => [x.name, x.id, x.rarity]),
    [["Вокс-бусина", id("Вокс-бусина"), -1]],
  );
  assert.deepEqual(
    kit.items.map((x) => [x.name, x.quality, x.rarity, x.finalRarity]),
    [
      ["Генератор помех", "Низкое", 2, 1],
      ["Гравишют", "Хорошее", 1, 2],
      ["Гравишют", "Лучшее", 1, 3],
      ["Вокс-маячок", "Обычное", 0, 0],
      ["Вокс-маячок", "Обычное", 0, 0],
    ],
  );
  assert.deepEqual(kit.problems, []);
  // Contract with the VTT import test: the same kit is read there. Regenerate the fixture
  // from the real outbox with KADAT_WRITE_FIXTURE=1 after an agreed change of the format.
  if (process.env.KADAT_WRITE_FIXTURE === "1")
    fs.writeFileSync(
      FIXTURE,
      `${JSON.stringify({ ...sent, exportedAt: "2026-12-03T00:00:00.000Z" }, null, 2)}\n`,
    );
  const fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  assert.deepEqual(plain(kit), fixture.startingKit);

  const again = await loadApp({ [key]: JSON.stringify(old) });
  assert.deepEqual(again.errors, []);
  await again.click('[data-wizard-go="1"]');
  assert.match(again.$(".starting-kit").textContent, /Выбрано 0 из 5/);
  console.log(
    "Starting kit: A37 vox bead beyond the picks, low admission, good/best upgrade, VTT outbox and old draft OK",
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
