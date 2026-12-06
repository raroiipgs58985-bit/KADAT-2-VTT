// Мастерская: «Подствольное оружие» (Арсенал, «Дополнения к оружию», строка 45; решение
// автора 2026-12-06): под стволом пистолет (можно полноразмерный) или ОС с «Компактной
// версией»; второй профиль, масса «1+масса оружия»; сохранение, повторное открытие и
// передача в VTT. «Подствольный гранатомёт» (строка 43) не меняется.
const assert = require('node:assert/strict');
const { loadApp } = require('./helpers.cjs');
const KEY = 'kadat.workshop.v1';

(async () => {
  const { w, $, click, fill, errors } = await loadApp();
  await click('[data-registry-mode="workshop"]');
  const open = async (id) => {
    await fill('#ws-query', '');
    await click(`[data-ws-base="${id}"]`);
  };
  const mod = 'input[data-ws-mod="Подствольное оружие"]';
  const mass = () =>
    [...document().querySelectorAll('.workshop-profile div')]
      .find((d) => d.querySelector('dt').textContent === 'Масса')
      .querySelector('dd').textContent;
  const document = () => w.document;

  await open('Лаз:Лазган');
  assert.equal($('#ws-under-ref'), null, 'no choice without the attachment');
  await fill(mod, true);
  // Candidates: pistols and ОС only.
  const groups = [...$('#ws-under-ref').querySelectorAll('optgroup')].map((g) => g.label);
  assert.deepEqual(groups, ['Пистолеты (можно полноразмерные)', 'ОС (только компактная версия)']);
  assert.match($('#workshop-summary').textContent, /оружие под стволом не выбрано/);
  assert.equal(mass(), '3 кг');

  // A full-size ОС is refused: no save.
  await fill('#ws-under-ref', 'Стаб и РПУ:Помповый дробовик');
  assert.match($('#ws-under-problem').textContent, /только с «Компактная версия»/);
  assert.equal($('#ws-save').disabled, true);
  // With «Компактная версия»: the second profile, mass 3 + 1 + 2.5.
  await fill('#ws-under-compact', true);
  assert.equal($('#ws-under-problem'), null);
  assert.equal($('#ws-save').disabled, false);
  assert.equal(mass(), '6.5 кг');
  const profiles = document().querySelectorAll('.workshop-profile');
  assert.equal(profiles.length, 2, 'two profiles');
  assert.match(
    [...profiles[1].querySelectorAll('div')].map((d) => d.textContent).join(' '),
    /Магазин6/,
  );

  // A pistol goes full-size. «Автопистолет» weighs 1.5 kg (author, 2026-12-06): 3 + 1 + 1.5,
  // added once, no remainder; its own profile shows 1.5 kg.
  await fill('#ws-under-compact', false);
  await fill('#ws-under-ref', 'Стаб и РПУ:Автопистолет');
  assert.equal($('#ws-under-problem'), null);
  assert.equal(mass(), '5.5 кг');
  assert.doesNotMatch($('#workshop-summary').textContent, /нет массы|Пока не в расчёте/);
  const second = document().querySelectorAll('.workshop-profile')[1];
  assert.match(
    [...second.querySelectorAll('div')].map((d) => d.textContent).join(' '),
    /Масса1\.5 кг/,
  );
  await fill('#ws-under-ref', 'Стаб и РПУ:Стаб-пистолет');
  assert.equal($('#ws-under-problem'), null);
  assert.equal(mass(), '5.5 кг');
  await fill('#ws-name', 'Комби');
  await click('#ws-save');
  const stored = JSON.parse(w.localStorage.getItem(KEY));
  assert.deepEqual(stored.saved.at(-1).underWeapon, { ref: 'Стаб и РПУ:Стаб-пистолет' });
  assert.match($('#workshop-saved').textContent, /под стволом: Стаб-пистолет/);
  assert.deepEqual(JSON.parse(JSON.stringify(w.KadatWorkshopArmory().at(-1).underWeapon)), {
    ref: 'Стаб и РПУ:Стаб-пистолет',
  });
  // Reopen: the choice comes back.
  await open('Болт:Болтер');
  await click(`[data-ws-edit="${stored.saved.length - 1}"]`);
  assert.equal($('#ws-under-ref').value, 'Стаб и РПУ:Стаб-пистолет');
  assert.equal($('#ws-under-compact').checked, false);

  // Without the attachment the weapon under the barrel is not saved.
  await fill(mod, false);
  await fill('#ws-name', 'Без подствольного');
  await click('#ws-save');
  assert.equal('underWeapon' in JSON.parse(w.localStorage.getItem(KEY)).saved.at(-1), false);

  // On the universal mount: «Подствольное оружие» takes the bottom point (the existing check),
  // the choice appears the same way; the point holds one module.
  await open('Лаз:Лазган');
  await fill('select[data-ws-mount="bottom"]', 'Подствольное оружие');
  assert.ok($('#ws-under-ref'), 'choice for the module on the bottom point');
  await fill('select[data-ws-mount="bottom"]', 'Подствольный гранатомёт');
  assert.equal($('#ws-under-ref'), null, 'the bottom point now holds the launcher');
  assert.ok($('#ws-underbarrel'));

  // F43 unchanged: the grenade choice still appears with its own attachment.
  await open('Лаз:Лазган');
  await fill('input[data-ws-mod="Подствольный гранатомёт"]', true);
  assert.ok($('#ws-underbarrel'), 'grenade choice of F43');
  assert.equal($('#ws-under-ref'), null);
  assert.deepEqual(errors, []);
  console.log(
    'Workshop underbarrel weapon: candidates, compact ОС, mass, save/edit, export, F43 OK',
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
