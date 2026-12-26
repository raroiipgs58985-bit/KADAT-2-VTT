// Передача готового персонажа в боевую VTT KADAT 2 (тот же адрес — общий localStorage).
// Генератор только записывает досье как есть; перевод в боевой лист и подбор оружия
// и брони по Арсеналу делает VTT (apps/client, characterFromGenerator).
(function (root) {
  'use strict';
  const KEY = 'kadat-review.kadat.generator-outbox.v1';
  const LIMIT = 20;

  // «Механика к100» A206 / «Лаз» A5. Одна выдача из конкретного поля Стрелка.
  const rifleGrantSlot = 'strelok-choice-2';
  const rifleGrantKey = 'issued:' + rifleGrantSlot;
  function issuedWeapon(character) {
    if (character?.specialty.id !== 'strelok') return null;
    const choice = character.specialtySelections?.find((c) => c.id === rifleGrantSlot);
    const text = 'Лазган хорошего качества';
    if (choice?.type !== 'equipment' || choice.values.length !== 1 || choice.values[0] !== text)
      return null;
    const equipment = character.specialtyEquipment ?? [];
    const index = equipment.indexOf(text);
    if (index === -1 || index !== equipment.lastIndexOf(text)) return null;
    return { key: rifleGrantKey, index, item: { id: 'Лаз:Лазган', name: 'Лазган', quality: 'Хорошее' } };
  }

  function reserveParts(requirements, used) {
    const parts = [];
    for (const candidates of requirements) {
      const index = candidates.find((i) => !used.has(i) && !parts.includes(i));
      if (index === undefined) return null;
      parts.push(index);
    }
    return parts;
  }

  function workshopLoadout(kit, selection = {}, character) {
    const items = kit?.items ?? [];
    const armory = root.KadatWorkshopArmory?.() ?? [];
    const W = root.KadatWorkshop;
    const issued = issuedWeapon(character);
    const slots = items.flatMap((item, index) => item.kind === 'weapon' ? [{ index, item }] : []);
    if (issued) slots.push({ index: issued.key, item: issued.item });
    const rows = [];
    const used = new Set();
    if (W && !kit?.problems?.length && armory.length) {
      for (const { index, item } of slots) {
        const base = W.weaponById(item.id);
        if (!base) continue;
        const allowed = W.attachmentsFor(base);
        const options = new Map();
        for (const build of armory) {
          if (
            build.ref !== item.id ||
            (build.quality ?? 'Обычное') !== item.quality ||
            build.pattern || build.cartridge || build.underbarrel || build.underWeapon ||
            build.oneShotPistol || W.mounts.omniDuplicates(build.mods).length
          ) continue;
          const mounts = Object.entries(build.mounts ?? {});
          if (mounts.length > W.mounts.max || new Set(mounts.map(([, mod]) => mod)).size !== mounts.length)
            continue;
          if (mounts.some(([point, mod]) => {
            const row = allowed.find((a) => a.name === mod);
            return !row || !build.mods.includes(mod) || !W.mounts.pointsOf(row).includes(point);
          })) continue;
          const universal = W.mounts.universal;
          if (mounts.length && !build.mods.includes(universal)) continue;
          // The saved profile names the mount once. Each occupied point needs its own item.
          const needed = [...build.mods, ...mounts.slice(1).map(() => universal)];
          const requirements = needed.map((name) => {
            const row = allowed.find((a) => a.name === name);
            if (!row) return [];
            const id = `Дополнения к оружию:${row.weaponType}:${row.name}`;
            const ungraded = id === 'Дополнения к оружию:Дист:Универсальное крепление';
            return items.flatMap((x, i) =>
              x.kind === 'attachment' && x.id === id && x.quality === (ungraded ? null : 'Обычное')
                ? [i]
                : [],
            );
          });
          if (build.magSource) {
            if (!build.mods.includes(W.mag.name) || !W.mag.sources().some((s) => s.id === build.magSource))
              continue;
            requirements.push(items.flatMap((x, i) =>
              x.kind === 'ammunition' && x.id === build.magSource && x.quality === 'Обычное'
                ? [i]
                : [],
            ));
          }
          if (!reserveParts(requirements, used)) continue;
          try {
            W.build(base, build.mods, null, item.quality);
          } catch {
            continue;
          }
          const key = JSON.stringify(build);
          options.set(key, { key, build, requirements });
        }
        rows.push({ index, item, options: [...options.values()] });
      }
    }
    const picked = new Map();
    const reserved = new Map();
    const keys = new Set();
    for (const row of rows) {
      const option = row.options.find((o) => o.key === selection[row.index]);
      if (!option || keys.has(option.key)) continue;
      const parts = reserveParts(option.requirements, used);
      if (!parts) continue;
      keys.add(option.key);
      picked.set(row.index, option);
      reserved.set(row.index, parts);
      parts.forEach((i) => used.add(i));
      if (typeof row.index === 'number') used.add(row.index);
    }
    const selectedKeys = new Set([...picked.keys()].map(String));
    return {
      rows,
      picked,
      used,
      issuedIndex: picked.has(rifleGrantKey) ? issued.index : -1,
      canPick(option, index) {
        if (keys.has(option.key) && picked.get(index)?.key !== option.key) return false;
        const own = reserved.get(index) ?? [];
        return Boolean(reserveParts(option.requirements, new Set([...used].filter((i) => !own.includes(i)))));
      },
      invalid: Object.keys(selection).some((index) => !selectedKeys.has(index)),
    };
  }

  function plain(character) {
    const loadout = workshopLoadout(character.startingKit, character.workshopSelection, character);
    if (loadout.invalid) throw new Error('Проверьте выбранные сборки на этапе «Досье».');
    const raceRules = (character.race.specialRules ?? []).map((rule) =>
      typeof rule === 'string' ? rule : `${rule.name}: ${rule.text}`,
    );
    return {
      format: 'kadat-generator-character',
      version: 1,
      exportedAt: new Date().toISOString(),
      name: character.name,
      gender: character.gender ?? null,
      race: {
        id: character.race.id ?? null,
        name: character.race.name,
        traits: [...(character.race.traits ?? [])],
        ...(raceRules.length ? { rules: raceRules } : {}),
      },
      world: { id: character.world.id ?? null, name: character.world.name },
      specialty: {
        id: character.specialty.id ?? null,
        name: character.specialty.name,
      },
      stats: { ...character.stats },
      skills: [...character.skills].map(([name, bonus]) => ({
        name,
        bonus: bonus ?? 0,
      })),
      talents: [...character.talents],
      wounds: character.wounds,
      equipment: (character.specialtyEquipment ?? [])
        .filter((_, i) => i !== loadout.issuedIndex)
        .map(String),
      // Выбранная сборка заменяет передаваемую базу и включает уже выбранные модули.
      weapons: [...loadout.picked.values()].map(({ build }) => build),
      // Стартовые предметы расы (решения автора 2026-12-03): именные вещи сверх выбора,
      // выбранные предметы с качеством, массой и замечаниями проверки — как есть.
      ...(character.startingKit
        ? { startingKit: JSON.parse(JSON.stringify({
            ...character.startingKit,
            items: (character.startingKit.items ?? []).filter((_, index) => !loadout.used.has(index)),
          })) }
        : {}),
      traits: [...(character.specialtyTraits ?? [])].map(String),
      rules: [
        ...(character.specialtyRules ?? []).map((r) =>
          typeof r === 'string' ? r : JSON.stringify(r),
        ),
        ...(character.installedAugmetics ?? []).map(({ name, quality, description, row, calculatedEffects }) =>
          `Аугметика установлена: ${name} (${quality}). ${description} ${(calculatedEffects ?? []).join(". ")} [Арсенал, Аугметика, строка ${row}]`,
        ),
      ],
    };
  }
  function read() {
    try {
      const list = JSON.parse(root.localStorage.getItem(KEY) ?? '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }
  root.KadatVttExport = {
    KEY,
    plain,
    workshopLoadout,
    send(character) {
      const entry = plain(character);
      const list = read().filter((e) => e && e.name !== entry.name);
      list.unshift(entry);
      root.localStorage.setItem(KEY, JSON.stringify(list.slice(0, LIMIT)));
      return entry;
    },
  };
  // «← В KADAT VTT»: go back to the VTT page the generator was opened from; the link address
  // is only a fallback (a hosted page may not live at «../»).
  if (root.document)
    root.document.addEventListener('click', (e) => {
      const link = e.target && e.target.closest && e.target.closest('#back-to-vtt');
      if (!link) return;
      const sameSite =
        root.document.referrer && new URL(root.document.referrer).origin === root.location.origin;
      if (sameSite && root.history.length > 1) {
        e.preventDefault();
        root.history.back();
      }
    });
  if (root.KadatExports) {
    root.KadatExports.register('kadat-vtt', {
      download: (c) => root.KadatVttExport.send(c),
    });
    root.KadatExports.register('kadat-vtt-file', {
      download(character) {
        const { KadatUI: ui } = root;
        ui.download(
          JSON.stringify(plain(character), null, 2) + '\n',
          `${ui.fileName(character.name)}.kadat-generator-character.json`,
          'application/json',
        );
      },
    });
  }
})(window);
