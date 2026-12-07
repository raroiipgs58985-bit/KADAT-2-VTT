// Мастерская: «Модуль одного выстрела» (Арсенал, «Дополнения к оружию», строка 53; решение
// автора 215): в ХтХ-оружие встраивается болт- или стаб-пистолет; профиль модуля 1/-/-,
// магазин 1, перезарядка 2 ОД; масса модуля 1 кг. Выбор сохраняется, открывается снова и
// передаётся в VTT (`oneShotPistol`). F45 «Подствольное оружие» не меняется.
const assert = require('node:assert/strict');
const { loadApp } = require('./helpers.cjs');
const KEY = 'kadat.workshop.v1';

(async () => {
  const { w, $, click, fill, errors } = await loadApp();
  const document = () => w.document;
  await click('[data-registry-mode="workshop"]');
  const open = async (id) => {
    await fill('#ws-query', '');
    await click(`[data-ws-base="${id}"]`);
  };
  const mod = 'input[data-ws-mod="Модуль одного выстрела"]';
  const field = (profile, name) =>
    [...profile.querySelectorAll('div')]
      .find((d) => d.querySelector('dt').textContent === name)
      .querySelector('dd').textContent;
  const profiles = () => [...document().querySelectorAll('.workshop-profile')];

  await open('ХТХ и примитив:Цепной меч');
  assert.equal($('#ws-one-shot'), null, 'no choice without the attachment');
  assert.equal(field(profiles()[0], 'Масса'), '3 кг');
  await fill(mod, true);
  assert.equal(field(profiles()[0], 'Масса'), '4 кг', 'module 1 kg');
  const groups = [...$('#ws-one-shot').querySelectorAll('optgroup')].map((g) => g.label);
  assert.deepEqual(groups, ['Болт-пистолеты', 'Стаб-пистолеты']);
  const options = [...$('#ws-one-shot').querySelectorAll('option')].map((o) => o.value);
  assert.ok(options.includes('Болт:Болт-пистолет'));
  assert.ok(options.includes('Стаб и РПУ:Стаб-пистолет'));
  assert.ok(!options.includes('Лаз:Лазпистолет'), 'no las pistols');
  assert.equal(profiles().length, 1, 'no module profile before the choice');

  await fill('#ws-one-shot', 'Болт:Болт-пистолет');
  assert.equal(profiles().length, 2, 'module profile');
  assert.match(
    document().querySelector('#workshop-summary').textContent,
    /Модуль одного выстрела: Болт-пистолет/,
  );
  const os = profiles()[1];
  assert.equal(field(os, 'Магазин'), '1');
  assert.match(field(os, 'Перезарядка'), /2 ОД/);
  assert.equal(field(profiles()[0], 'Масса'), '4 кг', 'the pistol mass is not added');

  await fill('#ws-name', 'Меч с модулем');
  await click('#ws-save');
  const stored = JSON.parse(w.localStorage.getItem(KEY));
  assert.equal(stored.saved.at(-1).oneShotPistol, 'Болт:Болт-пистолет');
  assert.match($('#workshop-saved').textContent, /модуль: Болт-пистолет/);
  assert.equal(w.KadatWorkshopArmory().at(-1).oneShotPistol, 'Болт:Болт-пистолет');

  // Reopen: the choice comes back.
  await open('Болт:Болтер');
  await click(`[data-ws-edit="${stored.saved.length - 1}"]`);
  assert.equal($('#ws-one-shot').value, 'Болт:Болт-пистолет');

  // Without the attachment the pistol is not saved.
  await fill(mod, false);
  assert.equal($('#ws-one-shot'), null);
  await fill('#ws-name', 'Меч без модуля');
  await click('#ws-save');
  assert.equal('oneShotPistol' in JSON.parse(w.localStorage.getItem(KEY)).saved.at(-1), false);

  // Ranged weapons do not take the module (row 53: ХтХ).
  await open('Лаз:Лазган');
  assert.equal($(mod), null);
  assert.deepEqual(errors, []);
  console.log('Workshop one-shot module: candidates, profile, mass, save/edit, export OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
