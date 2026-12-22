// Мастерская оружия (решение 194): базовое оружие Арсенала + паттерн + дополнения.
// Расчёт делает общий модуль правил (src/catalogs/arsenal-workshop.js, собирается из
// packages/canonical-data); собранное оружие уходит в VTT вместе с персонажем.
(() => {
  'use strict';
  if (typeof document === 'undefined') return;
  const W = window.KadatWorkshop;
  if (!W) return;
  const U = window.KadatUI;
  const esc = U.escape;
  const KEY = 'kadat-review.kadat.workshop.v1';
  // Profiles of launcher ammunition, retained in the Arsenal and legacy armories.
  const ammunitionBaseIds = new Set([
    'Взрывчатка:Фраг#21',
    'Взрывчатка:Крак#22',
    'Взрывчатка:Флакк',
    'Взрывчатка:Инферно',
    'Взрывчатка:Кассетная ракета',
    'Взрывчатка:Постановщик мин',
    'Взрывчатка:Хим',
    'Взрывчатка:Плазменная#28',
    'Взрывчатка:Фраг (82 мм)',
    'Взрывчатка:Инферно (82 мм)',
    'Взрывчатка:Фраг (120 мм)',
    'Взрывчатка:Инферно (120 мм)',
    'Стаб и РПУ:Фраг (260 мм)',
    'Стаб и РПУ:Мельта (260 мм)',
    'Стаб и РПУ:Осадный (260 мм)',
    'Стаб и РПУ:Инферно (260 мм)',
  ]);
  const state = { query: '', cat: 'all', sub: '', baseId: null, pattern: '', quality: 'Обычное', cartridge: '', underbarrel: '', underRef: '', underCompact: false, oneShotRef: '', magSource: '', mods: [], mounts: {}, name: '', saved: [], editing: null };
  const refs = {};
  const A = W.armour;
  let armourDraft = null;

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (v && Array.isArray(v.saved))
        state.saved = v.saved.filter(
          (s) => s && typeof s.ref === 'string' && Array.isArray(s.mods),
        );
      const draft = v?.armourDraft;
      if (draft && W.qualities.includes(draft.quality) && Array.isArray(draft.modificationIds)) {
        const base = A.build(draft.ref);
        if (base) {
          armourDraft = { ref: base.base.id, quality: draft.quality, modificationIds: [] };
          for (const id of draft.modificationIds) {
            if (id && !armourDraft.modificationIds.includes(id) && !armourModProblem(id, armourResult()))
              armourDraft.modificationIds.push(id);
          }
        }
      }
    } catch {
      /* пустое хранилище — начинаем с нуля */
    }
  }
  function persist(notifyArmory = true) {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        saved: state.saved,
        ...(armourDraft ? { armourDraft } : {}),
      }));
    } catch {
      /* без хранилища список живёт до перезагрузки */
    }
    if (notifyArmory) window.dispatchEvent(new Event('kadat:workshop-changed'));
  }

  function profile(w) {
    const rof = w.rof
      ? [w.rof.single, w.rof.short, w.rof.long].map((x) => x ?? '-').join('/')
      : '—';
    const rows = [
      ['Класс', w.weaponClass],
      ['Дальность', w.range.meters !== null ? `${w.range.meters} м` : w.range.text || '—'],
      ['Р/о', rof],
      ['Урон', w.damageText || '—'],
      ['ББ', w.penetration ?? '—'],
      ['Магазин', w.magazine ?? '—'],
      ['Перезарядка', w.reload?.text ?? '—'],
      ['Масса', w.mass.kg !== null ? `${w.mass.kg} кг` : w.mass.text || '—'],
    ];
    return `<dl class="record-facts workshop-profile">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(String(v))}</dd></div>`).join('')}</dl><div class="tags">${U.tags(w.properties.map((p) => p.raw))}</div>`;
  }
  const effectText = (e) =>
    e.kind === 'bs'
      ? `НС +${e.value}${e.when === 'two-hands' ? ' (обе руки)' : e.when === 'close' ? ' (короткая и оптимальная)' : ''}`
      : e.kind === 'ws'
        ? `ББ-атаки ${e.value > 0 ? '+' : ''}${e.value}`
        : e.kind === 'parry'
          ? `Парирование ${e.value > 0 ? '+' : ''}${e.value}`
          : e.kind === 'ignore-speed'
            ? 'Без штрафа за скорость цели'
            : e.kind === 'ignore-range'
              ? e.fullAimOnly
                ? 'Без штрафа дальности при тщательном прицеливании'
                : 'Без штрафа дальности'
              : e.kind === 'first-jam-ignored'
                ? 'Первая осечка в бою не происходит'
                : e.kind === 'braced'
                  ? 'Закреплено на опоре'
                  : e.kind === 'cover'
                    ? `Щиток: полуукрытие ОБ ${e.ob}`
                    : e.kind === 'ignore-engaged'
                      ? 'Без −20 по цели в ближнем бою'
                      : e.kind === 'hand-guard'
                        ? `ОБ ${e.ob} руки против целевых атак`
                        : e.kind === 'folding-stock'
                          ? `Приклад складывается за СД (сложен: НС ${e.folded})`
                          : ({
                              'engaged-half': '−10 вместо −20 по цели в ближнем бою',
                              'no-jam': 'Без осечек',
                              'overheat-miss': 'Перегрев — только промах',
                              vents: `Аварийные клапаны: ${e.charges} сброса перегрева за бой`,
                              flechettes: `Зубья-флешеты: ${e.uses} раза за бой`,
                              'bio-resonator': 'Био-резонатор: −10 к ЛВ органиков в 5 м',
                              resonator: 'Резонатор: после прицеливания — без ОБ цели',
                              unseen: 'Незримое: цель, не обнаружившая стрелка по Скрытности, уклоняется с −30',
                            }[e.kind] ?? e.kind);

  // Сравнение до/после (только то, что считает общий расчёт W.build): числа — с разницей,
  // текст — как написано, без выдуманных чисел; неизменившееся не показывается.
  const FIELDS = [
    ['Дальность, м', (w) => w.range.meters, (w) => w.range.text, 1],
    ['Р/о одиночный', (w) => w.rof?.single ?? null, null, 1],
    ['Р/о короткая', (w) => w.rof?.short ?? null, null, 1],
    ['Р/о длинная', (w) => w.rof?.long ?? null, null, 1],
    ['Урон', null, (w) => w.damageText, 0],
    ['ББ', (w) => w.penetration, null, 1],
    ['Магазин', (w) => w.magazine, null, 1],
    ['Перезарядка, ОД', (w) => w.reload?.od ?? null, (w) => w.reload?.text ?? '', -1],
    ['Масса, кг', (w) => w.mass.kg, (w) => w.mass.text, -1],
  ];
  const num = (v) => String(Math.round(v * 100) / 100).replace('.', ',').replace('-', '−');
  const listDiff = (a, b) => {
    const left = [...b];
    const removed = [];
    for (const x of a) {
      const i = left.indexOf(x);
      if (i >= 0) left.splice(i, 1);
      else removed.push(x);
    }
    return { added: left, removed };
  };
  /** Differences between two W.build results: rows with a change only. */
  function compare(before, after) {
    const rows = [];
    for (const [label, n, t, better] of FIELDS) {
      const a = n ? n(before.weapon) : null,
        b = n ? n(after.weapon) : null;
      if (typeof a === 'number' && typeof b === 'number') {
        if (a !== b)
          rows.push({ label, before: num(a), after: num(b), diff: b - a, dir: Math.sign(b - a) * better });
        continue;
      }
      const ta = a !== null && a !== undefined ? num(a) : t ? t(before.weapon) || '—' : '—';
      const tb = b !== null && b !== undefined ? num(b) : t ? t(after.weapon) || '—' : '—';
      if (ta !== tb) rows.push({ label, before: ta, after: tb, diff: null, dir: 0 });
    }
    const props = listDiff(
      before.weapon.properties.map((p) => p.raw),
      after.weapon.properties.map((p) => p.raw),
    );
    const combat = listDiff(before.combat.map(effectText), after.combat.map(effectText));
    const open = listDiff(
      before.open.map((o) => `${o.item}: ${o.what}`),
      after.open.map((o) => `${o.item}: ${o.what}`),
    );
    return {
      rows,
      added: [...props.added, ...combat.added],
      removed: [...props.removed, ...combat.removed],
      open: open.added,
      empty:
        !rows.length && !props.added.length && !props.removed.length && !combat.added.length && !combat.removed.length,
    };
  }
  const signed = (d) => (d > 0 ? `+${num(d)}` : num(d));
  const dirClass = (r) => (r.dir > 0 ? ' is-better' : r.dir < 0 ? ' is-worse' : '');
  /** One line under a module: what installing / removing it changes. */
  function previewLine(cmp, removing) {
    const verb = removing ? 'Снятие' : 'Изменит';
    if (cmp.error) return `<small class="ws-preview is-worse">Несовместимо: ${esc(cmp.error)}</small>`;
    const parts = [
      ...cmp.rows.map(
        (r) =>
          `<span class="ws-delta${dirClass(r)}">${esc(r.label)} ${esc(r.before)} → ${esc(r.after)}${r.diff !== null ? ` (${signed(r.diff)})` : ''}</span>`,
      ),
      ...cmp.added.map((x) => `<span class="ws-delta">+ ${esc(x)}</span>`),
      ...cmp.removed.map((x) => `<span class="ws-delta">− ${esc(x)}</span>`),
    ];
    const open = cmp.open.length ? ` <span class="muted">Не в расчёте: ${esc(cmp.open.join('; '))}</span>` : '';
    return `<small class="ws-preview">${verb}: ${parts.length ? parts.join(' · ') : '<span class="muted">игровые характеристики не меняются</span>'}${open}</small>`;
  }
  /** «До / После / Разница» for the last installed or removed module. */
  function changeTable(change) {
    const cmp = change.cmp;
    if (cmp.empty)
      return `<div class="ws-change"><h4>${esc(change.title)}</h4><p class="muted">Игровые характеристики не изменились.${cmp.open.length ? ` Не в расчёте: ${esc(cmp.open.join('; '))}` : ''}</p></div>`;
    return `<div class="ws-change"><h4>${esc(change.title)}</h4>${
      cmp.rows.length
        ? `<table class="ws-change-table"><thead><tr><th>Характеристика</th><th>До</th><th>После</th><th>Разница</th></tr></thead><tbody>${cmp.rows
            .map(
              (r) =>
                `<tr class="${dirClass(r).trim()}"><th>${esc(r.label)}</th><td>${esc(r.before)}</td><td>${esc(r.after)}</td><td>${r.diff !== null ? signed(r.diff) : '—'}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : ''
    }${cmp.added.length ? `<p class="small-note">Добавлено: ${esc(cmp.added.join(', '))}</p>` : ''}${cmp.removed.length ? `<p class="small-note">Убрано: ${esc(cmp.removed.join(', '))}</p>` : ''}${cmp.open.length ? `<p class="small-note">Не в расчёте: ${esc(cmp.open.join('; '))}</p>` : ''}</div>`;
  }
  // «Подствольное оружие» (F45, строка 45): оружие под стволом — пистолет любой, ОС только с
  // «Компактной версией»; второй профиль и масса «1+масса оружия» — общим модулем правил.
  const underOn = (mods = fullMods()) => mods.includes(W.under.name);
  const underChoice = (mods) =>
    state.underRef && underOn(mods)
      ? { ref: state.underRef, ...(state.underCompact ? { mods: [W.under.compact] } : {}) }
      : null;
  const underProblem = () => {
    const c = underChoice();
    return c ? W.under.problem(c.ref, c.mods ?? []) : null;
  };
  const buildWith = (base, mods) =>
    W.build(base, mods, state.pattern || null, state.quality, state.cartridge || null, underProblem() ? null : underChoice(mods));
  function underBlock() {
    if (!underOn()) return '';
    const list = W.under.candidates();
    const opt = (cls, title) =>
      `<optgroup label="${esc(title)}">${list
        .filter((w) => w.weaponClass === cls)
        .map((w) => `<option value="${esc(w.id)}"${w.id === state.underRef ? ' selected' : ''}>${esc(w.name)}</option>`)
        .join('')}</optgroup>`;
    const problem = underProblem();
    return `<fieldset class="workshop-under"><legend>${esc(W.under.name)}</legend>
      <label>Оружие под стволом<select id="ws-under-ref"><option value="">— не выбрано —</option>${opt('П', 'Пистолеты (можно полноразмерные)')}${opt('ОС', 'ОС (только компактная версия)')}</select></label>
      <label class="check-row"><input type="checkbox" id="ws-under-compact"${state.underCompact ? ' checked' : ''}><span>${esc(W.under.compact)}</span></label>
      ${problem ? `<p class="message error" id="ws-under-problem">${esc(problem)}</p>` : ''}
      <p class="small-note">Огонь только раздельно: свой магазин и перезарядка; одновременно — лишь с Комби-спуском (не реализован).</p></fieldset>`;
  }
  // «Модуль одного выстрела» (F53, строка 53): встроенный болт- или стаб-пистолет с профилем
  // 1/-/-, маг 1, пер. 2 ОД; масса модуля 1 кг уже в итоге сборки.
  const oneShotOn = (mods = fullMods()) => mods.includes(W.oneShot.name);
  function oneShotBlock() {
    if (!oneShotOn()) return '';
    const list = W.oneShot.candidates();
    const group = (sheet, title) =>
      `<optgroup label="${esc(title)}">${list
        .filter((w) => w.sheet === sheet)
        .map((w) => `<option value="${esc(w.id)}"${w.id === state.oneShotRef ? ' selected' : ''}>${esc(w.name)}</option>`)
        .join('')}</optgroup>`;
    return `<fieldset class="workshop-one-shot"><legend>${esc(W.oneShot.name)}</legend>
      <label>Встроенный пистолет<select id="ws-one-shot"><option value="">— не выбран —</option>${group('Болт', 'Болт-пистолеты')}${group('Стаб и РПУ', 'Стаб-пистолеты')}</select></label>
      <p class="small-note">За СД вместе с атакой этим оружием — отдельный тест НС (без поправок дистанции и прицелов) или обычный выстрел из пистолета. Перезарядка 2 ОД.</p></fieldset>`;
  }
  function oneShotProfile() {
    if (!oneShotOn() || !state.oneShotRef) return '';
    const w = W.oneShot.build(state.oneShotRef);
    return w ? `<h4>Модуль одного выстрела: ${esc(W.weaponById(state.oneShotRef)?.name ?? state.oneShotRef)}</h4>${profile(w)}` : '';
  }
  function underProfile() {
    const c = underChoice();
    if (!c || underProblem()) return '';
    const w = W.under.build(c);
    return w ? `<h4>Второй профиль: ${esc(W.weaponById(c.ref)?.name ?? c.ref)}${c.mods ? ` (${esc(c.mods.join(', '))})` : ''}</h4>${profile(w)}` : '';
  }

  // Точки «Универсального крепления» (каталог, строка 8): по одному модулю на точку, не более
  // четырёх; что куда ставится — W.mounts.pointsOf по каталогу. Дубликаты «Омни-прицела»
  // (строка 37) не предлагаются, уже установленные — показываются со снятием вручную.
  const M = W.mounts;
  const mounted = () => M.points.map((p) => state.mounts[p]).filter(Boolean);
  /** Every attachment of the draft for the calculation: plain ones, the mount, mounted modules. */
  function fullMods() {
    const out = [...state.mods];
    const on = mounted();
    if (on.length && !out.includes(M.universal)) out.push(M.universal);
    for (const m of on) if (!out.includes(m)) out.push(m);
    return out;
  }
  const omniOn = () => fullMods().includes(M.omni);
  /** Where a module is installed: a point name or «дополнения». */
  const placeOf = (name) => {
    const p = M.points.find((x) => state.mounts[x] === name);
    return p ? `точка «${M.names[p]}»` : 'дополнения';
  };
  const blockers = () => fullMods().filter((m) => M.coveredByOmni(m));
  function mountsBlock(base, built, mods) {
    if (!mods.some((a) => a.name === M.universal)) return '';
    const on = mounted();
    const dups = M.omniDuplicates(fullMods());
    const row = (p) => {
      const current = state.mounts[p] ?? '';
      const options = mods.filter(
        (a) =>
          M.pointsOf(a).includes(p) &&
          !state.mods.includes(a.name) &&
          !M.points.some((x) => x !== p && state.mounts[x] === a.name) &&
          !(omniOn() && current !== a.name && M.coveredByOmni(a.name)),
      );
      if (current && !options.some((a) => a.name === current))
        options.unshift(mods.find((a) => a.name === current) ?? { name: current });
      const others = blockers().filter((m) => m !== current);
      const opt = (a) => {
        const blocked = a.name === M.omni && current !== M.omni && others.length;
        return `<option value="${esc(a.name)}"${a.name === current ? ' selected' : ''}${blocked ? ' disabled' : ''}>${esc(a.name)}${blocked ? ` — сначала снимите: ${esc(others.join(', '))}` : ''}</option>`;
      };
      const none = !options.length;
      return `<label class="ws-mount${current ? ' is-mounted' : ''}"><span>${esc(M.names[p])}</span><select data-ws-mount="${p}"${none ? ' disabled' : ''}><option value="">— пусто —</option>${options.map(opt).join('')}</select>${
        none ? `<small class="muted">Подходящих модулей сейчас нет.</small>` : ''
      }${
        !none && current && built ? previewFor(base, built, current) : ''
      }</label>`;
    };
    return `<fieldset class="workshop-mounts"><legend>Универсальные крепления <small>${on.length} из ${M.max}</small></legend>
      <div class="ws-mount-grid">${M.points.map(row).join('')}</div>
      ${state.notice ? `<div class="message warning">${esc(state.notice)}</div>` : ''}
      ${
        dups.length
          ? `<div class="message warning ws-omni-conflict"><strong>${esc(M.omni)} уже включает:</strong><ul>${dups
              .map(
                (d) =>
                  `<li>${esc(d)} (${esc(placeOf(d))}) — снимите вручную <button type="button" class="quiet" data-ws-drop="${esc(d)}">Снять ${esc(d)}</button></li>`,
              )
              .join('')}</ul><small>Пока конфликт не снят, сборку нельзя сохранить.</small></div>`
          : ''
      }
      <p class="small-note">Сбоку — только ЛЦУ (решение автора); других боковых модулей каталог не называет.</p>
      <p class="small-note">Справка (Арсенал, «Универсальное крепление»): замена модуля на установленном креплении — ${M.swapOd} ОД. Бой VTT это пока не учитывает.</p></fieldset>`;
  }
  /** Applies a change of the draft and keeps «До / После» for it. */
  function withChange(base, title, mutate) {
    let before = null,
      after = null;
    try {
      before = buildWith(base, fullMods());
    } catch {
      /* текущая сборка не считается — сравнивать не с чем */
    }
    mutate();
    try {
      after = buildWith(base, fullMods());
    } catch {
      /* ошибку покажет итоговый профиль */
    }
    state.change = before && after ? { title, cmp: compare(before, after) } : null;
  }

  function previewFor(base, built, name) {
    const full = fullMods();
    const removing = full.includes(name);
    try {
      const next = buildWith(base, removing ? full.filter((m) => m !== name) : [...full, name]);
      return previewLine(compare(built, next), removing);
    } catch (e) {
      return previewLine({ error: e.message }, removing);
    }
  }

  // Каталог «Базового оружия»: группы только из данных Арсенала. Верхний фильтр — колонка
  // класса (ББ — ХтХ; П/ОС/ТО/СТ — стрелковое; «Метательное» — своей кнопкой, чтобы гранаты не
  // потерялись), подкатегория — лист Арсенала, а у листа «ХТХ и примитив» — его разделы.
  // Короткие подписи разделов — сокращение их же первых слов; классификация не меняется.
  const CATS = [
    { id: 'all', name: 'Все', test: () => true },
    { id: 'melee', name: 'ХтХ', test: (w) => w.weaponClass === 'ББ' },
    { id: 'ranged', name: 'Стрелковое', test: (w) => ['П', 'ОС', 'ТО', 'СТ'].includes(w.weaponClass) },
    { id: 'thrown', name: 'Метательное', test: (w) => w.weaponClass === 'Метательное' },
  ];
  const SECTION_LABEL = [
    ['Встречаемые чаще всего в диких', 'Примитивное (дикие и феодальные миры)'],
    ['Шоковое', 'Шоковое'],
    ['Оружие Механикус', 'Механикус'],
    ['Механическое', 'Механическое'],
    ['Вибро', 'Вибро'],
    ['Цепное', 'Цепное'],
    ['Силовое', 'Силовое'],
    ['Психосиловое', 'Психосиловое'],
    ['Щиты', 'Щиты'],
    ['Примитивное стрелковое', 'Примитивное стрелковое (луки, арбалеты)'],
    ['Уникальное оружие ближнего боя', 'Уникальное ХтХ'],
  ];
  const subOf = (w) => {
    if (w.sheet !== 'ХТХ и примитив' || !w.group) return { key: w.sheet, name: w.sheet };
    const hit = SECTION_LABEL.find(([prefix]) => w.group.startsWith(prefix));
    const name = hit ? hit[1] : w.group.length > 40 ? `${w.group.slice(0, 40)}…` : w.group;
    return { key: `${w.sheet}|${w.group}`, name };
  };
  function catalog() {
    const cat = CATS.find((c) => c.id === state.cat) ?? CATS[0];
    const inCat = W.list().filter((w) => !ammunitionBaseIds.has(w.id) && cat.test(w));
    const subs = [];
    for (const w of inCat) {
      const s = subOf(w);
      const known = subs.find((x) => x.key === s.key);
      if (known) known.count += 1;
      else subs.push({ ...s, count: 1 });
    }
    const sub = subs.some((x) => x.key === state.sub) ? state.sub : '';
    let items = sub ? inCat.filter((w) => subOf(w).key === sub) : inCat;
    if (state.query.trim()) {
      const ids = new Set(W.search(state.query, 1000).map((w) => w.id));
      items = items.filter((w) => ids.has(w.id));
    }
    return { cat, subs, sub, items, total: inCat.length };
  }
  function catalogBlock() {
    const { cat, subs, sub, items } = catalog();
    const where = `«${cat.name}${sub ? ` → ${subs.find((x) => x.key === sub).name}` : ''}»`;
    const filtered = cat.id !== 'all' || sub || state.query.trim();
    return `<div class="ws-catalog">
      <div class="ws-cats" role="group" aria-label="Тип оружия">${CATS.map(
        (c) =>
          `<button type="button" class="quiet${c.id === cat.id ? ' is-active' : ''}" data-ws-cat="${c.id}" aria-pressed="${c.id === cat.id}">${esc(c.name)}</button>`,
      ).join('')}</div>
      <div class="ws-catalog-filters">
        <label>Раздел<select id="ws-sub"><option value="">Все (${subs.reduce((n, x) => n + x.count, 0)})</option>${subs
          .map((x) => `<option value="${esc(x.key)}"${x.key === sub ? ' selected' : ''}>${esc(x.name)} (${x.count})</option>`)
          .join('')}</select></label>
        <label>Поиск по названию<input id="ws-query" value="${esc(state.query)}" placeholder="Лазган, стаб-пистолет, цепной меч…" autocomplete="off"></label>
      </div>
      ${
        items.length
          ? `<p class="small-note ws-catalog-count">${where}: ${items.length}</p>
      <div class="ws-catalog-list" tabindex="-1"><div class="ws-catalog-head" aria-hidden="true"><span>Название</span><span>Урон</span><span>ББ</span></div>${items
        .map(
          (w) =>
            `<button type="button" class="ws-catalog-row${w.id === state.baseId ? ' is-active' : ''}" data-ws-base="${esc(w.id)}"${w.id === state.baseId ? ' aria-current="true"' : ''}><span class="ws-catalog-name">${esc(w.name)} <small>${esc(w.sheet)} · ${esc(w.weaponClass)}</small></span><span>${esc(w.damageText ?? '—')}</span><span>${w.penetration == null ? '—' : esc(String(w.penetration))}</span></button>`,
        )
        .join('')}</div>`
          : `<div class="message warning ws-catalog-empty">В ${esc(where)} ничего не найдено${state.query.trim() ? ` по запросу «${esc(state.query.trim())}»` : ''}.${
              filtered ? ' <button type="button" class="quiet" data-ws-reset-filter>Сбросить фильтры</button>' : ''
            }</div>`
      }
    </div>`;
  }

  // Режимы мощности текущей сборки (Свойства оружия, строки 70–71; Маг-ускорение; паттерны):
  // только то, что меняется между режимами; пробелы канона — списком, без додумывания.
  const POWER_COLS = { range: 'Дальность', rof: 'Р/о', damage: 'Урон', penetration: 'ББ', ammo: 'Расход', traits: 'Черты' };
  // Расход как в каноне: «×2», «×4», «/3» (РМП, строка 71) — без десятичных дробей.
  const ammoText = (k) =>
    k >= 1 || !Number.isInteger(Math.round(1 / k * 1000) / 1000)
      ? `×${String(Math.round(k * 1000) / 1000).replace('.', ',')}`
      : `×1/${Math.round(1 / k)}`;
  // Питание «Маг-ускорения» (решение автора): отдельный источник из батарей лазгана и силовых
  // блоков; 12 (П/ОС) или 20 (ТО/СТ) зарядов за выстрел, в очереди — за патрон.
  const magLine = (s) => `${s.capacity} зарядов — ${s.shots} выстр.${s.rest ? `, остаток ${s.rest}` : ''}`;
  function magBlock(m) {
    return `<div class="ws-mag" data-ws-mag><p class="small-note"><strong>Питание ускорителя:</strong> ${m.cost} зарядов отдельного источника за выстрел (в очереди — за патрон), сверх обычного боезапаса; «${W.mag.off}» — без эффектов модуля и без расхода.</p>
      <label>Источник питания ускорителя<select id="ws-mag-source"><option value="">— не подключён —</option>${m.sources
        .map((x) => `<option value="${esc(x.id)}"${m.source && m.source.id === x.id ? ' selected' : ''}>${esc(x.name)} (Лаз, строка ${x.row}): ${esc(magLine(x))}</option>`)
        .join('')}</select></label>
      ${m.source ? `<p class="small-note ws-mag-ready">Подключено: ${esc(m.source.name)} — ${esc(magLine(m.source))}.</p>` : `<p class="message warning ws-mag-missing">Источник не подключён: режимы ускорителя недоступны, в бою — только «${W.mag.off}».</p>`}</div>`;
  }
  function powerTable(base, built) {
    let t = null;
    try {
      const mods = fullMods();
      const mag = mods.includes(W.mag.name);
      t = W.powerTable(
        base,
        built.weapon,
        mods,
        state.pattern || null,
        mag ? buildWith(base, W.mag.without(mods)).weapon : null,
        mag ? state.magSource || null : null,
      );
    } catch {
      return '';
    }
    if (!t) return '';
    // Черты — списком под таблицей: так числа остаются в одну строку и на 390 px.
    const cols = t.columns.filter((c) => c !== 'traits');
    const traits = t.rows.filter((r) => r.traits.length);
    const cell = (r, c) => (c === 'ammo' ? ammoText(r.ammo) : r[c]);
    return `<section class="ws-power" aria-label="Режимы мощности"><h4>Режимы мощности</h4>
      ${cols.length ? `<div class="ws-power-wrap"><table class="ws-power-table"><thead><tr><th>Режим</th>${cols.map((c) => `<th>${POWER_COLS[c]}</th>`).join('')}</tr></thead>
      <tbody>${t.reference ? `<tr class="ws-power-ref"><th scope="row">${t.mag ? esc(W.mag.off) : 'Профиль (сравнение)'}</th>${cols.map((c) => `<td data-col="${c}">${esc(cell(t.reference, c))}</td>`).join('')}</tr>` : ''}${t.rows.map((r) => `<tr><th scope="row">${esc(r.name)}</th>${cols.map((c) => `<td data-col="${c}">${esc(cell(r, c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<p class="ws-power-only">${esc(t.rows.map((r) => r.name).join(', '))}</p>`}
      ${t.reference && !t.mag ? '<p class="small-note">«Профиль (сравнение)» — итоговый профиль сборки до выбора режима; это не режим.</p>' : ''}
      ${t.reference && t.mag ? `<p class="small-note">«${W.mag.off}» — модуль установлен, но выключен: профиль без «${W.mag.name}» (прочие дополнения и паттерн действуют).</p>` : ''}
      ${traits.length ? `<ul class="ws-power-traits">${traits.map((r) => `<li><strong>${esc(r.name)}:</strong> ${esc(r.traits.join(', '))}</li>`).join('')}</ul>` : ''}
      ${t.columns.length ? '' : '<p class="small-note">Режимы не меняют параметры профиля.</p>'}
      ${t.baseModes ? `<p class="small-note ws-power-base">Базовый предмет без паттерна и дополнений: ${t.baseModes.length ? esc(t.baseModes.join(', ')) : 'режимов нет'}.</p>` : ''}
      <p class="small-note">Источник: ${esc(t.sources.join('; '))}.</p>
      ${(t.notes ?? []).map((n) => `<p class="small-note ws-power-note">${esc(n)}</p>`).join('')}
      ${t.mag ? magBlock(t.mag) : ''}
      ${t.gaps.length ? `<div class="message warning ws-power-gaps"><strong>Не установлено в каноне:</strong><ul>${t.gaps.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></div>` : ''}
    </section>`;
  }

  function render() {
    const restoreFocus = U.focusSnapshot(refs.section);
    const explicitFocus = state.focus;
    const base = state.baseId ? W.weaponById(state.baseId) : null;
    const listScroll = refs.stage.querySelector('.ws-catalog-list')?.scrollTop ?? 0;
    let built = null,
      error = null;
    if (base)
      try {
        built = buildWith(base, fullMods());
      } catch (e) {
        error = e.message;
      }
    const patterns = base ? W.patternsFor(base) : [];
    const mods = base ? W.attachmentsFor(base) : [];
    // Простой список: без самого крепления (его дают точки; в старой сборке остаётся), без
    // модулей на точках и без дубликатов омни-прицела (установленный дубликат виден).
    const plain = mods.filter(
      (a) =>
        (a.name !== M.universal || state.mods.includes(M.universal)) &&
        !mounted().includes(a.name) &&
        !(omniOn() && M.coveredByOmni(a.name) && !state.mods.includes(a.name)),
    );
    const omniBlocked = !omniOn() && blockers().length ? blockers() : [];
    refs.stage.innerHTML = `
      <aside class="station-list" aria-label="Каталог оружия"><h2>Арсенал</h2>${catalogBlock()}</aside>
      <section class="station-work" aria-label="Настройка сборки">
      ${
        base
          ? `<header class="stage-heading"><div class="stage-index">II</div><div><p class="stage-kicker">MODIFICATIO</p><h2>${esc(base.name)}</h2><p>Установку модулей (тест ТехЮз со штрафом редкости) решает ведущий.</p></div></header>
      <label>Название<input id="ws-name" value="${esc(state.name)}" placeholder="${esc(base.name)}"></label>
      ${(() => {
        const ammo = W.ammunitionFor(base);
        return ammo.length
          ? `<label>${base.sheet === 'Лаз' ? 'Батарея' : 'Боеприпас'}<select id="ws-cartridge"><option value="">— стандартный магазин —</option>${ammo
              .map(
                (a) =>
                  `<option value="${esc(a.id)}"${a.id === state.cartridge ? ' selected' : ''}>${esc(a.name)}${a.capacity !== null ? ` (${a.capacity})` : ''}${a.rarity !== null ? ` · редкость ${a.rarity}` : ''}${a.restriction ? ` · ${esc(a.restriction)}` : ''}</option>`,
              )
              .join('')}</select></label>`
          : '';
      })()}
      <label>Качество<select id="ws-quality">${W.qualities.map((q) => `<option${q === state.quality ? ' selected' : ''}>${esc(q)}</option>`).join('')}</select></label>
      <label>Паттерн<select id="ws-pattern"><option value="">— без паттерна —</option>${patterns.map((p) => `<option value="${esc(W.patternId(p))}"${W.patternId(p) === state.pattern ? ' selected' : ''}>${esc(p.name)}${p.rarity !== null ? ` (редкость +${p.rarity})` : ''}</option>`).join('')}</select></label>
      ${mountsBlock(base, built, mods)}
      <fieldset class="workshop-mods"><legend>Дополнения</legend>${
        plain
          .map(
            (a) =>
              `<label class="check-row"><input type="checkbox" data-ws-mod="${esc(a.name)}"${state.mods.includes(a.name) ? ' checked' : ''}${a.name === M.omni && omniBlocked.length ? ' disabled' : ''}><span>${a.name === M.omni && omniBlocked.length ? `<small class="ws-preview is-worse">Сначала снимите: ${esc(omniBlocked.join(', '))} — уже входит в ${esc(M.omni)}</small><br>` : ''}<strong>${esc(a.name)}</strong> <small>${esc(a.group ?? '')}${a.rarity !== null ? ` · редкость ${a.rarity}` : ''}${a.mass && a.mass !== '-' ? ` · ${esc(a.mass)}${/^[\d.,/\s]+$/.test(a.mass) ? ' кг' : ''}` : ''}</small><br><small class="muted">${esc(a.effect)}</small>${built ? `<br>${previewFor(base, built, a.name)}` : ''}</span></label>`,
          )
          .join('') || '<p class="muted">Подходящих дополнений нет.</p>'
      }</fieldset>${
        (fullMods().includes('Подствольный гранатомёт') || state.pattern === 'Лаз:Аккатран')
          ? `<label>Граната подствольного гранатомёта<select id="ws-underbarrel"><option value="">— не заряжен —</option>${W.underbarrelGrenades()
              .map((g) => `<option value="${esc(g.id)}"${g.id === state.underbarrel ? ' selected' : ''}>${esc(g.name)}</option>`)
              .join('')}</select></label>`
          : ''
      }${underBlock()}${oneShotBlock()}`
          : '<p class="station-empty">Выберите основное оружие в Арсенале.</p>'
      }</section>`;
    refs.stage.querySelector('.station-work').append(refs.action);
    // Список каталога не прыгает наверх после выбора; фокус остаётся на выбранной строке.
    const list = refs.stage.querySelector('.ws-catalog-list');
    if (list) list.scrollTop = listScroll;
    if (state.focus) {
      refs.stage.querySelector(state.focus)?.focus({ preventScroll: true });
      state.focus = '';
    }
    refs.summary.innerHTML = built
      ? `<span class="card-eyebrow">ИТОГОВЫЙ ПРОФИЛЬ</span><h3>${esc(state.name || base.name)}</h3>
        <button type="button" id="ws-save"${M.omniDuplicates(fullMods()).length ? ' disabled title="Снимите дубликаты омни-прицела"' : underProblem() ? ' disabled title="Оружие под стволом не подходит"' : ''}>Сохранить в оружейную</button>
        ${state.change ? changeTable(state.change) : ''}${profile(built.weapon)}${powerTable(base, built)}${underProfile()}${oneShotProfile()}
        ${built.combat.length ? `<h4>В бою</h4><div class="tags">${U.tags(built.combat.map(effectText))}</div>` : ''}
        ${built.sling ? '<p class="small-note">На цепи: выбитое оружие повисает (возврат за СД).</p>' : ''}
        ${built.notes.length ? `<h4>Заметки</h4><ul class="workshop-notes">${built.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${built.open.length ? `<div class="message warning"><strong>Пока не в расчёте (ждёт решения автора):</strong><ul>${built.open.map((o) => `<li>${esc(o.item)}: ${esc(o.what)}</li>`).join('')}</ul></div>` : ''}`
      : error
        ? `<div class="message error">${esc(error)}</div>`
        : '<p class="muted">Выберите базовое оружие.</p>';
    const save = refs.summary.querySelector('#ws-save');
    refs.action.replaceChildren(...(save ? [save] : []));
    refs.action.hidden = !save;
    refs.saved.innerHTML = `<h3>Оружейная <span class="badge">${state.saved.length}</span></h3><p class="small-note">Сборки для переноса в VTT выбираются отдельно для каждого персонажа на этапе «Досье».</p>${
      state.saved
        .map(
          (s, i) =>
            `<article class="workshop-saved"><div><strong>${esc(s.name)}</strong><br><small>${esc(W.weaponById(s.ref)?.name ?? s.ref)}${s.quality ? ` · ${esc(s.quality)}` : ''}${s.cartridge ? ` · ${esc(s.cartridge.split(':').slice(1).join(':'))}` : ''}${s.pattern ? ` · паттерн ${esc(s.pattern.split(':').slice(1).join(':'))}` : ''}${s.mods.length ? ` · ${esc(s.mods.join(', '))}` : ''}${s.oneShotPistol ? ` · модуль: ${esc(W.weaponById(s.oneShotPistol)?.name ?? s.oneShotPistol)}` : ''}${s.underWeapon ? ` · под стволом: ${esc(W.weaponById(s.underWeapon.ref)?.name ?? s.underWeapon.ref)}${s.underWeapon.mods ? ' (компакт.)' : ''}` : ''}${s.magSource ? ` · питание ускорителя: ${esc(W.mag.sources().find((x) => x.id === s.magSource)?.name ?? s.magSource)}` : ''}${s.mounts ? ` · ${esc(M.points.filter((p) => s.mounts[p]).map((p) => `${M.names[p]}: ${s.mounts[p]}`).join(', '))}` : ''}</small></div><div><button type="button" class="quiet" data-ws-edit="${i}">Изменить</button><button type="button" class="quiet" data-ws-remove="${i}">Убрать</button></div></article>`,
        )
        .join('') || '<p class="muted">Пусто.</p>'
    }<div id="workshop-compare" tabindex="-1">${savedCompare()}</div>`;
    if (!explicitFocus) restoreFocus();
  }

  // Сравнение двух сохранённых сборок бок о бок (только просмотр: сборки, черновик и
  // хранилище не меняются). Считает тот же W.build по сохранённым полям.
  const cmpPick = { a: 0, b: 1 };
  function buildSaved(s) {
    const base = W.weaponById(s.ref);
    if (!base) return { error: `нет в Арсенале: ${s.ref}` };
    const pattern = s.pattern ?? null;
    if (pattern && !W.patternsFor(base).some((p) => W.patternId(p) === pattern))
      return { error: 'Сохранённый паттерн недоступен для этого оружия' };
    try {
      const build = (mods) =>
        W.build(base, mods, pattern, s.quality ?? 'Обычное', s.cartridge ?? null, s.underWeapon ?? null);
      const built = build(s.mods);
      const power = s.mods.includes(W.mag.name)
        ? W.powerTable(base, built.weapon, s.mods, pattern, build(W.mag.without(s.mods)).weapon, s.magSource ?? null)
        : null;
      const oneShot = s.mods.includes(W.oneShot.name);
      const pistol = oneShot && s.oneShotPistol ? W.oneShot.build(s.oneShotPistol) : null;
      return { built, base, power, oneShot, pistol };
    } catch (e) {
      return { error: e.message, base };
    }
  }
  function savedSpecialProfiles(a, b) {
    const rows = [];
    if (a.power?.mag || b.power?.mag) {
      const source = ({ power }) => {
        if (!power?.mag) return '—';
        const { source, cost } = power.mag;
        return source ? `${source.name} — ${magLine(source)}; расход ${cost} за выстрел` : 'Не подключён';
      };
      const modes = ({ power }) => {
        if (!power?.mag) return '—';
        return [power.reference, ...(power.mag.source ? power.rows : [])]
          .filter(Boolean)
          .map((r) => `${r.name}: ${r.range}, ${r.damage}, ББ ${r.penetration}, р/о ${r.rof}`)
          .join('; ');
      };
      rows.push(['Питание ускорителя', source(a), source(b)], ['Режимы ускорителя', modes(a), modes(b)]);
    }
    if (a.oneShot || b.oneShot) {
      const pistol = ({ oneShot, pistol: p }) => {
        if (!oneShot) return '—';
        if (!p) return 'Пистолет не выбран или недоступен';
        const rof = [p.rof.single, p.rof.short, p.rof.long].map((n) => n ?? '-').join('/');
        const range = p.range.meters !== null ? `${p.range.meters} м` : p.range.text || '—';
        return `${p.name}: ${range}, ${p.damageText}, ББ ${p.penetration ?? '—'}, р/о ${rof}, магазин ${p.magazine}, перезарядка ${p.reload?.text ?? '—'}`;
      };
      rows.push(['Модуль одного выстрела', pistol(a), pistol(b)]);
    }
    return rows;
  }
  const tail = (id) => (id ? id.split(':').slice(1).join(':') : '—');
  function savedCompare() {
    const list = state.saved;
    if (list.length < 2)
      return `<section class="ws-compare"><h4>Сравнение сборок</h4><p class="muted">Для сравнения нужны две сохранённые сборки${list.length ? ' — пока одна' : ''}.</p></section>`;
    const a = Math.min(cmpPick.a, list.length - 1),
      b = Math.min(cmpPick.b, list.length - 1);
    const select = (id, value, label) =>
      `<label>${label}<select id="${id}">${list.map((x, i) => `<option value="${i}"${i === value ? ' selected' : ''}>${i + 1}. ${esc(x.name)}</option>`).join('')}</select></label>`;
    const head = `<h4>Сравнение сборок</h4><div class="ws-compare-pick">${select('ws-cmp-a', a, 'Сборка A')}${select('ws-cmp-b', b, 'Сборка B')}</div>`;
    if (a === b)
      return `<section class="ws-compare">${head}<p class="muted">Выбрана одна и та же сборка — сравнивать не с чем. Выберите другую сборку B.</p></section>`;
    const sa = list[a],
      sb = list[b],
      ra = buildSaved(sa),
      rb = buildSaved(sb);
    if (ra.error || rb.error)
      return `<section class="ws-compare">${head}<div class="message error">${ra.error ? `A: ${esc(ra.error)}. ` : ''}${rb.error ? `B: ${esc(rb.error)}.` : ''}</div></section>`;
    const wa = ra.built.weapon,
      wb = rb.built.weapon;
    const rows = FIELDS.map(([label, n, t, better]) => {
      const va = n ? n(wa) : null,
        vb = n ? n(wb) : null;
      const show = (v, w) => (typeof v === 'number' ? num(v) : t ? t(w) || '—' : '—');
      const xa = show(va, wa),
        xb = show(vb, wb);
      const numeric = typeof va === 'number' && typeof vb === 'number';
      const diff = numeric && va !== vb ? vb - va : null;
      return { label, a: xa, b: xb, diff, same: xa === xb, dir: diff === null ? 0 : Math.sign(diff) * better };
    });
    const info = [
      ['Оружие', ra.base.name, rb.base.name],
      ['Качество', sa.quality ?? 'Обычное', sb.quality ?? 'Обычное'],
      ['Паттерн', tail(sa.pattern), tail(sb.pattern)],
      ['Боеприпас', sa.cartridge ? tail(sa.cartridge) : 'стандартный', sb.cartridge ? tail(sb.cartridge) : 'стандартный'],
      ...savedSpecialProfiles(ra, rb),
    ];
    const setDiff = (xa, xb) => ({
      common: xa.filter((x) => xb.includes(x)),
      onlyA: xa.filter((x) => !xb.includes(x)),
      onlyB: xb.filter((x) => !xa.includes(x)),
    });
    const mods = setDiff(sa.mods, sb.mods);
    const props = setDiff(wa.properties.map((p) => p.raw), wb.properties.map((p) => p.raw));
    const combat = setDiff(ra.built.combat.map(effectText), rb.built.combat.map(effectText));
    const open = setDiff(
      ra.built.open.map((o) => `${o.item}: ${o.what}`),
      rb.built.open.map((o) => `${o.item}: ${o.what}`),
    );
    const listRow = (label, d) =>
      d.common.length || d.onlyA.length || d.onlyB.length
        ? `<div class="ws-compare-set"><h5>${esc(label)}</h5>${d.onlyA.length ? `<p><span class="ws-side">Только A:</span> ${esc(d.onlyA.join(', '))}</p>` : ''}${d.onlyB.length ? `<p><span class="ws-side">Только B:</span> ${esc(d.onlyB.join(', '))}</p>` : ''}${d.common.length ? `<p class="muted"><span class="ws-side">У обеих:</span> ${esc(d.common.join(', '))}</p>` : ''}</div>`
        : '';
    const cell = (v, same) => `<td${same ? ' class="muted"' : ''}>${esc(v)}</td>`;
    return `<section class="ws-compare">${head}
      <table class="ws-compare-table"><thead><tr><th>Характеристика</th><th>A · ${esc(sa.name)}</th><th>B · ${esc(sb.name)}</th><th>B − A</th></tr></thead><tbody>
      ${info.map(([label, x, y]) => `<tr class="${x === y ? 'is-same' : 'is-diff'}"><th>${esc(label)}</th>${cell(x, x === y)}${cell(y, x === y)}<td>${x === y ? '' : '≠'}</td></tr>`).join('')}
      ${rows.map((r) => `<tr class="${r.same ? 'is-same' : `is-diff${dirClass(r)}`}"><th>${esc(r.label)}</th>${cell(r.a, r.same)}${cell(r.b, r.same)}<td>${r.same ? '' : r.diff !== null ? signed(r.diff) : '≠'}</td></tr>`).join('')}
      </tbody></table>
      ${listRow('Дополнения', mods)}${listRow('Свойства', props)}${listRow('В бою', combat)}${listRow('Пока не в расчёте', open)}
      <p class="small-note">Разница — только между числами; «≠» — текстовое отличие. Просмотр не меняет сборки.</p></section>`;
  }

  function armourResult() {
    return armourDraft ? A.build(armourDraft.ref, armourDraft) : null;
  }

  function armourModProblem(id, current) {
    const preview = A.build(armourDraft.ref, {
      quality: armourDraft.quality,
      modificationIds: [...armourDraft.modificationIds, id],
    });
    const choice = preview.modifications.find((entry) => entry.id === id);
    if (choice?.status !== 'compatible') return 'Несовместимо с базовой бронёй';
    if (choice.modification.adds && preview.properties.length === current.properties.length)
      return 'Черта уже есть';
    return '';
  }

  function renderArmour() {
    const restoreFocus = U.focusSnapshot(refs.armour);
    const result = armourResult();
    refs.armour.innerHTML = `
      <h3 id="ws-armour-heading">Обвес обычной брони</h3>
      <label>Базовая броня<select id="ws-armour-base"><option value="">— выберите доспех —</option>${A.list()
        .map((base) => `<option value="${esc(base.id)}"${base.id === armourDraft?.ref ? ' selected' : ''}>${esc(base.name)}</option>`)
        .join('')}</select></label>
      ${result ? `
        <label>Качество<select id="ws-armour-quality">${W.qualities.map((quality) =>
          `<option${quality === armourDraft.quality ? ' selected' : ''}>${esc(quality)}</option>`).join('')}</select></label>
        <fieldset class="workshop-mods"><legend>Дополнения</legend>${A.modifications.map((mod) => {
          const checked = armourDraft.modificationIds.includes(mod.id);
          const problem = checked ? '' : armourModProblem(mod.id, result);
          return `<label class="check-row"><input type="checkbox" data-ws-armour-mod="${esc(mod.id)}"${checked ? ' checked' : ''}${problem ? ' disabled' : ''}><span><strong>${esc(mod.name)}</strong> <small>редкость ${mod.rarity}</small>${problem ? `<br><small class="muted">${esc(problem)}</small>` : ''}</span></label>`;
        }).join('')}</fieldset>
        <div id="ws-armour-result" aria-live="polite">
          ${U.recordFacts([
            ['Масса', result.massKg === null ? '—' : `${num(result.massKg)} кг`],
          ], 'workshop-profile')}
          <div class="tags">${U.tags(result.properties.map((property) => property.raw))}</div>
        </div>
        <p class="muted">Для «Пустотной» показана черта. Игровые эффекты оборудования здесь не рассчитываются.</p>
      ` : ''}`;
    restoreFocus();
  }

  function changeArmour(target) {
    if (target.id === 'ws-armour-base') {
      const base = A.build(target.value);
      armourDraft = base ? { ref: base.base.id, quality: 'Обычное', modificationIds: [] } : null;
    } else if (armourDraft && target.id === 'ws-armour-quality' && W.qualities.includes(target.value)) {
      armourDraft.quality = target.value;
    } else if (armourDraft && target.dataset.wsArmourMod) {
      const id = target.dataset.wsArmourMod;
      const ids = armourDraft.modificationIds;
      if (target.checked) {
        if (!ids.includes(id) && !armourModProblem(id, armourResult())) ids.push(id);
      } else {
        armourDraft.modificationIds = ids.filter((selected) => selected !== id);
      }
    } else return;
    persist(false);
    renderArmour();
  }

  function buildShell() {
    const footer = document.querySelector('.page-footer');
    if (!footer || document.querySelector('#workshop-view')) return;
    const section = document.createElement('section');
    section.id = 'workshop-view';
    section.className = 'builder-view workshop-view hidden';
    section.innerHTML = `
      <nav class="console-stations" aria-label="Разделы мастерской">
        <button type="button" aria-pressed="true" aria-controls="workshop-weapon">Оружие</button>
        <button type="button" aria-pressed="false" aria-controls="workshop-armour">Броня</button>
        <button type="button" aria-pressed="false" aria-controls="workshop-saved">Сборки и A/B</button>
      </nav>
      <div id="workshop-weapon" class="station-grid" data-station-root data-station-default="list">
        <div id="workshop-stage" tabindex="-1"></div>
        <div id="workshop-save-action" hidden></div>
        <aside id="workshop-summary" class="station-telemetry feature-summary" aria-label="Итоговый профиль оружия" tabindex="-1"></aside>
      </div>
      <section id="workshop-armour" class="panel dossier-section" aria-labelledby="ws-armour-heading" hidden></section>
      <section id="workshop-saved" class="panel dossier-section" hidden></section>`;
    const screen = document.querySelector('.console-screen');
    if (screen) screen.append(section);
    else footer.insertAdjacentElement('beforebegin', section);
    const stations = section.querySelector('.console-stations');
    stations.addEventListener('click', (event) => {
      const selected = event.target.closest('button');
      if (!selected) return;
      for (const button of stations.querySelectorAll('button')) {
        const active = button === selected;
        button.setAttribute('aria-pressed', String(active));
        document.getElementById(button.getAttribute('aria-controls')).hidden = !active;
      }
    });
    refs.section = section;
    refs.stage = section.querySelector('#workshop-stage');
    refs.summary = section.querySelector('#workshop-summary');
    refs.action = section.querySelector('#workshop-save-action');
    refs.saved = section.querySelector('#workshop-saved');
    refs.armour = section.querySelector('#workshop-armour');
    refs.armour.addEventListener('change', (e) => changeArmour(e.target));
    renderArmour();
    section.addEventListener('input', (e) => {
      if (e.target.id === 'ws-query') {
        state.query = e.target.value;
        render();
        const q = section.querySelector('#ws-query');
        q.focus();
        q.setSelectionRange(q.value.length, q.value.length);
      } else if (e.target.id === 'ws-name') {
        state.name = e.target.value;
        refs.summary.querySelector('h3') &&
          (refs.summary.querySelector('h3').textContent =
            state.name || W.weaponById(state.baseId)?.name || '');
      }
    });
    section.addEventListener('change', (e) => {
      if (e.target.id === 'ws-cmp-a' || e.target.id === 'ws-cmp-b') {
        cmpPick[e.target.id === 'ws-cmp-a' ? 'a' : 'b'] = Number(e.target.value);
        const comparison = refs.saved.querySelector('#workshop-compare');
        const restoreFocus = U.focusSnapshot(comparison);
        comparison.innerHTML = savedCompare();
        restoreFocus();
        return;
      }
      if (e.target.id === 'ws-sub') {
        state.sub = e.target.value;
        state.focus = '#ws-sub';
        render();
        return;
      }
      if (['ws-pattern', 'ws-quality', 'ws-cartridge'].includes(e.target.id)) state.change = null;
      if (e.target.id === 'ws-pattern') state.pattern = e.target.value;
      else if (e.target.id === 'ws-quality') state.quality = e.target.value;
      else if (e.target.id === 'ws-cartridge') state.cartridge = e.target.value;
      else if (e.target.id === 'ws-underbarrel') state.underbarrel = e.target.value;
      else if (e.target.id === 'ws-one-shot') {
        state.oneShotRef = e.target.value;
        state.change = null;
      } else if (e.target.id === 'ws-under-ref') {
        state.underRef = e.target.value;
        state.change = null;
      } else if (e.target.id === 'ws-under-compact') {
        state.underCompact = e.target.checked;
        state.change = null;
      }
      else if (e.target.id === 'ws-mag-source') state.magSource = e.target.value;
      else if (e.target.dataset.wsMod) {
        const name = e.target.dataset.wsMod;
        const base = W.weaponById(state.baseId);
        state.notice = '';
        if (e.target.checked && name === M.omni && blockers().length) {
          state.notice = `${M.omni} не установлен: сначала снимите ${blockers().join(', ')}.`;
          render();
          return;
        }
        withChange(base, `${e.target.checked ? 'Установлено' : 'Снято'}: ${name}`, () => {
          state.mods = e.target.checked
            ? [...state.mods, name]
            : state.mods.filter((m) => m !== name);
        });
        render();
        return;
      } else if (e.target.dataset.wsMount) {
        const p = e.target.dataset.wsMount,
          value = e.target.value,
          old = state.mounts[p] ?? '';
        const base = W.weaponById(state.baseId);
        state.notice = '';
        if (value === M.omni && blockers().some((m) => m !== old)) {
          state.notice = `${M.omni} не установлен: сначала снимите ${blockers().filter((m) => m !== old).join(', ')}.`;
          render();
          return;
        }
        const title = old && value
          ? `${M.names[p]}: ${old} → ${value} (замена модуля — ${M.swapOd} ОД)`
          : value
            ? `${M.names[p]}: установлено ${value}`
            : `${M.names[p]}: снято ${old}`;
        withChange(base, title, () => {
          if (value) state.mounts = { ...state.mounts, [p]: value };
          else {
            const next = { ...state.mounts };
            delete next[p];
            state.mounts = next;
          }
        });
        render();
        return;
      } else return;
      render();
    });
    section.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.wsCat) {
        state.cat = b.dataset.wsCat;
        state.sub = '';
        state.focus = `[data-ws-cat="${b.dataset.wsCat}"]`;
        render();
        return;
      }
      if ('wsResetFilter' in b.dataset) {
        Object.assign(state, { cat: 'all', sub: '', query: '', focus: '#ws-query' });
        render();
        return;
      }
      if (b.dataset.wsBase) {
        if (ammunitionBaseIds.has(b.dataset.wsBase)) return;
        state.focus = '.ws-catalog-row.is-active';
        state.baseId = b.dataset.wsBase;
        state.editing = null;
        state.pattern = '';
        state.quality = 'Обычное';
        state.cartridge = '';
        state.underbarrel = '';
        state.underRef = '';
        state.underCompact = false;
        state.oneShotRef = '';
        state.magSource = '';
        state.mods = [];
        state.mounts = {};
        state.notice = '';
        state.name = '';
        state.change = null;
      } else if (b.dataset.wsDrop) {
        const name = b.dataset.wsDrop;
        state.notice = '';
        withChange(W.weaponById(state.baseId), `Снято: ${name}`, () => {
          state.mods = state.mods.filter((m) => m !== name);
          state.mounts = Object.fromEntries(
            Object.entries(state.mounts).filter(([, v]) => v !== name),
          );
        });
      } else if (b.id === 'ws-save') {
        const base = W.weaponById(state.baseId);
        const index = state.saved.indexOf(state.editing);
        if (!base || (index === -1 && ammunitionBaseIds.has(state.baseId))) return;
        if (M.omniDuplicates(fullMods()).length || underProblem()) return;
        const under = underChoice();
        const mounts = Object.fromEntries(M.points.filter((p) => state.mounts[p]).map((p) => [p, state.mounts[p]]));
        const entry = {
          name: state.name.trim() || base.name,
          ref: state.baseId,
          mods: fullMods(),
          ...(Object.keys(mounts).length ? { mounts } : {}),
          ...(state.pattern ? { pattern: state.pattern } : {}),
          ...(state.quality !== 'Обычное' ? { quality: state.quality } : {}),
          ...(state.cartridge ? { cartridge: state.cartridge } : {}),
          ...(state.underbarrel && (fullMods().includes('Подствольный гранатомёт') || state.pattern === 'Лаз:Аккатран')
            ? { underbarrel: state.underbarrel }
            : {}),
          ...(under ? { underWeapon: under } : {}),
          ...(state.oneShotRef && oneShotOn() ? { oneShotPistol: state.oneShotRef } : {}),
          ...(state.magSource && fullMods().includes(W.mag.name) ? { magSource: state.magSource } : {}),
        };
        if (index === -1) state.saved.push(entry);
        else {
          state.saved[index] = entry;
          state.editing = entry;
        }
        persist();
        U.announce('Оружие сохранено в оружейную');
      } else if (b.dataset.wsRemove !== undefined) {
        state.saved.splice(Number(b.dataset.wsRemove), 1);
        persist();
      } else if (b.dataset.wsEdit !== undefined) {
        // Editing a draft must leave the saved original available until a successful save.
        const s = state.saved[Number(b.dataset.wsEdit)];
        if (!s) return;
        // Старые сборки без точек открываются как были; точки — только из сохранённых и
        // только для модулей, которые есть в списке сборки (ничего не теряется).
        const mounts = {};
        if (s.mounts && typeof s.mounts === 'object')
          for (const p of M.points)
            if (typeof s.mounts[p] === 'string' && s.mods.includes(s.mounts[p])) mounts[p] = s.mounts[p];
        const on = Object.values(mounts);
        Object.assign(state, {
          editing: s,
          change: null,
          notice: '',
          baseId: s.ref,
          mounts,
          mods: s.mods.filter((m) => !on.includes(m) && !(on.length && m === M.universal)),
          pattern: s.pattern ?? '',
          quality: s.quality ?? 'Обычное',
          cartridge: s.cartridge ?? '',
          underbarrel: s.underbarrel ?? '',
          underRef: typeof s.underWeapon?.ref === 'string' ? s.underWeapon.ref : '',
          underCompact: Array.isArray(s.underWeapon?.mods) && s.underWeapon.mods.includes(W.under.compact),
          oneShotRef: typeof s.oneShotPistol === 'string' ? s.oneShotPistol : '',
          magSource: typeof s.magSource === 'string' && s.mods.includes(W.mag.name) ? s.magSource : '',
          name: s.name,
          query: W.weaponById(s.ref)?.name ?? '',
        });
      } else return;
      render();
    });
  }

  load();
  buildShell();
  render();
  window.KadatModes.register('workshop', {
    title: 'Мастерская оружия',
    show(active) {
      refs.section.classList.toggle('hidden', !active);
    },
  });
  // Для выгрузки в VTT: собранное оружие с базой, паттерном и дополнениями.
  window.KadatWorkshopArmory = () =>
    state.saved.map((s) => ({
      name: s.name,
      ref: s.ref,
      mods: [...s.mods],
      ...(s.mounts ? { mounts: { ...s.mounts } } : {}),
      ...(s.pattern ? { pattern: s.pattern } : {}),
      ...(s.quality ? { quality: s.quality } : {}),
      ...(s.cartridge ? { cartridge: s.cartridge } : {}),
      ...(s.underbarrel ? { underbarrel: s.underbarrel } : {}),
      ...(s.oneShotPistol ? { oneShotPistol: s.oneShotPistol } : {}),
      ...(s.underWeapon ? { underWeapon: { ref: s.underWeapon.ref, ...(s.underWeapon.mods ? { mods: [...s.underWeapon.mods] } : {}) } } : {}),
      ...(s.magSource ? { magSource: s.magSource } : {}),
    }));
  window.dispatchEvent(new Event('kadat:workshop-changed'));
})();
