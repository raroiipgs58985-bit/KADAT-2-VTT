(function (root) {
  'use strict';
  const data = root.KADAT_DATA,
    adv = root.KADAT_ADVANCEMENT,
    V = root.KadatCharacterViews,
    U = root.KadatUI,
    S = root.KadatStorage,
    storage = S.local;
  const regimentEquipmentCatalog = {
    byId: (id) => root.KadatStartingKit?.byId(id),
    weaponById: (id) => root.KadatWorkshop?.weaponById(id),
  };
  const engine = root.KadatCharacter.createEngine(
    data,
    adv,
    root.KADAT_REGIMENT_CHARACTER_LINK_INTERNALS,
    root.KADAT_REGIMENT_DATA,
    regimentEquipmentCatalog,
  );
  const validCharacterSave = (value) =>
    value?.version === 2 && root.KadatSchemas.validStep(value) &&
    S.validateCharacter(value.draft, data, adv);
  const saved = storage.read(S.KEYS.character, null, validCharacterSave);
  const store = root.KadatStore.create(saved?.draft ?? engine.createDraft());
  function editorState(step = 0) {
    return {
      step,
      advancementTab: 'stats',
      specialtySearch: '',
      kitSearch: '',
      kitCategory: '',
      regimentGearSearch: '',
      talentSearch: '',
      talentLevel: '1',
      talentCategory: '',
      talentOptions: {},
      skillName: adv.skills[0].name,
      skillSpecialization: '',
      skillCustom: '',
    };
  }
  const savedRegiments = () => storage.read(
    S.KEYS.regiments,
    [],
    (value) => Array.isArray(value) && value.every(S.validateRegiment),
  );
  const ui = { ...editorState(saved?.step ?? 0), regiments: savedRegiments() };
  let lastCharacter = null,
    resultMode = false,
    undoReset = null,
    schedule = false,
    prewrittenDraft = null;
  const compactSteps = ['Истоки', 'Роль', 'Параметры', 'Опыт', 'Досье'];
  const $ = (s) => document.querySelector(s),
    stage = $('#character-stage'),
    form = $('#character-form'),
    live = $('#live-summary'),
    validation = $('#validation-message');
  function notify(message, error = false) {
    const node = $('#app-notice');
    node.textContent = message;
    node.className = `app-notice ${error ? 'warning' : 'success'}`;
    U.announce(message, error ? 'error' : 'valid', error ? 'DATA REJECTED' : 'RECORD UPDATED');
  }
  root.addEventListener('kadat:storage-error', (event) => notify(event.detail, true));
  if (S.lastError) notify(S.lastError, true);
  function save(draft = store.get(), step = ui.step) {
    return storage.write(S.KEYS.character, { version: 2, draft, step });
  }
  function render() {
    schedule = false;
    const d = store.get(),
      c = engine.build(d),
      errors = engine.validate(d);
    const currentIssues = errors.filter((error) => error.step === ui.step);
    const issueList = currentIssues.length && ui.step < 4
      ? `<details class="stage-issues" data-detail="stage-issues-${ui.step}"><summary data-focus="stage-issues">Заполнить на этом этапе: ${currentIssues.length}</summary><ul>${currentIssues.map((error) => `<li>${U.escape(error.message)}</li>`).join('')}</ul></details>`
      : '';
    const content = ui.step === 4
      ? V.review(d, c, engine, { augmetics: V.augmeticsPanel(d, c), builds: workshopChoices(d, c) })
      : [V.origin, V.specialty, V.stats, V.advancement][ui.step](d, c, engine, ui, data, adv);
    U.preserveFocus(
      stage,
      ui.step === 4 ? content :
        `<header class="stage-heading"><div class="stage-index" aria-label="Этап ${ui.step + 1} из 5">${ui.step + 1}/5</div><div><h2 tabindex="-1" id="stage-title">${V.steps[ui.step][0]}</h2><p>${V.steps[ui.step][1]}</p></div></header>${issueList}${content}`,
    );
    const device = stage.querySelector(".crt-review");
    if (device) selectDossierView(device, ui.dossierView ?? 'profile');
    U.preserveFocus(live, V.live(d, c, errors));
    $('#character-mobile-summary').innerHTML =
      `<span>Осталось ОО <strong>${U.number(c.availableXp)}</strong></span><span>Раны <strong>${U.number(c.wounds)}</strong></span>${U.status(errors.length ? `К заполнению: ${errors.length}` : 'Готово', errors.length ? 'warning' : 'valid')}`;
    $('#wizard-progress').innerHTML = V.steps
      .map(
        ([title], i) => {
          const complete = i < 4 && !errors.some((e) => e.step === i);
          return `<button type="button" class="wizard-step-button ${i === ui.step ? 'is-active' : ''} ${complete ? 'is-complete' : ''}" data-wizard-go="${i}" aria-label="${title}${complete ? ', заполнено' : ''}" aria-current="${i === ui.step ? 'step' : 'false'}"><span class="wizard-roman" aria-hidden="true">${complete ? '✓' : i + 1}</span><span class="wizard-step-copy"><strong class="step-full">${title}</strong><strong class="step-compact">${compactSteps[i]}</strong></span></button>`;
        },
      )
      .join('');
    U.progress(
      [...$('#wizard-progress').querySelectorAll('button')],
      ui.step,
      V.steps.map((_, i) => errors.some((e) => e.step === i)),
    );
    $('#wizard-step-status').textContent = `Этап ${ui.step + 1} из 5`;
    $('#wizard-xp-status').textContent = `Осталось ${U.number(c.availableXp)} ОО`;
    $('#wizard-prev').disabled = ui.step === 0;
    $('#wizard-next').hidden = ui.step === 4;
    $('#wizard-submit').hidden = ui.step !== 4;
    $('#undo-reset').hidden = !undoReset;
    stage.querySelectorAll('[data-error-field]').forEach((node) =>
      node.classList.toggle(
        'has-error',
        errors.some((e) => e.field === node.dataset.errorField),
      ),
    );
  }
  function requestRender() {
    if (schedule) return;
    schedule = true;
    queueMicrotask(render);
  }
  store.subscribe((draft) => {
    if (draft !== prewrittenDraft) save();
    requestRender();
    lastCharacter = null;
  });
  function change(d) {
    store.replace(d);
    validation.hidden = true;
  }
  function selectDossierView(device, view) {
    if (!device) return;
    if (!["profile", "augmetics", "builds"].includes(view)) view = "profile";
    ui.dossierView = view;
    for (const key of device.querySelectorAll('[data-crt-dossier-tab]'))
      key.setAttribute('aria-pressed', String(key.dataset.crtDossierTab === view));
    for (const panel of device.querySelectorAll('[data-crt-dossier-panel]'))
      panel.hidden = panel.dataset.crtDossierPanel !== view;
  }
  stage.addEventListener('click', (event) => {
    const button = event.target.closest('[data-crt-dossier-tab]');
    if (button) selectDossierView(button.closest('.crt-review'), button.dataset.crtDossierTab);
  });
  function leaveDossierLink() {
    if (root.location.hash === '#dossier')
      root.history.replaceState(root.history.state, '', root.location.pathname + root.location.search);
  }
  function go(step, focus = true) {
    if (step !== 4) leaveDossierLink();
    if (step === 4 && ui.step !== 4) ui.dossierView = 'profile';
    ui.step = Math.max(0, Math.min(4, step));
    render();
    save();
    if (focus) {
      $('#stage-title').focus({ preventScroll: true });
      stage.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }
  function showError(message) {
    validation.textContent = message;
    validation.hidden = false;
    U.announce(message, 'error', 'DATA REJECTED');
    validation.focus({ preventScroll: true });
  }
  function advance() {
    const errors = engine.validate(store.get()).filter((e) => e.step <= ui.step);
    if (errors.length) {
      go(errors[0].step);
      root.dispatchEvent(new CustomEvent("kadat:station-validation", { detail: { stage, field: errors[0].field } }));
      showError(errors[0].message);
      return;
    }
    go(ui.step + 1);
  }
  /** A copy of the draft with the kit picks of the current race (old drafts have none). */
  function kitDraft() {
    const d = structuredClone(store.get());
    const race = engine.origins(d).race.name;
    if (!d.startingKit || d.startingKit.race !== race || !Array.isArray(d.startingKit.picks))
      d.startingKit = { race, picks: [] };
    return d;
  }
  /** The race kit for the VTT: named items, picks with quality, problems as messages. */
  function startingKitExport(d, c) {
    const sum = V.kitSummary(d, c);
    if (!sum) return null;
    return {
      race: sum.kit.race,
      source: `Кадат (Персонаж) ${sum.kit.cell}`,
      text: sum.kit.text,
      named: sum.named.map((x) => ({
        ...(x.item ?? {
          id: null,
          kind: null,
          sheet: null,
          rarity: null,
          massKg: null,
          massText: '',
        }),
        text: x.text,
        name: x.name,
        quality: x.quality,
      })),
      groups: sum.groups.map(({ group }) => ({
        text: group.text,
        count: group.count,
        maxRarity: group.maxRarity,
        upgrades: { ...group.upgrades },
        note: group.note,
      })),
      items: sum.groups.flatMap(({ picks }, g) =>
        picks.map((p) => ({
          group: g,
          ...(p.item ?? {
            id: p.id,
            kind: null,
            name: p.id,
            sheet: null,
            rarity: null,
            massKg: null,
            massText: '',
          }),
          quality: p.quality,
          finalRarity: p.result ? p.result.finalRarity : null,
        })),
      ),
      problems: sum.groups.flatMap(({ check }) => check.problems.map((x) => x.message)),
      unparsed: [...sum.kit.unparsed],
    };
  }
  function workshopChoices(d, c) {
    const selection = d.workshopSelection ?? {};
    const kit = startingKitExport(d, c);
    const loadout = root.KadatVttExport.workshopLoadout(kit, selection, c);
    const rows = loadout.rows.map(({ index, item, options }) => {
      const current = loadout.picked.get(index);
      const available = options.filter((option) =>
        option === current || loadout.canPick(option, index),
      );
      return `<label>${U.escape(item.name)} · ${U.escape(item.quality)} · ${typeof index === 'number' ? `позиция ${index + 1}` : 'выдача Стрелка'}
        <select data-workshop-kit="${index}" data-focus="workshop-kit-${index}"><option value="">Без сборки</option>${available
          .map(({ key, build }) =>
            `<option value="${U.escape(key)}"${selection[index] === key ? ' selected' : ''}>${U.escape(build.name)}${build.mods.length ? ` · ${U.escape(build.mods.join(', '))}` : ''}</option>`,
          ).join('')}</select></label>`;
    });
    return `<fieldset class="equipment-preview character-workshop-picks"><legend>Сборки из оружейной для этого персонажа</legend>
      <p class="small-note">Сборка заменяет указанное оружие при переносе и включает только уже выбранные совместимые модули. После изменения стартового набора выберите сборки заново.</p>
      ${rows.join('') || '<p class="small-note">Для выбора нужна подходящая сохранённая сборка и оружие из стартового выбора.</p>'}
      ${loadout.invalid ? '<p class="message warning">Сохранённый выбор недоступен. Очистите его и выберите сборку заново.</p>' : ''}
      ${Object.keys(selection).length ? '<button type="button" class="quiet" data-clear-workshop>Снять выбор сборок</button>' : ''}
      </fieldset>`;
  }
  function setField(name, value) {
    const d = structuredClone(store.get());
    if (name === 'regimentId') {
      d.regiment = ui.regiments.find((r) => r.id === value) ?? null;
      d.regimentChoices = {};
      ui.regimentGearSearch = '';
    } else d[name] = value;
    if (name === 'raceId') {
      d.plannedAdditions = engine.createDraft().plannedAdditions;
      d.transfers = [];
      d.pendingTransferFrom = null;
      d.raceChoices = {};
      d.specialtyChoices = {};
      // Стартовые предметы выбираются по строке расы: другая раса — выбор заново.
      delete d.startingKit;
      delete d.workshopSelection;
      if (engine.origins(d).race.fixedGeneration) {
        d.mode = 'planned';
        d.rolls = engine.createDraft().rolls;
      }
    }
    if (name === 'gender' || name === 'raceId') {
      if (!engine.specialties(d).some((s) => s.id === d.specialtyId)) d.specialtyId = 'none';
      if (name === 'gender') d.specialtyChoices = {};
    }
    if (name === 'specialtyId') {
      d.specialtyChoices = {};
      delete d.workshopSelection?.['issued:strelok-choice-2'];
    }
    if (name === 'worldId') d.homeworldChoices = {};
    if (name === 'originSource') {
      d.regimentChoices = {};
      d.homeworldChoices = {};
      if (value === 'regiment' && !d.regiment) d.regiment = ui.regiments[0] ?? null;
    }
    if (name === 'mode') {
      d.transfers = [];
      d.pendingTransferFrom = null;
    }
    change(d);
  }
  form.addEventListener('input', handleInput);
  form.addEventListener('change', handleInput);
  function handleInput(event) {
    const target = event.target;
    if (event.type === 'input' && ['SELECT', 'BUTTON'].includes(target.tagName)) return;
    if (event.type === 'change' && ['text', 'search', 'number', 'textarea'].includes(target.type))
      return;
    if (target.dataset.workshopKit !== undefined) {
      const d = structuredClone(store.get());
      const selection = (d.workshopSelection ??= {});
      if (target.value) selection[target.dataset.workshopKit] = target.value;
      else delete selection[target.dataset.workshopKit];
      change(d);
      return;
    }
    if (target.dataset.augmeticSide || target.dataset.augmeticEndurance) {
      const [group, index] = (target.dataset.augmeticSide ?? target.dataset.augmeticEndurance)
        .split(':').map(Number);
      const d = structuredClone(store.get());
      const available = V.augmetics(d, engine.build(d));
      const pick = available.find(
        (item) => item.group === group && item.index === index,
      );
      if (!pick || !root.KadatAugmetics.area(pick.row)) return;
      const owned = d.startingKit.picks[group][index];
      if (target.dataset.augmeticSide) {
        if (pick.installed && root.KadatAugmetics.legSideOccupied(pick, available, target.value)) {
          target.value = owned.side ?? '';
          showError('На этой стороне уже установлена бионическая нога.');
          return;
        }
        if (Object.hasOwn(root.KadatAugmetics.sides, target.value)) owned.side = target.value;
        else delete owned.side;
      } else if (pick.installed && pick.enduranceAtInstall === null && target.value.trim()) {
        const value = Number(target.value);
        if (!Number.isInteger(value) || value < 0) return;
        owned.enduranceAtInstall = value;
      }
      change(d);
      return;
    }
    if (target.dataset.kitQuality) {
      const [g, i] = target.dataset.kitQuality.split(':').map(Number);
      const d = kitDraft();
      if (d.startingKit.picks[g]?.[i]) d.startingKit.picks[g][i].quality = target.value;
      delete d.workshopSelection;
      change(d);
      return;
    }
    if (target.dataset.field) {
      setField(target.dataset.field, target.value);
      return;
    }
    if (target.dataset.ui) {
      const k = target.dataset.ui;
      ui[k] = target.value;
      if (k === 'kitCategory') ui.kitSearch = '';
      if (k === 'skillName') {
        ui.skillSpecialization = '';
        ui.skillCustom = '';
      }
      requestRender();
      return;
    }
    if (target.dataset.talentOption) {
      ui.talentOptions[target.dataset.talentOption] = target.value;
      requestRender();
      return;
    }
    const d = structuredClone(store.get());
    if (target.dataset.stat && target.tagName === 'INPUT') {
      d.plannedAdditions[target.dataset.stat] = Number(target.value || 0);
      change(d);
      return;
    }
    if (target.dataset.choice) {
      const kind = target.dataset.choiceKind,
        id = target.dataset.choice,
        i = Number(target.dataset.index ?? 0);
      if (kind === 'race') {
        const values = d.raceChoices[id] ?? [];
        values[i] = target.value;
        d.raceChoices[id] = values;
      }
      if (kind === 'world') d.homeworldChoices[id] = target.value;
      if (kind === 'specialty') {
        if (id === 'strelok-choice-2') delete d.workshopSelection?.['issued:strelok-choice-2'];
        const c = engine.origins(d).specialty.choices.find((c) => c.id === id);
        if (c.poolOptions) {
          const values = String(d.specialtyChoices[id] ?? '')
            .split(';')
            .map((s) => s.trim());
          while (values.length < (c.count ?? 1)) values.push('');
          values[i] = target.value;
          d.specialtyChoices[id] = values.join('; ');
        } else d.specialtyChoices[id] = target.value;
      }
      change(d);
      return;
    }
    if (target.dataset.regimentChoice) {
      const id = target.dataset.regimentChoice,
        c = engine.origins(d).world.regimentMechanics.choices.find((c) => c.id === id);
      if (c.kind === 'stat') {
        const values = [...stage.querySelectorAll('input[data-regiment-choice]:checked')]
          .filter((x) => x.dataset.regimentChoice === id)
          .map((x) => x.value);
        if (values.length > c.choose) {
          target.checked = false;
          showError(`Можно выбрать ${c.choose} характеристик.`);
          return;
        }
        d.regimentChoices[id] = values;
      } else d.regimentChoices[id] = target.value;
      change(d);
      return;
    }
    if (target.dataset.regimentGearChoice) {
      const id = target.dataset.regimentGearChoice;
      const mechanics = engine.origins(d).world.regimentMechanics;
      if (!mechanics) return;
      const rules = root.KADAT_REGIMENT_CHARACTER_LINK_INTERNALS;
      const main = mechanics.mainGear;
      if (id === main?.id) {
        if (target.value && !main.options.some((option) => option.value === target.value)) return;
        for (const option of main.options)
          for (const slot of rules.mainGearSlots(main, option.value)) delete d.regimentChoices[slot.id];
      } else {
        const slots = [
          ...mechanics.gearSlots,
          ...(main ? rules.mainGearSlots(main, d.regimentChoices[main.id]) : []),
        ];
        const slot = slots.find((choice) => choice.id === id);
        if (!slot || (target.value && !rules.gearCandidate(slot, target.value, regimentEquipmentCatalog))) return;
      }
      if (target.value) d.regimentChoices[id] = target.value;
      else delete d.regimentChoices[id];
      change(d);
    }
  }
  document.querySelector('#builder-view').addEventListener('click', (event) => {
    const b = event.target.closest('button');
    if (!b) return;
    const a = b.dataset,
      d = structuredClone(store.get());
    if (a.wizardGo !== undefined) {
      go(Number(a.wizardGo));
      return;
    }
    if (a.openMode) {
      root.KadatModes.open(a.openMode);
      return;
    }
    if (a.kitAdd !== undefined) {
      const g = Number(a.kitAdd),
        dk = kitDraft(),
        sum = V.kitSummary(dk, engine.build(dk)),
        group = sum?.groups[g]?.group,
        qualities = group ? root.KadatStartingKit.admissible(group, a.kitId) : [];
      if (!group || !qualities.length) return;
      if ((dk.startingKit.picks[g] ?? []).length >= group.count) {
        showError(`В группе уже ${group.count} предметов.`);
        return;
      }
      (dk.startingKit.picks[g] ??= []).push({
        id: a.kitId,
        quality: qualities.includes('Обычное') ? 'Обычное' : qualities[0],
      });
      delete dk.workshopSelection;
      change(dk);
      return;
    }
    if (a.kitRemove !== undefined) {
      const [g, i] = a.kitRemove.split(':').map(Number),
        dk = kitDraft();
      dk.startingKit.picks[g]?.splice(i, 1);
      delete dk.workshopSelection;
      change(dk);
      return;
    }
    if (a.augmetic !== undefined) {
      const [group, index] = a.augmetic.split(':').map(Number);
      const base = engine.build(d);
      const available = V.augmetics(d, base);
      const pick = available.find((item) => item.group === group && item.index === index);
      if (!pick) return;
      const owned = d.startingKit.picks[group][index];
      if (pick.installed) {
        delete owned.installed;
        delete owned.enduranceAtInstall;
      } else {
        if (root.KadatAugmetics.installationBlocked(pick, available)) {
          showError('Имплант этого вида уже установлен. Сначала снимите его.');
          return;
        }
        if (root.KadatAugmetics.legSideOccupied(pick, available)) {
          showError('На этой стороне уже установлена бионическая нога.');
          return;
        }
        owned.installed = true;
        if (root.KadatAugmetics.area(pick.row))
          owned.enduranceAtInstall = root.KadatAugmetics.enduranceForInstall(available, base.stats.ВН);
      }
      change(d);
      return;
    }
    if (a.clearWorkshop !== undefined) {
      const d = structuredClone(store.get());
      delete d.workshopSelection;
      change(d);
      return;
    }
    if (a.selectSpecialty) {
      setField('specialtyId', a.selectSpecialty);
      return;
    }
    if (a.advTab) {
      ui.advancementTab = a.advTab;
      render();
      return;
    }
    if (a.action) {
      const t = engine.transact(d, {
        type: a.action,
        stat: a.stat,
        name: a.name,
        catalogId: a.catalogId,
        id: a.purchaseId ?? crypto.randomUUID(),
        option: ui.talentOptions[a.catalogId] ?? '',
      });
      if (t.ok) {
        change(t.draft);
        const labels = {
          buyCharacteristic: 'Характеристика повышена',
          undoCharacteristic: 'Повышение отменено',
          buySkill: 'Навык приобретён',
          undoSkill: 'Покупка навыка отменена',
          buyTalent: 'Талант приобретён',
          undoTalent: 'Покупка таланта отменена',
          resetAdvancement: 'Покупки развития отменены',
        };
        U.announce(labels[a.action] ?? 'Развитие обновлено');
      } else showError(t.message);
      return;
    }
    if (a.roll !== undefined) {
      for (const stat of data.stats)
        d.rolls[stat] = Math.floor(Math.random() * 10) + 1 + Math.floor(Math.random() * 10) + 1;
      d.transfers = [];
      d.pendingTransferFrom = null;
      change(d);
      U.announce('Броски характеристик выполнены', 'valid', 'VALUES UPDATED');
      return;
    }
    if (a.transferFrom) {
      d.pendingTransferFrom = d.pendingTransferFrom === a.transferFrom ? null : a.transferFrom;
      change(d);
      return;
    }
    if (a.transferTo) {
      if (d.pendingTransferFrom && d.pendingTransferFrom !== a.transferTo) {
        d.transfers.push({ from: d.pendingTransferFrom, to: a.transferTo });
        d.pendingTransferFrom = null;
        change(d);
      }
      return;
    }
    if (a.cancelTransfer !== undefined) {
      d.pendingTransferFrom = null;
      change(d);
      return;
    }
    if (a.undoTransfer !== undefined) {
      d.transfers.pop();
      d.pendingTransferFrom = null;
      change(d);
      return;
    }
    if (a.deleteRegiment !== undefined && d.regiment) {
      const deleted = d.regiment;
      ui.regiments = ui.regiments.filter((r) => r.id !== deleted.id);
      if (!storage.write(S.KEYS.regiments, ui.regiments)) {
        ui.regiments.push(deleted);
        return;
      }
      d.regiment = null;
      d.regimentChoices = {};
      d.originSource = 'ready';
      change(d);
      notify('Полк удалён из списка сохранённых. Его черновик доступен в мастере полка.');
    }
  });
  $('#wizard-next').addEventListener('click', advance);
  $('#wizard-prev').addEventListener('click', () => go(ui.step - 1));
  $('#reset-button').addEventListener('click', () => {
    undoReset = structuredClone(store.get());
    resultMode = false;
    ui.step = 0;
    change(engine.createDraft());
    notify('Черновик сброшен. Доступна кнопка «Отменить сброс».');
  });
  $('#undo-reset').addEventListener('click', () => {
    if (undoReset) {
      const restored = undoReset;
      undoReset = null;
      change(restored);
      notify('Черновик восстановлен.');
    }
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const errors = engine.validate(store.get());
    if (errors.length) {
      go(errors[0].step);
      root.dispatchEvent(new CustomEvent("kadat:station-validation", { detail: { stage, field: errors[0].field } }));
      showError(errors[0].message);
      return;
    }
    const character = engine.build(store.get());
    const kit = startingKitExport(store.get(), character);
    // Old drafts can contain selections made before the quality limits were enforced.
    if (character.race.id === 'human' && kit?.problems.length) {
      go(1);
      showError(kit.problems[0]);
      return;
    }
    character.workshopSelection = store.get().workshopSelection;
    if (root.KadatVttExport.workshopLoadout(kit, character.workshopSelection, character).invalid) {
      go(4);
      showError('Проверьте выбранные сборки на этапе «Досье».');
      return;
    }
    const picks = V.augmetics(store.get(), character).filter((pick) => pick.installed);
    const augmetics = root.KadatAugmetics.calculate(picks, character.stats, character);
    character.installedAugmetics = picks.map((pick) => ({
      ...pick,
      calculatedEffects: augmetics.rows.get(pick),
    }));
    lastCharacter = character;
    if (kit) lastCharacter.startingKit = kit;
    $('#result').innerHTML = V.dossier({
      ...lastCharacter,
      stats: augmetics.stats,
      augmeticTraits: augmetics.traits,
      talents: [...lastCharacter.talents, ...augmetics.talents.filter((t) => !lastCharacter.talents.includes(t))],
      installedAugmetics: picks.map((pick) => ({
        ...pick,
        calculatedEffects: augmetics.dossierRows.get(pick),
      })),
    });
    resultMode = true;
    root.KadatModes.open('character');
    $('#result-title').focus({ preventScroll: true });
    $('#result-view').scrollIntoView({ block: 'start', behavior: 'instant' });
    U.announce('Досье сформировано', 'valid', 'DOSSIER COMPILED');
  });
  $('#return-to-builder').addEventListener('click', () => {
    resultMode = false;
    root.KadatModes.open('character');
    render();
  });
  $('#export-xlsx').addEventListener('click', () => {
    try {
      if (lastCharacter) {
        root.KadatExports.download('xlsx', lastCharacter);
        U.announce('Excel подготовлен: карточка и три подробных листа', 'valid', 'EXPORT COMPILED');
      }
    } catch (e) {
      notify(`Ошибка Excel: ${e.message}`, true);
    }
  });
  $('#export-vtt-file').addEventListener('click', () => {
    if (!lastCharacter) return;
    try {
      root.KadatExports.download('kadat-vtt-file', lastCharacter);
      U.announce(
        'Файл персонажа готов. Его можно открыть в разделе «Персонажи» VTT.',
        'valid',
        'EXPORT COMPILED',
      );
    } catch (e) {
      notify(`Не удалось сохранить файл персонажа: ${e.message}`, true);
    }
  });
  $('#export-vtt').addEventListener('click', () => {
    try {
      if (lastCharacter) {
        root.KadatExports.download('kadat-vtt', lastCharacter);
        U.announce(
          'Персонаж передан в KADAT VTT: откройте «Персонажи» → «Из генератора»',
          'valid',
          'SENT TO VTT',
        );
      }
    } catch (e) {
      notify(`Не удалось передать в VTT: ${e.message}`, true);
    }
  });
  $('#print-dossier').addEventListener('click', () => root.print());
  root.KadatModes.register('character', {
    title: 'Создание персонажа',
    show(active) {
      $('#builder-view').classList.toggle('hidden', !active || resultMode);
      $('#result-view').classList.toggle('hidden', !active || !resultMode);
      const target = resultMode ? $('#result-view') : $('#builder-view');
      if (live.parentElement.parentNode !== target) target.append(live.parentElement);
      if (!active) leaveDossierLink();
      if (active && !resultMode) requestRender();
    },
  });
  if (saved) root.KadatModes.restored('character');
  function withRegiment(draft, regiment) {
    return { ...draft, originSource: 'regiment', regiment, regimentChoices: {}, homeworldChoices: {} };
  }
  function useRegiment(regiment) {
    ui.regiments = savedRegiments();
    resultMode = false;
    ui.step = 0;
    change(withRegiment(store.get(), regiment));
    root.KadatModes.open('character');
  }

  const deferredMenu = $('#deferred-characters');
  const deferredList = $('#deferred-character-list');
  function readDeferred() {
    return storage.read(
      S.KEYS.deferredCharacters,
      [],
      (entries) => Array.isArray(entries) && entries.every(validCharacterSave),
      null,
    );
  }
  function renderDeferred(entries) {
    deferredMenu.hidden = !entries?.length;
    deferredList.replaceChildren(...(entries ?? []).map((entry, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = entry.draft.name.trim() ||
        `Без имени · ${engine.origins(entry.draft).race.name} · ${index + 1}`;
      button.addEventListener('click', () => {
        if (!switchCharacter(entry.draft, entry.step, 'Отложенный персонаж открыт.')) return;
        const menu = deferredMenu.closest('.backup-menu');
        menu.open = false;
        menu.querySelector('summary').focus();
      });
      return button;
    }));
  }
  function switchCharacter(next, step, message) {
    const entries = readDeferred();
    const previous = { version: 2, draft: store.get(), step: ui.step };
    const baseline = engine.createDraft();
    const isEdited = Object.entries(previous.draft).some(([key, value]) =>
      key !== 'originSource' && key !== 'regiment' &&
      JSON.stringify(value) !== JSON.stringify(baseline[key])
    );
    if (!entries) {
      notify('Не удалось прочитать отложенные черновики. Текущий черновик доступен во вкладке «Персонаж».', true);
      return false;
    }
    const archive = isEdited && !entries.some((entry) =>
      JSON.stringify(entry.draft) === JSON.stringify(previous.draft)
    );
    const nextArchive = archive ? [previous, ...entries] : entries;
    if (archive && (!validCharacterSave(previous) || !storage.write(S.KEYS.deferredCharacters, nextArchive))) {
      notify('Не удалось отложить черновик. Текущий черновик доступен во вкладке «Персонаж».', true);
      return false;
    }
    renderDeferred(nextArchive);
    if (!save(next, step)) {
      notify('Не удалось сохранить другой черновик. Текущий черновик доступен во вкладке «Персонаж».', true);
      return false;
    }
    Object.assign(ui, editorState(step), { regiments: savedRegiments() });
    resultMode = false;
    undoReset = null;
    prewrittenDraft = next;
    try {
      change(next);
    } finally {
      prewrittenDraft = null;
    }
    root.KadatModes.open('character');
    notify(message);
    return true;
  }
  renderDeferred(readDeferred());
  root.addEventListener('storage', (event) => {
    if (event.key === S.KEYS.deferredCharacters) renderDeferred(readDeferred());
  });
  root.addEventListener('kadat:use-regiment', (event) => {
    switchCharacter(withRegiment(engine.createDraft(), event.detail), 0, 'Создан новый черновик персонажа из полка.');
  });
  root.addEventListener('kadat:workshop-changed', requestRender);
  root.addEventListener('kadat:regiments-changed', () => {
    ui.regiments = storage.read(
      S.KEYS.regiments,
      [],
      (v) => Array.isArray(v) && v.every(S.validateRegiment),
    );
    requestRender();
  });
  function useXeno(race) {
    root.KADAT_XENO_DATA.installRace(race);
    const d = structuredClone(store.get());
    d.raceId = race.id;
    d.mode = 'planned';
    d.rolls = engine.createDraft().rolls;
    d.plannedAdditions = engine.createDraft().plannedAdditions;
    d.transfers = [];
    d.pendingTransferFrom = null;
    d.raceChoices = {};
    d.specialtyChoices = {};
    delete d.startingKit;
    delete d.workshopSelection;
    if (!engine.specialties(d).some((s) => s.id === d.specialtyId)) d.specialtyId = 'none';
    resultMode = false;
    ui.step = 0;
    change(d);
  }
  root.KADAT_SELECT_XENO_RACE = useXeno;
  root.addEventListener('kadat:xeno-race-saved', (event) => useXeno(event.detail));
  const legacySource = storage.read(S.KEYS.source, null);
  if (!saved && legacySource?.mode === 'regiment') {
    const regiment = ui.regiments.find((r) => r.id === legacySource.regimentId);
    if (regiment) useRegiment(regiment);
  }
  root.KadatCharacterUI = {
    engine,
    store,
    getCharacter: () => engine.build(store.get()),
    useRegiment,
    useXeno,
    restore(draft) {
      resultMode = false;
      ui.step = 0;
      change(draft);
      root.KadatModes.open('character');
    },
    notify,
  };
  function openLinkedDossier() {
    if (root.location.hash !== '#dossier') return;
    ui.step = 4;
    ui.dossierView = 'profile';
    resultMode = false;
    root.KadatModes.open('character');
    render();
  }
  root.addEventListener('hashchange', openLinkedDossier);
  render();
  root.KadatModes.open('character');
  openLinkedDossier();
})(window);
