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
  const KEY = 'kadat.workshop.v1';
  const state = { query: '', baseId: null, pattern: '', quality: 'Обычное', cartridge: '', underbarrel: '', mods: [], name: '', saved: [] };
  const refs = {};

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (v && Array.isArray(v.saved))
        state.saved = v.saved.filter(
          (s) => s && typeof s.ref === 'string' && Array.isArray(s.mods),
        );
    } catch {
      /* пустое хранилище — начинаем с нуля */
    }
  }
  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ saved: state.saved }));
    } catch {
      /* без хранилища список живёт до перезагрузки */
    }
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
  const buildWith = (base, mods) =>
    W.build(base, mods, state.pattern || null, state.quality, state.cartridge || null);
  function previewFor(base, built, name) {
    const removing = state.mods.includes(name);
    try {
      const next = buildWith(base, removing ? state.mods.filter((m) => m !== name) : [...state.mods, name]);
      return previewLine(compare(built, next), removing);
    } catch (e) {
      return previewLine({ error: e.message }, removing);
    }
  }

  function render() {
    const base = state.baseId ? W.weaponById(state.baseId) : null;
    const found = state.query.trim() ? W.search(state.query, 30) : [];
    let built = null,
      error = null;
    if (base)
      try {
        built = W.build(base, state.mods, state.pattern || null, state.quality, state.cartridge || null);
      } catch (e) {
        error = e.message;
      }
    const patterns = base ? W.patternsFor(base) : [];
    const mods = base ? W.attachmentsFor(base) : [];
    refs.stage.innerHTML = `
      <header class="stage-heading"><div class="stage-index">I</div><div><p class="stage-kicker">ARMORIUM</p><h2>Базовое оружие</h2><p>Найдите оружие Арсенала; паттерны и дополнения предлагаются только подходящие.</p></div></header>
      <label>Поиск по Арсеналу<input id="ws-query" value="${esc(state.query)}" placeholder="Лазган, стаб-пистолет, цепной меч…" autocomplete="off"></label>
      ${found.length ? `<div class="workshop-found">${found.map((w) => `<button type="button" class="secondary${w.id === state.baseId ? ' is-active' : ''}" data-ws-base="${esc(w.id)}">${esc(w.name)} <small>${esc(w.sheet)} · ${esc(w.weaponClass)}</small></button>`).join('')}</div>` : ''}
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
      <fieldset class="workshop-mods"><legend>Дополнения</legend>${
        mods
          .map(
            (a) =>
              `<label class="check-row"><input type="checkbox" data-ws-mod="${esc(a.name)}"${state.mods.includes(a.name) ? ' checked' : ''}><span><strong>${esc(a.name)}</strong> <small>${esc(a.group ?? '')}${a.rarity !== null ? ` · редкость ${a.rarity}` : ''}${a.mass && a.mass !== '-' ? ` · ${esc(a.mass)} кг` : ''}</small><br><small class="muted">${esc(a.effect)}</small>${built ? `<br>${previewFor(base, built, a.name)}` : ''}</span></label>`,
          )
          .join('') || '<p class="muted">Подходящих дополнений нет.</p>'
      }</fieldset>${
        (state.mods.includes('Подствольный гранатомёт') || state.pattern === 'Лаз:Аккатран')
          ? `<label>Граната подствольного гранатомёта<select id="ws-underbarrel"><option value="">— не заряжен —</option>${W.underbarrelGrenades()
              .map((g) => `<option value="${esc(g.id)}"${g.id === state.underbarrel ? ' selected' : ''}>${esc(g.name)}</option>`)
              .join('')}</select></label>`
          : ''
      }`
          : ''
      }`;
    refs.summary.innerHTML = built
      ? `<span class="card-eyebrow">ИТОГОВЫЙ ПРОФИЛЬ</span><h3>${esc(state.name || base.name)}</h3>${state.change ? changeTable(state.change) : ''}${profile(built.weapon)}
        ${built.combat.length ? `<h4>В бою</h4><div class="tags">${U.tags(built.combat.map(effectText))}</div>` : ''}
        ${built.sling ? '<p class="small-note">На цепи: выбитое оружие повисает (возврат за СД).</p>' : ''}
        ${built.notes.length ? `<h4>Заметки</h4><ul class="workshop-notes">${built.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${built.open.length ? `<div class="message warning"><strong>Пока не в расчёте (ждёт решения автора):</strong><ul>${built.open.map((o) => `<li>${esc(o.item)}: ${esc(o.what)}</li>`).join('')}</ul></div>` : ''}
        <button type="button" id="ws-save">Сохранить в оружейную</button>`
      : error
        ? `<div class="message error">${esc(error)}</div>`
        : '<p class="muted">Выберите базовое оружие.</p>';
    refs.saved.innerHTML = `<h3>Оружейная <span class="badge">${state.saved.length}</span></h3><p class="small-note">Это оружие уйдёт в KADAT VTT вместе с персонажем («В KADAT VTT» в досье).</p>${
      state.saved
        .map(
          (s, i) =>
            `<article class="workshop-saved"><div><strong>${esc(s.name)}</strong><br><small>${esc(W.weaponById(s.ref)?.name ?? s.ref)}${s.quality ? ` · ${esc(s.quality)}` : ''}${s.cartridge ? ` · ${esc(s.cartridge.split(':').slice(1).join(':'))}` : ''}${s.pattern ? ` · паттерн ${esc(s.pattern.split(':').slice(1).join(':'))}` : ''}${s.mods.length ? ` · ${esc(s.mods.join(', '))}` : ''}</small></div><div><button type="button" class="quiet" data-ws-edit="${i}">Изменить</button><button type="button" class="quiet" data-ws-remove="${i}">Убрать</button></div></article>`,
        )
        .join('') || '<p class="muted">Пусто.</p>'
    }${savedCompare()}`;
  }

  // Сравнение двух сохранённых сборок бок о бок (только просмотр: сборки, черновик и
  // хранилище не меняются). Считает тот же W.build по сохранённым полям.
  const cmpPick = { a: 0, b: 1 };
  function buildSaved(s) {
    const base = W.weaponById(s.ref);
    if (!base) return { error: `нет в Арсенале: ${s.ref}` };
    try {
      return {
        built: W.build(base, [...s.mods], s.pattern ?? null, s.quality ?? 'Обычное', s.cartridge ?? null),
        base,
      };
    } catch (e) {
      return { error: e.message, base };
    }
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

  function buildShell() {
    const footer = document.querySelector('.page-footer');
    if (!footer || document.querySelector('#workshop-view')) return;
    const section = document.createElement('section');
    section.id = 'workshop-view';
    section.className = 'builder-view workshop-view hidden';
    section.innerHTML = `<div class="panel dossier-form"><div class="feature-layout"><div id="workshop-stage"></div><aside id="workshop-summary" class="feature-summary" aria-label="Итоговый профиль оружия"></aside></div></div><section id="workshop-saved" class="panel dossier-section"></section>`;
    footer.insertAdjacentElement('beforebegin', section);
    refs.section = section;
    refs.stage = section.querySelector('#workshop-stage');
    refs.summary = section.querySelector('#workshop-summary');
    refs.saved = section.querySelector('#workshop-saved');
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
        render();
        return;
      }
      if (['ws-pattern', 'ws-quality', 'ws-cartridge'].includes(e.target.id)) state.change = null;
      if (e.target.id === 'ws-pattern') state.pattern = e.target.value;
      else if (e.target.id === 'ws-quality') state.quality = e.target.value;
      else if (e.target.id === 'ws-cartridge') state.cartridge = e.target.value;
      else if (e.target.id === 'ws-underbarrel') state.underbarrel = e.target.value;
      else if (e.target.dataset.wsMod) {
        const name = e.target.dataset.wsMod;
        const base = W.weaponById(state.baseId);
        let before = null;
        try {
          before = buildWith(base, state.mods);
        } catch {
          /* текущая сборка не считается — сравнивать не с чем */
        }
        state.mods = e.target.checked
          ? [...state.mods, name]
          : state.mods.filter((m) => m !== name);
        let after = null;
        try {
          after = buildWith(base, state.mods);
        } catch {
          /* ошибку покажет итоговый профиль */
        }
        state.change =
          before && after
            ? { title: `${e.target.checked ? 'Установлено' : 'Снято'}: ${name}`, cmp: compare(before, after) }
            : null;
        render();
        return;
      } else return;
      render();
    });
    section.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.wsBase) {
        state.baseId = b.dataset.wsBase;
        state.pattern = '';
        state.quality = 'Обычное';
        state.cartridge = '';
        state.underbarrel = '';
        state.mods = [];
        state.name = '';
        state.change = null;
      } else if (b.id === 'ws-save') {
        const base = W.weaponById(state.baseId);
        state.saved.push({
          name: state.name.trim() || base.name,
          ref: state.baseId,
          mods: [...state.mods],
          ...(state.pattern ? { pattern: state.pattern } : {}),
          ...(state.quality !== 'Обычное' ? { quality: state.quality } : {}),
          ...(state.cartridge ? { cartridge: state.cartridge } : {}),
          ...(state.underbarrel && (state.mods.includes('Подствольный гранатомёт') || state.pattern === 'Лаз:Аккатран')
            ? { underbarrel: state.underbarrel }
            : {}),
        });
        persist();
        U.announce('Оружие сохранено в оружейную');
      } else if (b.dataset.wsRemove !== undefined) {
        state.saved.splice(Number(b.dataset.wsRemove), 1);
        persist();
      } else if (b.dataset.wsEdit !== undefined) {
        const [s] = state.saved.splice(Number(b.dataset.wsEdit), 1);
        persist();
        Object.assign(state, {
          change: null,
          baseId: s.ref,
          mods: s.mods,
          pattern: s.pattern ?? '',
          quality: s.quality ?? 'Обычное',
          cartridge: s.cartridge ?? '',
          underbarrel: s.underbarrel ?? '',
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
      ...(s.pattern ? { pattern: s.pattern } : {}),
      ...(s.quality ? { quality: s.quality } : {}),
      ...(s.cartridge ? { cartridge: s.cartridge } : {}),
      ...(s.underbarrel ? { underbarrel: s.underbarrel } : {}),
    }));
})();
