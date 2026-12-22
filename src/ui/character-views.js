(function (root) {
  "use strict";
  const {
    escape: esc,
    number: n,
    signed,
    tags,
    unique,
    meter,
    radar,
    statBars,
  } = root.KadatUI;
  const U = root.KadatUI;
  const statNames = U.statNames;
  const steps = [
    ["Происхождение", "Личность, раса и мир"],
    ["Специальность", "Роль и обязательные выборы"],
    ["Характеристики", "Распределение и переносы"],
    ["Развитие", "Навыки, таланты и опыт"],
    ["Досье", "Проверка и экспорт"],
  ];
  const options = (items, value) =>
    items
      .map(
        (i) =>
          `<option value="${esc(i.id ?? i)}" ${(i.id ?? i) === value ? "selected" : ""}>${esc(i.name ?? i)}${i.xpCost ? ` · ${n(i.xpCost)} ОО` : ""}</option>`,
      )
      .join("");
  const field = (label, body, extra = "") =>
    `<label ${extra}>${esc(label)}${body}</label>`;
  const sectionTitle = (title, subtitle = "") =>
    `<div class="section-heading"><div><h3>${esc(title)}</h3>${subtitle ? `<p class="muted">${esc(subtitle)}</p>` : ""}</div></div>`;
  const sourcePanel = (id, title, status, content, open = false) =>
    `<details class="source-panel" data-detail="${id}" ${open ? "open" : ""}><summary data-focus="${id}"><strong>${esc(title)}</strong>${status ? `<small>${esc(status)}</small>` : ""}</summary><div>${content}</div></details>`;
  function uniqueFeature(f) {
    return `<article class="feature-card"><strong>${esc(f.name)} <span class="badge">${n(f.rating)}</span></strong><p class="muted">${esc(f.resourceName ?? "")}</p><p>${esc(f.accumulation ?? f.text ?? f.description ?? "")}</p>${(f.spending ?? []).map((r) => `<details><summary>${esc(r.name)}</summary><p class="detail-body">${esc(r.text)}</p></details>`).join("")}</article>`;
  }
  function originCard(title, entry, kind) {
    const modifiers = Object.entries(entry.statModifiers ?? {})
      .filter(([, v]) => v)
      .map(([s, v]) => `${s} ${signed(v)}`);
    return `<article class="origin-card"><div class="card-eyebrow">${esc(title)}</div><h3>${esc(entry.name)}</h3><div class="tags">${tags(kind === "race" ? [`${n(entry.startingXp * entry.xpMultiplier)} стартовых ОО`, `${entry.woundBonus >= 0 ? "+" : ""}${entry.woundBonus} к ранам`] : [...modifiers, `Раны ${signed(entry.woundBonus ?? 0)}`])}</div><details data-detail="origin-${kind}"><summary>Описание, навыки и особенности</summary><div class="detail-body"><p>${esc(entry.description ?? "")}</p><h4>Навыки</h4><div class="tags">${tags(entry.skills ?? [])}</div><h4>Таланты</h4><div class="tags">${tags(entry.talents ?? [])}</div><h4>Особенности</h4><div class="tags">${tags(entry.traits ?? [])}</div>${(entry.uniqueFeatures ?? []).map(uniqueFeature).join("")}${(entry.specialRules ?? []).map((r) => `<h4>${esc(r.name)}</h4><p>${esc(r.text)}</p>`).join("")}</div></details></article>`;
  }
  function grantHint(grants, type, name) {
    const { skillKey, expandTalent, key } = root.KadatCharacter;
    const sources = type === "skill"
      ? grants.skills.get(skillKey(name))
      : type === "talent"
        ? expandTalent(name).flatMap((value) => grants.talents.get(key(value)) ?? [])
        : [];
    return sources?.length ? `Уже есть · ${[...new Set(sources)].join(", ")}` : "";
  }
  const optionHint = (hint) => hint ? ` data-picker-hint="${esc(hint)}"` : "";
  function choiceHint(grants, choice, kind, value) {
    const type = choice.type ?? choice.kind;
    let name = value;
    if (choice.template && (kind === "race" || (kind === "specialty" && type.endsWith("Text")))) {
      const { key } = root.KadatCharacter;
      const prefix = key(choice.template.split("{value}")[0]);
      if (kind === "race" || !prefix || !key(value).startsWith(prefix))
        name = choice.template.replace("{value}", value);
    }
    return optionHint(grantHint(grants, type.replace(/Text$/, ""), name));
  }
  function ownedGrants(c, grants) {
    const entries = [
      ...[...c.skills].map(([name, bonus]) => [`${name} +${bonus}`, grants.skills.get(root.KadatCharacter.skillKey(name))]),
      ...[...new Set(c.talents)].map(name => [name, grants.talents.get(root.KadatCharacter.key(name))]),
    ];
    return entries.length ? `<details class="owned-grants" data-detail="owned-grants"><summary>Уже есть навыки и таланты</summary><ul>${entries.map(([name, sources]) => `<li>${esc(name)}${sources?.length ? ` <small>${esc(sources.join(", "))}</small>` : ""}</li>`).join("")}</ul></details>` : "";
  }
  function choiceFields(choices, values, kind, grants) {
    if (!choices.length) return "";
    return `<section class="choices-section"><div class="section-heading"><h3>Выборы ${kind === "race" ? "расы" : kind === "world" ? "родного мира" : "специальности"}</h3><span class="badge">Обязательно</span></div><div class="choice-grid">${choices
      .map((c) => {
        const count = c.count ?? 1,
          pool = c.poolOptions ?? c.options;
        const selected =
          kind === "race"
            ? (values[c.id] ?? [])
            : c.poolOptions
              ? String(values[c.id] ?? "")
                  .split(";")
                  .map((v) => v.trim())
              : [values[c.id] ?? ""];
        if (pool)
          return `<fieldset class="choice-field" data-error-field="${kind}:${esc(c.id)}" ${count > 1 ? `data-console-group="${kind}:${esc(c.id)}"` : ""}><legend>${esc(c.label)}</legend>${Array.from({ length: count }, (_, i) => field(count > 1 ? `Вариант ${i + 1}` : "Выбор", `<select data-choice-kind="${kind}" data-choice="${esc(c.id)}" data-index="${i}" data-focus="${kind}-${esc(c.id)}-${i}"><option value="">— Выберите —</option>${pool.map((o) => `<option value="${esc(o)}"${choiceHint(grants, c, kind, o)} ${selected[i] === o ? "selected" : ""} ${selected.some((v, j) => j !== i && v === o) ? "disabled" : ""}>${esc(o)}</option>`).join("")}</select>`)).join("")}</fieldset>`;
        return field(
          c.label,
          `<textarea rows="2" data-choice-kind="${kind}" data-choice="${esc(c.id)}" data-focus="${kind}-${esc(c.id)}" placeholder="${esc(c.placeholder ?? "Варианты через ;")}">${esc(values[c.id] ?? "")}</textarea><small>Укажите ${count} ${count === 1 ? "вариант" : "варианта"}. Свободный ввод из исходного правила.</small>`,
          `data-error-field="${kind}:${esc(c.id)}"`,
        );
      })
      .join("")}</div></section>`;
  }
  function regimentChoices(d, c, grants) {
    return `<div class="choice-grid">${(
      c.world.regimentMechanics?.choices ?? []
    )
      .map((choice) => {
        const value = d.regimentChoices[choice.id];
        if (choice.kind === "stat")
          return `<fieldset class="choice-field" data-error-field="regiment:${esc(choice.id)}"><legend>${esc(choice.label)} · ${signed(choice.bonus)}</legend><p class="muted">Выберите ${choice.choose}</p><div class="stat-choice-list">${choice.options.map((s) => `<label><input type="checkbox" data-regiment-choice="${esc(choice.id)}" value="${esc(s)}" ${(value ?? []).includes(s) ? "checked" : ""}><span>${esc(s)}</span></label>`).join("")}</div></fieldset>`;
        const control = choice.kind.startsWith("free-")
          ? `<input data-regiment-choice="${esc(choice.id)}" data-focus="reg-${esc(choice.id)}" value="${esc(value ?? "")}" placeholder="${esc(choice.placeholder ?? "")}">`
          : `<select data-regiment-choice="${esc(choice.id)}" data-focus="reg-${esc(choice.id)}"><option value="">— Выберите —</option>${choice.options
              .map((o) => {
                const v =
                  choice.kind === "stat-option"
                    ? `${o.stat}:${o.bonus}`
                    : o.value;
                return `<option value="${esc(v)}"${choiceHint(grants, choice, "regiment", v)} ${value === v ? "selected" : ""}>${choice.kind === "stat-option" ? `${esc(o.stat)} ${signed(o.bonus)}` : esc(o.value)}</option>`;
              })
              .join("")}</select>`;
        return field(
          choice.label,
          control,
          `data-error-field="regiment:${esc(choice.id)}"`,
        );
      })
      .join("")}</div>`;
  }
  function origin(d, c, engine, ui, data) {
    const saved = ui.regiments, grants = engine.grantSources(d);
    return `<div data-station-pages="origin"><section data-station-page="Данные"><div class="form-grid form-grid-two console-identity">
      ${field("Имя персонажа", `<input id="character-name" data-field="name" maxlength="500" value="${esc(d.name)}" placeholder="Как зовут вашего персонажа?" autocomplete="off">`)}
      ${field(
        "Пол",
        `<select id="gender" data-field="gender">${options(
          [
            { id: "unspecified", name: "Не указан" },
            { id: "male", name: "Мужской" },
            { id: "female", name: "Женский" },
          ],
          d.gender,
        )}</select>`,
      )}
      ${field("Раса", `<select id="race" data-field="raceId">${options(data.races, d.raceId)}</select>`)}
      ${field("Источник происхождения", `<select id="character-origin-source" data-field="originSource"><option value="ready" ${d.originSource === "ready" ? "selected" : ""}>Родной мир из каталога</option><option value="regiment" ${d.originSource === "regiment" ? "selected" : ""}>Мой сформированный полк</option></select>`)}
      ${d.originSource === "regiment" ? field("Сохранённый полк", `<select id="character-regiment-select" data-field="regimentId"><option value="">— Выберите полк —</option>${options(saved, d.regiment?.id)}</select>`) : field("Родной мир", `<select id="homeworld" data-field="worldId">${options(data.homeworlds, d.worldId)}</select>`)}
      ${d.originSource === "regiment" ? `<div class="inline-actions"><button type="button" class="secondary" data-open-mode="regiment">Создать полк</button>${d.regiment ? '<button type="button" class="quiet" data-delete-regiment>Удалить сохранённый полк</button>' : ""}</div>` : ""}
    </div></section>
    <section data-station-page="Выборы">${ownedGrants(c, grants)}${choiceFields(c.race.choices ?? [], d.raceChoices, "race", grants)}${d.originSource === "regiment" ? regimentChoices(d, c, grants) : choiceFields(c.world.choices ?? [], d.homeworldChoices, "world", grants)}</section>
    <section data-station-page="Сведения"><div class="origin-grid">${originCard("РАСА", c.race, "race")}${originCard(d.originSource === "regiment" ? "ПОЛК" : "РОДНОЙ МИР", c.world, "world")}</div></section></div>`;
  }
  function regimentGear(d, c, ui) {
    const mechanics = c.world.regimentMechanics;
    const K = root.KadatStartingKit;
    if (!K || !root.KadatWorkshop || !mechanics || (!mechanics.mainGear && !mechanics.gearSlots.length)) return "";
    const rules = root.KADAT_REGIMENT_CHARACTER_LINK_INTERNALS;
    const catalogue = { byId: K.byId, weaponById: root.KadatWorkshop.weaponById };
    const selections = d.regimentChoices;
    const main = mechanics.mainGear;
    const select = (id, label, entries, emptyMessage = "") => field(label,
      `<select${entries.length ? "" : ` data-picker-empty="${esc(emptyMessage)}"`} data-regiment-gear-choice="${esc(id)}" data-focus="regiment-gear-${esc(id)}"><option value="">— Выберите —</option>${entries.map(({ value, name }) =>
        `<option value="${esc(value)}"${selections[id] === value ? " selected" : ""}>${esc(name)}</option>`).join("")}</select>`);
    const query = ui.regimentGearSearch.trim();
    const group = { count: 1, maxRarity: 2, upgrades: {} };
    const supply = query ? K.search(group, query, 2000) : null;
    const primitive = main ? K.search(group, "ХТХ и примитив", 2000) : [];
    const slotSelect = (slot, items, label = slot.label) => {
      const current = rules.gearCandidate(slot, selections[slot.id], catalogue);
      const options = new Map(current ? [[current.id, current]] : []);
      for (const item of items)
        if (rules.gearCandidate(slot, item.id, catalogue)) options.set(item.id, item);
      return select(slot.id, label, [...options.values()].map((item) => ({
        value: item.id, name: `${item.name} · ${item.sheet}`,
      })), query && slot.rarity !== undefined
        ? "По этому фильтру нет предметов нужной доступности."
        : "Для этой позиции нет допустимых предметов в Арсенале.");
    };
    const mainLabels = ["Боевой дробовик и 4 магазина", "Одно двуручное", "Два одноручных"];
    const mainChoices = main ? `${select(main.id, "Главное оружие ударной пехоты",
      main.options.map(({ value }, index) => ({ value, name: mainLabels[index] })))}
      ${rules.mainGearSlots(main, selections[main.id]).map((slot) => slotSelect(slot, primitive)).join("")}
      ${selections[main.id] === main.legacy ? '<p class="small-note">Уточните сохранённый вариант главного оружия.</p>' : ""}
      <p class="small-note">Для выбора рукопашного оружия доступны подтверждённые профили Арсенала, «ХТХ и примитив», строки 4–22.</p>` : "";
    const purchases = mechanics.gearSlots.length ? `
      <p class="small-note">Дополнительные предметы выбираются по решению ведущего. Для каждой позиции показаны предметы с указанной доступностью.</p>
      ${field("Поиск полкового снаряжения в Арсенале", `<input type="search" data-ui="regimentGearSearch" data-focus="regiment-gear-search" value="${esc(ui.regimentGearSearch)}">`)}
      ${mechanics.gearSlots.map((slot) => slotSelect(slot, supply ?? K.gearAtRarity?.(slot.rarity) ?? [],
        mechanics.gearSlots.filter((entry) => entry.label === slot.label).length > 1
          ? `${slot.label} · ${mechanics.gearSlots.filter((entry) => entry.label === slot.label).indexOf(slot) + 1}`
          : slot.label)).join("")}` : "";
    const selectedSupply = mechanics.gearSlots.filter((slot) =>
      rules.gearCandidate(slot, selections[slot.id], catalogue)).length;
    return `<div class="equipment-preview">
      ${mechanics.gearSlots.length ? `<p class="small-note">Выбрано по снабжению: ${selectedSupply}/${mechanics.gearSlots.length}.</p>` : ""}
      ${mainChoices}${purchases}
      <details data-detail="regiment-equipment-list">
        <summary data-focus="regiment-equipment-list">Текущая полковая выдача</summary>
        ${U.equipment([["Полк", c.world.equipment]])}
      </details></div>`;
  }
  function specialty(d, c, engine, ui) {
    const grants = engine.grantSources(d);
    const catalog = engine.specialties(d),
      query = ui.specialtySearch.toLocaleLowerCase("ru-RU");
    const filtered = catalog.filter((s) =>
      `${s.name} ${s.category ?? ""}`
        .toLocaleLowerCase("ru-RU")
        .includes(query),
    );
    const byCategory = new Map();
    for (const entry of catalog) {
      const category = entry.category ?? 'Без назначения';
      if (!byCategory.has(category)) byCategory.set(category, []);
      byCategory.get(category).push(entry);
    }
    const grouped = [...byCategory]
      .map(
        ([category, entries]) =>
          `<optgroup label="${esc(category)}">${options(entries, d.specialtyId)}</optgroup>`,
      )
      .join('');
    const regiment = regimentGear(d, c, ui);
    const racial = startingKit(d, c, ui);
    const kit = kitSummary(d, c);
    const kitCounts = kit?.groups.map(({ group, picks }) => `${picks.length}/${group.count}`).join(" · ");
    return `<div data-station-pages="role"><section data-station-page="Назначение">${field('Специальность', `<select id="specialty" data-field="specialtyId">${grouped}</select>`)}
      <details class="catalog-disclosure" data-detail="specialty-catalog"><summary data-focus="specialty-catalog">Каталог специальностей</summary><div>
      ${field('Найти специальность', `<input type="search" id="specialty-search" data-ui="specialtySearch" value="${esc(ui.specialtySearch)}" placeholder="Название или категория">`)}
      <div class="specialty-picker">${filtered.map((s) => `<button type="button" class="specialty-tile ${s.id === d.specialtyId ? 'selected' : ''}" data-select-specialty="${esc(s.id)}" aria-pressed="${s.id === d.specialtyId}"><strong>${esc(s.name)}</strong><span>${s.xpCost ? n(s.xpCost) + ' ОО' : 'Без стоимости'}</span></button>`).join('') || '<p>Ничего не найдено.</p>'}</div></div></details>
      </section><section data-station-page="Выборы роли">${ownedGrants(c, grants)}
      ${choiceFields(c.specialty.choices ?? [], d.specialtyChoices, "specialty", grants)}</section>
      <section data-station-page="Снаряжение" class="specialty-area" aria-labelledby="source-heading">
      <h3 id="source-heading">Снаряжение</h3>
      ${regiment ? sourcePanel("equipment-regiment", "Полк", "", regiment, true) :
        c.regiment ? sourcePanel("equipment-regiment", "Полк", "Штатная выдача", U.equipment([["Полк", c.world.equipment]])) : ""}
      ${racial ? sourcePanel("equipment-race", "Раса", kitCounts ? `Выбрано ${kitCounts}` : "", racial, !regiment) : ""}
      ${sourcePanel("equipment-specialty", "Специальность", c.specialty.name, U.equipment([["Специальность", c.specialty.equipment]]))}
      </section>
      <section data-station-page="Сведения">${originCard('НАЗНАЧЕНИЕ', c.specialty, 'specialty')}</section></div>`;
  }
  // Стартовое снаряжение расы (решения автора 2026-12-03): именные вещи сверх выбора и
  // выбор предметов Арсенала по группам строки «Снаряжение» листа «Кадат (Персонаж)».
  // Допуск и качество проверяет общий модуль правил (window.KadatStartingKit).
  const QUALITIES = ["Низкое", "Обычное", "Хорошее", "Лучшее"];
  function kitPicks(d, kit) {
    const s = d.startingKit;
    const ok =
      s &&
      typeof s === "object" &&
      s.race === kit.race &&
      Array.isArray(s.picks);
    return kit.groups.map((g, i) =>
      (ok && Array.isArray(s.picks[i]) ? s.picks[i] : [])
        .map((p, index) => p && { ...p, index })
        .filter(
          (p) => p && typeof p.id === "string" && (p.quality === null || QUALITIES.includes(p.quality)),
        )
        .slice(0, 50)
        .map((p) => ({
          id: p.id, quality: p.quality, index: p.index, installed: p.installed === true,
          side: Object.hasOwn(root.KadatAugmetics.sides, p.side) ? p.side : null,
          enduranceAtInstall: Number.isInteger(p.enduranceAtInstall) ? p.enduranceAtInstall : null,
        })),
    );
  }
  const kitItem = (item) =>
    item && {
      id: item.id,
      kind: item.kind,
      name: item.name,
      sheet: item.sheet,
      rarity: item.rarity,
      massKg: item.massKg,
      massText: item.massText,
    };
  // «Механика к100», «Кадат (Персонаж)» B63. Keep the unresolved armour as a named issue.
  const astartesArmour = "СБ Астартес обычного качества (1 комплект мк4-8)";
  const astartesKitText =
    `${astartesArmour}, Болтер и болт-пистолет Астартес, боевой нож астартес, 8 предметов редкости до 2 вкл. Из них 2 хорошего качества, 1 лучшего. Вокс-бусина.`;
  function raceKit(c, catalog) {
    if (c.race.id === "human") return { ...catalog, cell: "A38:B38" };
    if (c.race.id !== "astartes") return catalog;
    return {
      ...catalog,
      cell: "A63:B63",
      text: astartesKitText,
      named: [astartesArmour, "Болтер и болт-пистолет Астартес", "боевой нож астартес", "Вокс-бусина"],
    };
  }
  /** The race kit with the player's picks checked; null without a kit line or rules bundle. */
  function kitSummary(d, c) {
    const K = root.KadatStartingKit;
    const fromCatalog = K && K.forRace(c.race.name);
    if (!fromCatalog) return null;
    const kit = raceKit(c, fromCatalog);
    const picks = kitPicks(d, kit);
    return {
      kit,
      named: kit.named.map((text) => {
        if (c.race.id === "astartes" && text === astartesArmour)
          return { text, name: text, quality: "Обычное", item: null };
        const r = K.named(text);
        return {
          text,
          name: r.name,
          quality: r.quality,
          item: kitItem(r.item),
        };
      }),
      groups: kit.groups.map((group, i) => {
        const check = K.check(group, picks[i]);
        let known = 0;
        return {
          group,
          check:
            c.race.id === 'human'
              ? {
                  ...check,
                  problems: check.problems.filter(
                    (p) => p.code !== 'count' || picks[i].length > group.count,
                  ),
                }
              : check,
          picks: picks[i].map((p) => {
            const item = K.byId(p.id);
            return {
              ...p,
              item: kitItem(item),
              result: item ? check.picks[known++] : null,
              qualities: K.admissible(group, p.id),
            };
          }),
        };
      }),
    };
  }
  function augmetics(d, c) {
    const sum = kitSummary(d, c);
    return sum?.groups.flatMap(({ picks, group: { count } }, group) =>
      picks.flatMap((pick) => {
        const item = root.KadatStartingKit.augmetic(pick.id);
        if (!item || !pick.result?.admitted || pick.index >= count) return [];
        const quality = pick.quality === "Низкое" ? "Плохое качество" : pick.quality;
        const description = [
          item.description,
          item.fields[quality],
          item.fields["Эффекты"],
          item.fields["Свойства"],
          item.fields["Уход"] && `Уход: ${item.fields["Уход"]}`,
        ].filter(Boolean).join(" ");
        return [{ ...pick, group, name: pick.item.name, description, row: item.source.row }];
      }),
    ) ?? [];
  }
  function augmeticsPanel(d, c) {
    const picks = augmetics(d, c);
    if (!picks.length) return "";
    const result = root.KadatAugmetics.calculate(picks, c.stats, c);
    return `<fieldset class="equipment-preview"><legend>Аугметика</legend>
      <p class="small-note">Отметьте установку или снятие после операции. Проверки и восстановление по «Арсеналу», Аугметика A3, ведутся за столом.</p>
      ${picks.map((p) => `<article class="augmetic-record">
        <h4>${esc(p.name)} <small>· ${esc(p.quality)}</small></h4>
        <span class="small-note">${p.installed ? "Установлен" : "Не установлен"}</span>
        ${root.KadatAugmetics.area(p.row) ? `<label>Сторона · ${esc(p.name)}
          <select data-augmetic-side="${p.group}:${p.index}"><option value="">Не выбрана</option>
          ${Object.entries(root.KadatAugmetics.sides).map(([id, label]) =>
            `<option value="${id}"${p.side === id ? " selected" : ""}>${label}</option>`).join("")}</select>
        </label>` : ""}
        ${p.installed && root.KadatAugmetics.area(p.row) && p.enduranceAtInstall === null
          ? `<label>бВН при установке<input type="number" step="1" data-augmetic-endurance="${p.group}:${p.index}"></label>` : ""}
        <button type="button" class="quiet" data-focus="augmetic-${p.group}-${p.index}" data-augmetic="${p.group}:${p.index}">${p.installed ? "Отметить снятие" : "Отметить установку"}</button>
        <details data-detail="augmetic-${p.group}-${p.index}-${p.installed ? "installed" : "owned"}" ${p.installed ? "open" : ""}>
          <summary data-focus="augmetic-info-${p.group}-${p.index}">Эффекты и описание</summary>
          <div class="detail-body">${(result.dossierRows.get(p) ?? []).map((effect) => `<p>${esc(effect)}</p>`).join("")}
          ${p.description ? `<p>${esc(p.description)}</p>` : ""}</div>
        </details>
      </article>`).join("")}
      ${Object.entries(result.changes).map(([stat, delta]) =>
        `<p>${esc(stat)}: ${n(c.stats[stat])} ${signed(delta)} = ${n(result.stats[stat])}</p>`).join("")}
      </fieldset>`;
  }
  const rarityText = (v) =>
    v === null || v === undefined ? "—" : v < 0 ? `−${-v}` : String(v);
  const massText = (item) =>
    item.massKg !== null
      ? `${String(item.massKg).replace(".", ",")} кг`
      : item.massText || "—";
  function startingKit(d, c, ui) {
    const sum = kitSummary(d, c);
    if (!sum) return "";
    const K = root.KadatStartingKit;
    const named = sum.named
      .map(
        (x) =>
          `<li><strong>${esc(x.name)}</strong>${x.quality ? ` · ${esc(x.quality)}` : ""} <small class="muted">${x.item ? `${esc(x.item.sheet)} · редкость ${rarityText(x.item.rarity)}` : "нет однозначной позиции в Арсенале — передаётся названием"}</small></li>`,
      )
      .join("");
    const groups = sum.groups
      .map(({ group, check, picks }, gi) => {
        const sheets = group.categories ?? [
          'Лаз',
          'Стаб и РПУ',
          'ХТХ и примитив',
          'Броня',
          'Инструменты и снаряжение',
          'Химия',
        ];
        const category = sheets.includes(ui.kitCategory) ? ui.kitCategory : '';
        const label = sheets
          .map((sheet) => `<option ${sheet === category ? 'selected' : ''}>${esc(sheet)}</option>`)
          .join('');
        const used = (q) => picks.filter((p) => p.quality === q).length;
        const full = picks.length >= group.count;
        const rows = picks
          .map((p, pi) => {
            const choices = p.qualities.includes(p.quality)
              ? p.qualities
              : [p.quality, ...p.qualities];
            const qualityOptions = choices
              .map((q) => {
                const limit = group.upgrades[q];
                const disabled =
                  c.race.id === 'human' &&
                  q !== p.quality &&
                  Number.isInteger(limit) &&
                  used(q) >= limit;
                return `<option ${q === p.quality ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${q}</option>`;
              })
              .join('');
            return `<tr><th>${esc(p.item ? p.item.name : p.id)}<small class="muted"> ${p.item ? esc(p.item.sheet) : 'нет в Арсенале'}</small></th><td data-label="Редкость">${p.result ? `${rarityText(p.item.rarity)}${p.result.finalRarity !== p.item.rarity ? ` → ${rarityText(p.result.finalRarity)}` : ''}` : '—'}</td><td data-label="Масса">${p.item ? esc(massText(p.item)) : '—'}</td><td>${p.quality === null ? '—' : `<select data-kit-quality="${gi}:${pi}" aria-label="Качество: ${esc(p.item ? p.item.name : p.id)}">${qualityOptions}</select>`}</td><td><button type="button" class="quiet" data-kit-remove="${gi}:${pi}">Убрать</button></td></tr>`;
          })
          .join('');
        const query = ui.kitSearch ?? '';
        const results = query.trim()
          ? K.search(group, query, 20)
          : category
            ? K.search(group, category, 2000).filter((r) => r.sheet === category)
            : [];
        const found = results
          .map((r) => {
            const reason =
              r.qualities.includes(null)
                ? "допуск без числовой редкости"
                : r.rarity === null
                ? "редкость не определена"
                : !r.qualities.length
                  ? `редкость ${rarityText(r.rarity)} выше потолка`
                  : r.qualities.length === 1
                    ? "только в низком качестве"
                    : "";
            return `<li><span><strong>${esc(r.name)}</strong> <small class="muted">${esc(r.sheet)} · редкость ${rarityText(r.rarity)} · ${esc(massText(r))}${reason ? ` · ${reason}` : ""}</small></span><button type="button" class="secondary" data-kit-add="${gi}" data-kit-id="${esc(r.id)}" ${full || !r.qualities.length ? "disabled" : ""}>Добавить</button></li>`;
          })
          .join('');
        return `<div class="kit-group" data-kit-group="${gi}"><p><strong>${esc(group.text)}</strong>${group.note ? ` <small class="muted">(${esc(group.note)} — примечание, без эффекта)</small>` : ''}</p>
          <p class="small-note">Выбрано ${picks.length} из ${group.count} · «Хорошее» ${used('Хорошее')}/${group.upgrades.Хорошее} · «Лучшее» ${used('Лучшее')}/${group.upgrades.Лучшее} · потолок по базовой редкости ${rarityText(group.maxRarity)} включительно</p>
          ${rows ? `<div class="table-scroll"><table class="result-table kit-picks"><thead><tr><th>Предмет</th><th>Редкость</th><th>Масса</th><th>Качество</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
          ${check.problems.length ? `<ul class="kit-problems">${check.problems.map((x) => `<li>${esc(x.message)}</li>`).join('')}</ul>` : ''}
          ${field('Раздел Арсенала', `<select data-ui="kitCategory" data-focus="kit-category-${gi}"><option value="">— Выберите раздел —</option>${label}</select>`)}
          ${field('Поиск по всему Арсеналу', `<input type="search" data-ui="kitSearch" value="${esc(query)}" placeholder="Название, лист или раздел">`)}
          ${found ? `<ul class="kit-results">${found}</ul>` : query.trim() || category ? '<p>Ничего не найдено.</p>' : ''}</div>`;
      })
      .join("");
    return `<section class="equipment-preview starting-kit" aria-label="Стартовые предметы расы"><h4>Стартовые предметы расы <small class="muted">«Кадат (Персонаж)» ${esc(sum.kit.cell)}</small></h4>
      ${named ? `<p>Выдаётся сверх выбора:</p><ul class="kit-named">${named}</ul>` : ""}
      ${c.race.id === "astartes" ? '<p class="small-note">Конкретная модель Mk IV–VIII не задана. В VTT переносится запись о выдаче без профиля брони.</p>' : ""}
      ${groups}${sum.kit.unparsed.length ? `<p class="small-note">Не разобрано: ${esc(sum.kit.unparsed.join("; "))}</p>` : ""}
      <p class="small-note">Качество оружия передаётся в VTT как в мастерской; у прочих предметов качество пока без игровых эффектов.</p></section>`;
  }
  function stats(d, c, engine, ui, data) {
    const fixed = c.race.fixedGeneration,
      spent = Object.values(d.plannedAdditions).reduce((a, b) => a + b, 0),
      limit = c.race.redistributionCount ?? 2,
      transferValue = c.race.redistributionValue ?? 5;
    const generationReady = !engine
      .validate(d, { baseOnly: true })
      .some((e) => e.step === 2 && e.field !== "transfers");
    return `${fixed ? '<div class="message">Характеристики зафиксированы формуляром ксено-расы. Дополнительное распределение и бросок не требуются.</div>' : `<div class="generation-toolbar">${field("Метод определения", `<select id="generation-mode" data-field="mode"><option value="planned" ${d.mode === "planned" ? "selected" : ""}>Распределить ${c.race.plannedPoints} очков</option><option value="random" ${d.mode === "random" ? "selected" : ""}>Бросить 2к10</option></select>`)}${d.mode === "random" ? '<button type="button" id="roll-button" data-roll>Бросить 2к10 ↻</button>' : ""}</div>${d.mode === "planned" ? `<div class="allocation-ledger">${meter("Распределено", spent, c.race.plannedPoints, spent > c.race.plannedPoints ? "red" : "teal")}<p id="points-status">Осталось <strong>${n(c.race.plannedPoints - spent)}</strong> · не более ${c.race.maxPerStat} в характеристику до переносов</p></div>` : '<p class="muted">Каждая характеристика определяется отдельным броском 2к10.</p>'}`}
    <p class="scale-caption">Шкала характеристик: 0–${U.statScale(c.stats)}. Это масштаб отображения, не игровой предел.</p><div class="stats-grid">${data.stats
      .map((stat) => {
        const b = c.breakdown[stat];
        return `<article class="stat-card ${d.pendingTransferFrom === stat ? "transfer-source" : ""}"><div class="stat-title"><abbr title="${esc(statNames[stat])}">${stat}</abbr><small>бонус ${Math.floor(c.stats[stat] / 10)}</small></div><strong class="stat-total">${n(c.stats[stat])}</strong><span class="stat-fullname">${esc(statNames[stat])}</span>${U.segments(c.stats[stat], U.statScale(c.stats), statNames[stat])}${!fixed && d.mode === "planned" ? `<label class="stat-input-label">Вложено<input inputmode="decimal" type="number" min="0" max="${c.race.maxPerStat}" step="any" data-stat="${stat}" data-focus="stat-${stat}" value="${d.plannedAdditions[stat]}" aria-label="Очки в ${stat}"></label>` : !fixed ? `<span class="roll-value">2к10: ${d.rolls[stat] || "—"}</span>` : ""}<details data-detail="stat-${stat}"><summary>Из чего складывается</summary><dl class="breakdown"><div><dt>База расы</dt><dd>${n(b.base)}</dd></div><div><dt>Родной мир / полк</dt><dd>${signed(b.world)}</dd></div><div><dt>Специальность</dt><dd>${signed(b.specialty)}</dd></div><div><dt>Генерация и переносы</dt><dd>${signed(b.generation)}</dd></div><div><dt>Развитие</dt><dd>${signed(b.advancement)}</dd></div><div class="breakdown-total"><dt>Итого</dt><dd>${n(c.stats[stat])}</dd></div></dl></details>${!fixed ? `<div class="transfer-buttons"><button type="button" class="secondary" data-transfer-from="${stat}" aria-label="Перенести ${transferValue} из ${stat}" ${!generationReady || d.transfers.length >= limit ? "disabled" : ""}>−${transferValue}</button><button type="button" class="secondary" data-transfer-to="${stat}" aria-label="Перенести ${transferValue} в ${stat}" ${!generationReady || !d.pendingTransferFrom || d.pendingTransferFrom === stat || d.transfers.length >= limit ? "disabled" : ""}>+${transferValue}</button></div>` : ""}</article>`;
      })
      .join("")}</div>
      ${fixed ? "" : `<section class="transfer-panel"><div class="section-heading"><h3>Переносы <span class="badge">${d.transfers.length} / ${limit}</span></h3><div class="inline-actions"><button class="quiet" type="button" data-cancel-transfer ${!d.pendingTransferFrom ? "disabled" : ""}>Отменить выбор</button><button class="secondary" type="button" data-undo-transfer ${!d.transfers.length ? "disabled" : ""}>Отменить перенос</button></div></div><p>${d.pendingTransferFrom ? `Выбран источник ${d.pendingTransferFrom}. Нажмите +${transferValue} у получателя.` : `Сначала завершите генерацию, затем выберите −${transferValue} у источника и +${transferValue} у получателя.`}</p><div class="transfer-history">${tags(d.transfers.map((t) => `${t.from} −${transferValue} → ${t.to} +${transferValue}`))}</div></section>`}`;
  }
  function talentOption(t, ui, adv, engine, grants) {
    if (!t.option) return "";
    const value = ui.talentOptions[t.id] ?? "",
      o = t.option;
    let values = o.values ?? o.options ?? [];
    if (o.type === "pool" && o.pool) values = adv.pools[o.pool] ?? values;
    if (o.type === "pool" || o.type === "select")
      return field(
        o.label ?? "Специализация",
        `<select data-talent-option="${esc(t.id)}" data-focus="talent-${esc(t.id)}"><option value="">— Выберите —</option>${values.map((item) => `<option value="${esc(item)}"${optionHint(grantHint(grants, "talent", engine.talentName(t, item)))}${item === value ? " selected" : ""}>${esc(item)}</option>`).join("")}</select>`,
      );
    return field(
      o.label ?? "Специализация",
      `<input data-talent-option="${esc(t.id)}" data-focus="talent-${esc(t.id)}" value="${esc(value)}" placeholder="${esc(o.placeholder ?? "Укажите специализацию")}">`,
    );
  }
  function advancement(d, c, engine, ui, data, adv) {
    const ready = !engine.validate(d, { baseOnly: true }).length,
      tab = ui.advancementTab;
    const grants = engine.grantSources(d);
    const header = `${U.xpSummary(c)}${!ready ? '<div class="message warning">Для покупок завершите обязательные выборы и характеристики. Каталог можно просматривать сейчас.</div>' : ""}
      <div class="subtabs" role="group" aria-label="Раздел развития">${[
        ["stats", "Характеристики"],
        ["skills", "Навыки"],
        ["talents", "Таланты"],
        ["purchases", "Мои покупки"],
      ]
        .map(
          ([id, label]) =>
            `<button class="${id === tab ? "is-active" : ""}" type="button" data-adv-tab="${id}" aria-pressed="${id === tab}">${label}</button>`,
        )
        .join("")}</div>`;
    if (tab === "stats")
      return (
        header +
        `<div class="adv-stat-grid">${data.stats
          .map((s) => {
            const count = d.advancement.characteristics[s],
              cost = engine.characteristicCost(count);
            return `<article class="advance-card"><span class="card-eyebrow">${esc(statNames[s])}</span><div class="advance-values"><strong>${s} ${n(c.stats[s])}</strong><span>→ ${n(c.stats[s] + 5)}</span></div><p>Куплено: +${count * 5}</p>${U.segments(c.stats[s], U.statScale(c.stats), statNames[s])}<p class="availability ${!ready || c.availableXp < cost ? "warning" : ""}">${!ready ? "Завершите обязательные выборы" : c.availableXp < cost ? `Не хватает ${n(cost - c.availableXp)} ОО` : "Доступно к приобретению"}</p><div class="inline-actions"><button type="button" class="quiet" data-action="undoCharacteristic" data-stat="${s}" ${!count ? "disabled" : ""}>Отменить</button><button type="button" data-action="buyCharacteristic" data-stat="${s}" ${!ready || c.availableXp < cost ? "disabled" : ""}>+5 · ${n(cost)} ОО</button></div></article>`;
          })
          .join("")}</div>`
      );
    if (tab === "skills") {
      const skill =
          adv.skills.find((s) => s.name === ui.skillName) ?? adv.skills[0],
        specializations = skill.specializations ?? [];
      const custom = ui.skillSpecialization.includes("#Имя");
      const option = custom
        ? ui.skillCustom.trim()
          ? ui.skillSpecialization.replace("#Имя", ui.skillCustom.trim())
          : ""
        : ui.skillSpecialization;
      const name = specializations.length
          ? option
            ? `${skill.name} (${option})`
            : ""
          : skill.name,
        p = name ? engine.skillState(d, name) : null;
      return (
        header +
        `<div class="purchase-panel"><div class="form-grid form-grid-two">${field(
          "Навык",
          `<select id="adv-skill-name" data-ui="skillName">${adv.skills.map((item) => `<option value="${esc(item.name)}"${item.specializations?.length ? "" : optionHint(grantHint(grants, "skill", item.name))}${item.name === skill.name ? " selected" : ""}>${esc(item.name)}</option>`).join("")}</select>`,
        )}${specializations.length ? field("Специализация", `<select id="adv-skill-specialization" data-ui="skillSpecialization"><option value="">— Выберите —</option>${specializations.map((item) => `<option value="${esc(item)}"${optionHint(grantHint(grants, "skill", `${skill.name} (${item})`))}${item === ui.skillSpecialization ? " selected" : ""}>${esc(item)}</option>`).join("")}</select>`) : ""}${custom ? field("Название специализации", `<input id="adv-skill-custom" data-ui="skillCustom" value="${esc(ui.skillCustom)}">`) : ""}</div><p class="muted">${name && p?.stage ? `Имеется +${p.bonus} · ${esc(grants.skills.get(root.KadatCharacter.skillKey(p.name))?.join(", ") ?? "")}. ` : ""}Характеристика: ${esc(skill.characteristic ?? "по ситуации")}. Ступени: +0 → +10 → +20 → +30.</p><p class="availability ${!ready || !name || p?.nextCost == null || c.availableXp < p.nextCost ? "warning" : ""}">${!ready ? "Завершите обязательные выборы и характеристики." : !name ? "Выберите или впишите специализацию навыка." : p?.nextCost == null ? "Достигнут предел развития навыка." : c.availableXp < p.nextCost ? `Не хватает ${n(p.nextCost - c.availableXp)} ОО.` : "Навык доступен к приобретению."}</p><button type="button" data-action="buySkill" data-name="${esc(name)}" ${!ready || !name || p?.nextCost == null || c.availableXp < p.nextCost ? "disabled" : ""}>${!name ? "Выберите специализацию" : p?.nextCost == null ? "Предел навыка" : `${p?.stage ? "Улучшить" : "Изучить"} · ${n(p.nextCost)} ОО`}</button></div>
        ${sectionTitle("Навыки персонажа", "Заливка показывает бонус освоения; максимум +30.")}<div class="skill-profile-list">${[...c.skills].map(([name, value]) => `<article><div><strong>${esc(name)}</strong>${meter("Бонус", value, 30)}</div>${grants.skills.get(root.KadatCharacter.skillKey(name))?.includes("Покупка") ? `<button type="button" class="quiet" data-action="undoSkill" data-name="${esc(name)}">Отменить покупку</button>` : ''}<small>${esc(grants.skills.get(root.KadatCharacter.skillKey(name))?.join(', ') ?? '')}</small></article>`).join("") || '<p class="muted">Пока нет навыков.</p>'}</div>`
      );
    }
    if (tab === "talents") {
      const q = ui.talentSearch.toLocaleLowerCase("ru-RU"),
        catalog = adv.talents.filter(
          (t) =>
            (!ui.talentLevel || String(t.level) === ui.talentLevel) &&
            (!ui.talentCategory || t.category === ui.talentCategory) &&
            `${t.name} ${t.description} ${t.requirements}`
              .toLocaleLowerCase("ru-RU")
              .includes(q),
        );
      return (
        header +
        `<div class="catalog-filters">${field("Найти талант", `<input id="adv-talent-search" type="search" data-ui="talentSearch" value="${esc(ui.talentSearch)}" placeholder="Название, описание, требование">`)}${field("Уровень", `<select id="adv-talent-level" data-ui="talentLevel"><option value="">Все уровни</option>${options(["1", "2", "3"], ui.talentLevel)}</select>`)}${field("Категория", `<select id="adv-talent-category" data-ui="talentCategory"><option value="">Все категории</option>${options(unique(adv.talents.map((t) => t.category)), ui.talentCategory)}</select>`)}</div><p class="muted">Найдено ${catalog.length} из ${adv.talents.length}. Сложные текстовые требования проверяются с ведущим.</p><div class="talent-catalog">${
          catalog
            .map((t) => {
              const name = engine.talentName(t, ui.talentOptions[t.id] ?? ""),
                owned = c.talents.some(
                  (v) =>
                    root.KadatCharacter.key(v) ===
                    root.KadatCharacter.key(name),
                ),
                repeat = Boolean(t.repeatable || t.option?.repeatable),
                failures = engine.requirementFailures(t, c),
                cost = engine.talentCost(t.level),
                can =
                  ready &&
                  name &&
                  (!owned || repeat) &&
                  !failures.length &&
                  c.availableXp >= cost;
              const reason =
                owned && !repeat
                  ? "Уже получен"
                  : !ready
                    ? "Завершите создание"
                    : !name
                      ? "Выберите специализацию"
                      : failures.length
                        ? "Требования не выполнены"
                        : c.availableXp < cost
                          ? `Не хватает ${n(cost - c.availableXp)} ОО`
                          : "Доступен";
              const order = owned ? 2 : can ? 0 : 1;
              const markup = `<details data-availability="${owned && !repeat ? "owned" : can ? "available" : "locked"}" class="talent-catalog-card" data-detail="${esc(t.id)}"><summary><span><strong>${esc(t.name)}</strong><small>${esc(t.category)} · ${t.level} ур.${repeat ? " · повторяемый" : ""}</small></span><span class="talent-price"><b>${n(cost)} ОО</b>${U.status(reason, owned && !repeat ? "valid" : can ? "active" : "locked")}</span></summary><div class="detail-body"><p>${esc(t.description ?? "")}</p><p><strong>Требования:</strong> ${esc(t.requirements || "Нет")}</p>${talentOption(t, ui, adv, engine, grants)}<p class="availability">${esc(reason)}${owned ? ` · ${esc(grants.talents.get(root.KadatCharacter.key(name))?.join(", ") ?? "")}` : ""}</p>${failures.length ? `<p class="warning-text">Не выполнено: ${failures.map(esc).join(", ")}</p>` : ""}<button type="button" data-action="buyTalent" data-catalog-id="${esc(t.id)}" ${can ? "" : "disabled"}>${owned && !repeat ? "Уже получен" : owned ? "Купить ещё" : "Купить"} · ${n(cost)} ОО</button></div></details>`;
              return { order, markup };
            })
            .sort((a, b) => a.order - b.order)
            .map(({ markup }) => markup)
            .join("") ||
          '<div class="empty-state">Нет совпадений. Измените фильтры.</div>'
        }</div>`
      );
    }
    return (
      header +
      `${sectionTitle("Журнал развития", "Покупки можно отменить по отдельности.")}<div class="purchase-list">${data.stats
        .filter((s) => d.advancement.characteristics[s])
        .map(
          (s) =>
            `<div><span>${s} +${d.advancement.characteristics[s] * 5}</span><button type="button" class="quiet" data-action="undoCharacteristic" data-stat="${s}">Отменить +5</button></div>`,
        )
        .join("")}${Object.values(d.advancement.skills)
        .map(
          (s) =>
            `<div><span>${esc(s.name)} · ${s.count} покупок</span><button type="button" class="quiet" data-action="undoSkill" data-name="${esc(s.name)}">Отменить одну</button></div>`,
        )
        .join(
          "",
        )}${d.advancement.talents.map((t) => `<div><span>${esc(t.name)} <small>${engine.talentCost(t.level)} ОО</small></span><button type="button" class="quiet" data-action="undoTalent" data-purchase-id="${esc(t.id)}">Отменить</button></div>`).join("")}${!c.advancement.spent ? "<p>Покупок ещё нет.</p>" : ""}</div><button type="button" class="secondary" data-action="resetAdvancement" ${!c.advancement.spent ? "disabled" : ""}>Сбросить всё развитие</button>`
    );
  }
  function scanProfile(c, errors, editable) {
    const diagnostics = errors.length ? `${errors.length} к заполнению` : editable ? "Готов к формированию" : "Сформирован";
    const rows = [...Object.entries(c.stats)].map(([stat, value]) => {
      const segments = U.segments(value, U.statScale(c.stats), statNames[stat]);
      return `<div><dt>${esc(stat)}</dt><dd>${segments}<strong>${n(value)}</strong></dd></div>`;
    }).join("");
    return `<article class="scan-profile">
      <header class="scan-identity"><div><p>Регистрация личности</p><h2>${esc(c.name)}</h2>
        <div class="scan-origin">${esc(c.race.name)} · ${esc(c.world.name)} · ${esc(c.specialty.name)}</div></div>
        <span class="scan-state">${esc(diagnostics)}</span></header>
      <div class="scan-band">
        <figure class="scan-image" aria-label="Схематическая пиктограмма личного дела">
          <span class="scan-corner"></span><div class="scan-figure" aria-hidden="true"><i></i><b></b></div>
          <figcaption>Схема профиля</figcaption>
        </figure>
        <dl class="scan-telemetry" aria-label="Характеристики персонажа">${rows}</dl>
      </div>
      <div class="scan-readout"><div><span>Раны</span><strong>${n(c.wounds)}</strong></div><div><span>На развитие</span><strong>${n(c.advancement.spent)} ОО</strong></div></div>
      ${editable && errors.length ? `<details class="scan-details" data-detail="dossier-incomplete"><summary>Что осталось заполнить</summary>
        ${steps.slice(0, 4).map(([label], index) => {
          const count = errors.filter((error) => error.step === index).length;
          return count ? `<button class="scan-step" type="button" data-wizard-go="${index}">${label}<span>${count} →</span></button>` : "";
        }).join("")}</details>` : ""}
      </article>`;
  }
  function review(d, c, engine, panels = {}) {
    const errors = engine.validate(d);
    const statRows = Object.entries(c.stats).map(([code, value]) =>
      `<div><dt title="${esc(statNames[code])}">${esc(code)}</dt><dd>${U.segments(value, U.statScale(c.stats), statNames[code])}<strong>${n(value)}</strong></dd></div>`
    ).join("");
    const list = steps.slice(0, 4).map(([name], index) => {
      const pending = errors.filter((error) => error.step === index).length;
      return `<button type="button" data-wizard-go="${index}"><span>${esc(name)}</span><span aria-label="${pending ? "Замечаний: " + pending : "Заполнено"}">${pending || "✓"}</span></button>`;
    }).join("");
    return `<div class="dossier-device" data-device-view="profile">
      <header class="device-nameplate"><strong>КАДАТ <span> / РЕЕСТР ЛИЧНОГО СОСТАВА</span></strong><span class="device-lamp">${errors.length ? "К заполнению: " + errors.length : "Готово"}</span></header>
      <div class="device-bezel"><div class="device-glass">
        <div class="device-internal">
          <nav class="device-index" aria-label="Реестр досье">
            <h3>Реестр</h3>${list}
            <button type="button" data-device-key="augmetics">Аугметика <span aria-hidden="true">›</span></button>
            <button type="button" data-device-key="builds">Сборки <span aria-hidden="true">›</span></button>
            <button type="button" data-open-mode="regiment">Полк <span aria-hidden="true">›</span></button>
          </nav>
          <section class="device-profile" aria-label="Скан персонажа">
            <div class="device-identity">
              <h2 id="stage-title" tabindex="-1"><span>Досье</span>${esc(c.name)}</h2>
              <p>${esc(c.race.name)} · ${esc(c.specialty.name)}</p>
            </div>
            <figure class="device-scan"><img src="assets/dossier-operator.svg" width="240" height="240" alt=""><figcaption>${esc(c.world.name)}</figcaption></figure>
            <dl class="device-numbers"><div><dt>Раны</dt><dd>${n(c.wounds)}</dd></div><div><dt>Осталось ОО</dt><dd>${n(c.availableXp)}</dd></div></dl>
          </section>
          <section class="device-instruments" aria-label="Приборы">
            <h3>Телеметрия</h3><dl class="scan-telemetry">${statRows}</dl>
            <details><summary>Опыт и расходы</summary>${U.xpSummary(c, true)}</details>
          </section>
          <section class="device-options device-augmetics"><h3>Аугметика</h3>${panels.augmetics || "<p>Сначала выберите импланты в снаряжении.</p>"}</section>
          <section class="device-options device-builds"><h3>Сборки</h3>${panels.builds || "<p>Оружейные сборки выбираются здесь после сохранения в мастерской.</p>"}</section>
        </div>
      </div></div>
      <nav class="device-keys" aria-label="Клавиши досье">
        <button type="button" data-device-key="profile" aria-pressed="true"><span aria-hidden="true">▣</span>Досье</button>
        <button type="button" data-device-key="data" aria-pressed="false"><span aria-hidden="true">▥</span>Приборы</button>
        <button type="button" data-device-key="index" aria-pressed="false"><span aria-hidden="true">☷</span>Реестр</button>
        <button type="submit" aria-label="Сформировать персонажа"><span aria-hidden="true">↵</span>Создать</button>
      </nav>
    </div>`;
  }
  function live(d, c, errors) {
    return `<div class="live-heading"><span class="card-eyebrow">ЛИЧНОЕ ДЕЛО / PERSONNEL</span></div><h2>${esc(d.name || "Новое личное дело")}</h2><p class="muted">${esc(c.race.name)} · ${esc(c.specialty.name)}</p>${U.recordFacts(
      [
        ["Происхождение", c.world.name],
        ["Раны", n(c.wounds)],
      ],
    )}${U.xpSummary(c, true)}${U.status(errors.length ? `Требует внимания: ${errors.length}` : "Готово к формированию", errors.length ? "warning" : "valid")}<div class="live-stat-profile">${statBars(c.stats)}</div><details class="summary-profile" data-detail="live-profile"><summary>Диаграмма характеристик</summary>${radar(c.stats)}</details><p class="small-note">Сводка учитывает текущие выборы и покупки.</p>`;
  }
  function dossier(c) {
    const kit = c.startingKit;
    const selected = new Map();
    for (const item of kit?.items ?? []) {
      if (!item.kind) continue;
      const label = item.quality ? `${item.name} · ${item.quality}` : item.name;
      selected.set(label, (selected.get(label) ?? 0) + 1);
    }
    const raceGear = kit
      ? kit.named.map((item) => item.quality ? `${item.name} · ${item.quality}` : item.name)
      : c.race.equipment ?? [];
    const equipmentGroups = [
      ["Раса", raceGear],
      [c.regiment ? "Полк" : "Родной мир", c.world.equipment],
      ["Специальность", c.specialtyEquipment],
      ["Стартовый выбор", [...selected].map(([label, count]) => count > 1 ? `${label} ×${count}` : label)],
    ];
    const equipmentCount = unique(equipmentGroups.flatMap(([, items]) => items ?? [])).length
      + [...selected.values()].reduce((total, count) => total + count - 1, 0);
    const kitStatus = kit?.groups.length ? kit.groups.map((group, index) => {
      const picks = kit.items.filter((item) => item.group === index && item.kind).length;
      const qualities = Object.entries(group.upgrades).map(([quality, count]) =>
        `${quality.toLocaleLowerCase("ru")}: до ${count}`);
      const limit = group.maxRarity == null ? "" : ` · редкость до ${group.maxRarity}`;
      return `${picks}/${group.count}${limit}${qualities.length ? ` · ${qualities.join(", ")}` : ""}`;
    }).join(" / ") : "";
    const innateTraits = unique([
      ...(c.race.traits ?? []),
      ...(c.world.traits ?? []),
      ...(c.specialtyTraits ?? []),
    ]);
    const traits = new Map(innateTraits.map((trait) => [trait, trait]));
    for (const [trait, sources] of c.augmeticTraits ?? []) {
      traits.set(trait, `${trait} · ${[...sources].join(', ')}`);
    }
    const rules = [
      ...(c.race.specialRules ?? []),
      ...(c.world.specialRules ?? []),
      ...(c.specialtyRules ?? []),
    ].filter(
      (r, i, a) =>
        a.findIndex((x) => x.name === r.name && x.text === r.text) === i,
    );
    const talentCounts = new Map();
    for (const name of c.talents)
      talentCounts.set(name, (talentCounts.get(name) ?? 0) + 1);
    return `<div class="station-dossier" data-station-pages="dossier">
      <section data-station-page="Профиль">${scanProfile(c, [], false)}
      <details class="scan-details" data-detail="dossier-xp"><summary>Опыт и характеристики</summary>${U.xpSummary(c)}<div class="table-scroll"><table class="result-table"><thead><tr><th>Характеристика</th><th>Значение</th><th>Бонус</th></tr></thead><tbody>${Object.entries(
        c.stats,
      )
        .map(
          ([s, v]) =>
            `<tr><th>${s} <small>${esc(statNames[s])}</small></th><td>${n(v)}</td><td>${Math.floor(v / 10)}</td></tr>`,
        )
        .join("")}</tbody></table></div></details>
      ${c.regiment ? `<section class="dossier-section"><span class="card-eyebrow">ПОЛК</span><h3>${esc(c.regiment.name)}</h3><div class="tags">${tags([c.regiment.selectedEntries?.origin?.name, c.regiment.selectedEntries?.commander?.name, c.regiment.selectedEntries?.regimentType?.name].filter(Boolean))}</div></section>` : ""}
      </section><section data-station-page="Навыки и таланты"><div class="dossier-columns"><section class="dossier-section"><h3>Навыки <span class="badge">${c.skills.size}</span></h3><div class="skill-result-list">${[...c.skills].map(([name, value]) => `<div><span>${esc(name)}</span><strong>+${value}</strong><i style="--skill:${(value / 30) * 100}%"></i></div>`).join("") || '<p class="muted">Нет навыков</p>'}</div></section><section class="dossier-section"><h3>Таланты <span class="badge">${c.talents.length}</span></h3><div class="tags">${tags([...talentCounts].map(([name, count]) => name + (count > 1 ? ` ×${count}` : "")))}</div><h3>Особенности</h3><div class="tags">${tags([...traits.values()])}</div>${(c.race.uniqueFeatures ?? []).map(uniqueFeature).join("")}</section></div>
      </section><section class="dossier-section" data-station-page="Снаряжение"><h3>Снаряжение <span class="badge">${equipmentCount}</span></h3>
      ${kitStatus ? `<p class="small-note">Стартовый выбор: ${esc(kitStatus)}</p>` : ""}
      ${U.equipment(equipmentGroups)}</section>
      <section data-station-page="Особые правила">
      ${c.installedAugmetics?.length ? `<section class="dossier-section"><h3>Установленная аугметика</h3>${c.installedAugmetics.map((item) => `<p><strong>${esc(item.name)} · ${esc(item.quality)}</strong> ${esc(item.description)} ${(item.calculatedEffects ?? []).map(esc).join(". ")}</p>`).join("")}</section>` : ""}
      ${(c.raceImplants ?? []).length ? `<section class="dossier-section"><h3>Импланты</h3><div class="tags">${tags(c.raceImplants)}</div></section>` : ""}${(c.racePsychicPowers ?? []).length ? `<section class="dossier-section"><h3>Пси-силы</h3><div class="tags">${tags(c.racePsychicPowers)}</div></section>` : ""}
      <section class="dossier-section"><h3>Особые правила</h3>${rules.map((r, i) => `<details data-detail="rule-${i}"><summary>${esc(r.name)}</summary><p class="detail-body">${esc(r.text)}</p></details>`).join("") || '<p class="muted">Не указаны</p>'}</section>
      <details class="dossier-section" data-detail="xp-details"><summary>Развитие и переносы · ${n(c.advancement.spent)} ОО</summary><div class="detail-body"><div class="tags">${tags(
        Object.entries(c.advancement.characteristics)
          .filter(([, v]) => v)
          .map(([s, v]) => `${s} +${v * 5}`),
      )}${tags(c.advancement.skills.map((s) => `${s.name}: ${s.count} покупок`))}${tags(c.advancement.talents.map((t) => t.name))}${tags(c.transfers.map((t) => `${t.from} → ${t.to}`))}</div></div></details></section></div>`;
  }
  root.KadatCharacterViews = {
    steps,
    options,
    statNames,
    origin,
    specialty,
    stats,
    advancement,
    review,
    live,
    dossier,
    kitSummary,
    augmetics,
    augmeticsPanel,
  };
})(window);
