(() => {
  const main = document.querySelector(".console-screen");
  const dialog = document.createElement("dialog");
  if (!main || !dialog.showModal) return;

  dialog.className = "console-picker";
  dialog.setAttribute("aria-labelledby", "console-picker-title");
  dialog.innerHTML = `
    <header><h2 id="console-picker-title" tabindex="-1"></h2><button type="button" data-picker-close>Закрыть</button></header>
    <p class="picker-status" aria-live="polite"></p>
    <input type="search" aria-label="Поиск по вариантам" placeholder="Найти вариант">
    <div class="picker-options" role="group" aria-label="Варианты"></div>`;
  document.body.append(dialog);
  const title = dialog.querySelector("h2");
  const status = dialog.querySelector(".picker-status");
  const search = dialog.querySelector("input");
  const list = dialog.querySelector(".picker-options");
  const triggers = new WeakMap();
  let active;
  let historyOpen = false;

  function labelFor(select) {
    const label = select.labels?.[0] ?? select.closest("label");
    return (
      select.getAttribute("aria-label") ||
      Array.from(label?.childNodes ?? [])
        .filter((node) => node.nodeType === Node.TEXT_NODE || node.matches?.(".field-label"))
        .map((node) => node.textContent.trim())
        .filter(Boolean)
        .join(" ") ||
      "Выберите вариант"
    );
  }

  function controls(source) {
    return source.matches("select") ? [source] : Array.from(source.querySelectorAll("select"));
  }

  function describe(source) {
    const slots = controls(source);
    const selected = slots.flatMap((select) => select.value ? [select.selectedOptions[0].textContent] : []);
    const grouped = !source.matches("select");
    return {
      name: grouped ? source.querySelector("legend").textContent : labelFor(source),
      value: grouped
        ? `${selected.length}/${slots.length} · ${selected.join(", ") || "Выбрать"}`
        : slots[0].selectedOptions[0]?.textContent || "Выбрать",
    };
  }

  function refreshTrigger(source) {
    const trigger = triggers.get(source);
    const { name, value } = describe(source);
    trigger.textContent = value;
    trigger.setAttribute("aria-label", `${name}: ${value}`);
    trigger.disabled = controls(source).every((select) => select.disabled);
  }

  function bind(source) {
    if (triggers.has(source)) return;
    const grouped = !source.matches("select");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "console-choice";
    trigger.setAttribute("aria-haspopup", "dialog");
    triggers.set(source, trigger);
    const update = () => refreshTrigger(source);
    update();
    if (grouped) {
      source.classList.add("console-group");
      source.append(trigger);
    } else {
      source.classList.add("console-native");
      source.after(trigger);
    }
    source.addEventListener("change", update);
    trigger.addEventListener("click", () => {
      active = { source, grouped, id: source.id, focus: source.dataset.focus,
        key: source.dataset.consoleGroup };
      search.value = "";
      render();
      list.scrollTop = 0;
      history.pushState({ ...history.state, kadatPicker: true }, "");
      historyOpen = true;
      dialog.showModal();
      title.focus();
    });
  }

  function current() {
    if (active?.source.isConnected) return active.source;
    if (active?.grouped) return main.querySelector(`[data-console-group="${CSS.escape(active.key)}"]`);
    if (active?.id) return document.getElementById(active.id);
    if (active?.focus) return main.querySelector(`select[data-focus="${CSS.escape(active.focus)}"]`);
    return null;
  }

  function render(focusValue) {
    const source = current();
    if (!source) return dismiss();
    const slots = controls(source);
    const grouped = active.grouped;
    const free = slots.find((select) => !select.value && !select.disabled);
    const query = search.value.trim().toLocaleLowerCase("ru");
    const { name, value } = describe(source);
    title.textContent = name;
    status.textContent = grouped
      ? `${value}${free ? "" : " · Снимите один вариант, чтобы заменить его"}`
      : "";
    const configuredEmpty = source.dataset.pickerEmpty;
    const options = Array.from(slots[0].options);
    if (options.some((option) => option.dataset.pickerHint)) {
      const priority = (option) => !option.value ? 2 : option.dataset.pickerHint ? 1 : 0;
      options.sort((left, right) => priority(left) - priority(right));
    }
    const buttons = [];
    for (const option of options) {
      const text = option.textContent.trim();
      if (((grouped || configuredEmpty) && !option.value) || !text.toLocaleLowerCase("ru").includes(query)) continue;
      const selected = slots.find((select) => select.value === option.value);
      const target = grouped ? selected ?? free : slots[0];
      const allowed = grouped
        ? target && Array.from(target.options).find((candidate) => candidate.value === option.value)
        : option;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.setAttribute("aria-label", text);
      if (option.dataset.pickerHint) {
        const hint = document.createElement("small");
        hint.className = "picker-hint";
        hint.textContent = option.dataset.pickerHint;
        hint.id = `picker-hint-${buttons.length}`;
        button.setAttribute("aria-describedby", hint.id);
        button.append(hint);
      }
      button.setAttribute("aria-pressed", String(Boolean(selected)));
      const unavailable = !target || target.disabled || !allowed || allowed.closest("optgroup")?.disabled || (!selected && allowed.disabled);
      button.setAttribute("aria-disabled", String(Boolean(unavailable)));
      button.addEventListener("click", () => {
        if (unavailable) return;
        target.value = grouped && selected ? "" : option.value;
        target.dispatchEvent(new Event("change", { bubbles: true }));
        if (grouped) render(option.value);
        else dismiss();
      });
      if (focusValue === option.value) button.dataset.restoreFocus = "";
      buttons.push(button);
    }
    if (!buttons.length) {
      const empty = document.createElement("p");
      empty.textContent = configuredEmpty || "Нет подходящих вариантов";
      buttons.push(empty);
    }
    list.replaceChildren(...buttons);
    if (focusValue !== undefined) (list.querySelector("[data-restore-focus]") ?? search).focus();
  }

  function dismiss() {
    if (!dialog.open) return;
    if (historyOpen) {
      historyOpen = false;
      history.back();
    } else dialog.close();
  }

  dialog.addEventListener("close", () => {
    const source = current();
    active = null;
    if (source) {
      bind(source);
      triggers.get(source)?.focus({ preventScroll: true });
    }
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    dismiss();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target.closest("[data-picker-close]")) dismiss();
  });
  search.addEventListener("input", () => render());
  dialog.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    const options = Array.from(list.querySelectorAll("button"));
    if (!options.length) return;
    event.preventDefault();
    const index = options.indexOf(document.activeElement);
    const next = index === -1 ? 0 : (index + options.length + (event.key === "ArrowDown" ? 1 : -1)) % options.length;
    options[next].focus();
  });
  window.addEventListener("popstate", () => {
    historyOpen = false;
    if (dialog.open) dialog.close();
  });

  const selector = "select, [data-console-group]";
  function enhance(node) {
    if (!(node instanceof Element)) return;
    const sources = [...(node.matches(selector) ? [node] : []), ...node.querySelectorAll(selector)];
    for (const source of sources) {
      if (source.matches("select") && source.closest("[data-console-group]")) continue;
      if (source.multiple || source.size > 1 || source.closest("[data-console-native]")) continue;
      bind(source);
    }
  }
  enhance(main);
  new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach(enhance);
      // Some editors replace only their option list or disabled state.
      const select = record.target.closest?.("select");
      const source = select?.closest("[data-console-group]") ?? select;
      if (source && triggers.has(source)) refreshTrigger(source);
    }
  }).observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
})();
