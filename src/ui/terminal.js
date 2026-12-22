(() => {
  const main = document.querySelector("#main-content");
  const screen = document.querySelector(".console-screen");
  const drawer = document.createElement("dialog");
  if (!screen || !drawer.showModal || !window.matchMedia) return;

  const compact = window.matchMedia("(max-width: 780px), (pointer: coarse) and (hover: none)");
  const routes = {
    character: ["#builder-view", "#result-view", "#wizard-next, #wizard-submit", "#wizard-prev", "#return-to-builder", "#wizard-xp-status"],
    regiment: ["#regiment-builder-view", "#regiment-result-view", "#regiment-next, #regiment-submit", "#regiment-prev", "#use-regiment-for-character", "#regiment-points-status"],
    xeno: ["#xeno-builder-view", "#xeno-result-view", "#xeno-next, #xeno-submit", "#xeno-prev", "#xeno-return", "#xeno-roll-status"],
    "power-armor": ["#power-armor-builder-view", "#power-armor-result-view", "#pa-next, #pa-submit", "#pa-prev", "#pa-return", "#pa-mass"],
    workshop: ["#workshop-view", "", "#ws-save", "", "", ""],
  };
  const context = document.createElement("header");
  context.className = "terminal-context";
  context.innerHTML = '<div><span>КАДАТ</span><strong></strong></div><p></p>';
  screen.before(context);
  const modeLabel = context.querySelector("strong");
  const readout = context.querySelector("p");
  const bar = document.createElement("nav");
  bar.className = "terminal-controls";
  bar.setAttribute("aria-label", "Управление терминалом");
  bar.innerHTML = '<button type="button" data-registry-open>Реестр</button><button type="button" data-terminal-prev>Назад</button><button type="button" data-terminal-main></button>';
  const registryButton = bar.querySelector("[data-registry-open]");
  const prevButton = bar.querySelector("[data-terminal-prev]");
  const mainButton = bar.querySelector("[data-terminal-main]");
  registryButton.setAttribute("aria-haspopup", "dialog");
  main.append(bar);

  drawer.className = "terminal-drawer";
  drawer.setAttribute("aria-labelledby", "terminal-registry-title");
  drawer.innerHTML = '<header><h2 id="terminal-registry-title">Реестр</h2><button type="button" data-registry-close>Закрыть</button></header><div class="terminal-registry"></div>';
  document.body.append(drawer);
  const registry = drawer.querySelector(".terminal-registry");
  const backup = document.querySelector(".backup-menu");
  const hardwareMode = document.querySelector("[data-hardware-mode]");
  const hardwareReading = document.querySelector("[data-hardware-reading]");
  const hardwareSave = document.querySelector("[data-hardware-save]");
  document.querySelector("[data-hardware-files]")?.addEventListener("click", () => {
    backup.open = !backup.open;
    backup.querySelector("summary").focus();
  });
  const backupHome = document.createComment("Место меню черновиков");
  backup.before(backupHome);

  const query = (selector, parent = document) => selector ? parent.querySelector(selector) : null;
  const available = (node) => node && !node.closest("[hidden], .hidden");
  const clean = (text) => String(text ?? "").trim().replace(/\s+/g, " ");
  const active = (selector, parent = document) =>
    selector ? [...parent.querySelectorAll(selector)].find(available) : null;

  function current() {
    const mode = document.body.dataset.registryMode;
    const route = routes[mode];
    const root = query(route[0]);
    const output = active(route[1]);
    const editor = output ?? root;
    const selected = query("#registry-mode-switch button.is-active");
    const step = query(".wizard-step-button.is-active strong", root);
    const group = query(".console-stations [aria-pressed=true]", root);
    const label = clean(selected?.textContent);
    const record = output ? (mode === "character" ? "Досье" : "Формуляр") :
      clean(step?.textContent ?? group?.textContent);
    const activePage = active('.station-pages-nav [aria-pressed="true"]', editor);
    const subsection = activePage?.closest('[data-station-active="false"]') ? "" : clean(activePage?.textContent);
    return { root, output, editor, label, record, subsection, route };
  }

  function actionFor(model, previous) {
    if (model.output) {
      const selector = previous ? "#return-to-builder, #regiment-return, #xeno-return, #pa-return" : model.route[4];
      return active(selector, model.output);
    }
    return active(model.route[previous ? 3 : 2], model.root);
  }

  function refresh() {
    const model = current();
    modeLabel.textContent = [model.label, model.record, model.subsection].filter(Boolean).join(" / ");
    readout.textContent = clean(query(model.route[5])?.textContent) ||
      clean(query("#save-status")?.textContent);
    if (hardwareMode) hardwareMode.textContent = model.label;
    if (hardwareReading) hardwareReading.textContent = readout.textContent;
    if (hardwareSave) hardwareSave.textContent = clean(query("#save-status")?.textContent);
    for (const [button, previous] of [[prevButton, true], [mainButton, false]]) {
      const target = actionFor(model, previous);
      const sameAsBack = !previous && model.output && target === actionFor(model, true);
      button.hidden = !target || sameAsBack;
      button.disabled = Boolean(target?.disabled);
      if (target && !previous) button.textContent = clean(target.textContent);
    }
  }

  function addGroup(title, controls, labelFor = (button) => clean(button.textContent)) {
    const options = Array.from(controls).filter((control) => available(control) && !control.disabled);
    if (!options.length) return;
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    heading.textContent = title;
    section.append(heading);
    for (const target of options) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = labelFor(target);
      button.setAttribute("aria-label", button.textContent);
      if (target.matches('[aria-pressed="true"], [aria-current="step"], .is-active')) {
        button.setAttribute("aria-current", "true");
      }
      button.addEventListener("click", () => {
        drawer.close();
        if (target.dataset.stationSelect) {
          target.closest("[data-station-root]")?.querySelector('[data-station-show="work"]')?.click();
        }
        target.click();
        window.scrollTo({ top: 0, behavior: "instant" });
      });
      section.append(button);
    }
    registry.append(section);
  }

  function openRegistry() {
    const { root, editor, output } = current();
    registry.replaceChildren();
    addGroup("Модули", document.querySelectorAll("#registry-mode-switch button"));
    addGroup("Этапы", root.querySelectorAll(".wizard-progress button"),
      (button) => clean(query("strong", button)?.textContent));
    addGroup("Разделы мастерской", root.querySelectorAll(".console-stations button"));
    addGroup("Рабочая область", root.querySelectorAll(".station-switch button"));
    const visiblePages = [...editor.querySelectorAll(".station-pages-nav")].filter((node) =>
      !node.closest('[data-station-active="false"]'));
    addGroup("Разделы записи", visiblePages.flatMap((node) => [...node.children]));
    addGroup("Действия", editor.querySelectorAll(
      ".result-toolbar button, .wizard-controls button.quiet, .wizard-controls button.danger-quiet",
    ));
    backup.open = false;
    registry.append(backup);
    drawer.showModal();
    drawer.querySelector("[data-registry-close]").focus();
  }

  registryButton.addEventListener("click", openRegistry);
  drawer.querySelector("[data-registry-close]").addEventListener("click", () => drawer.close());
  drawer.addEventListener("click", (event) => {
    if (event.target === drawer) drawer.close();
  });
  drawer.addEventListener("close", () => {
    backup.open = false;
    backupHome.after(backup);
    if (compact.matches) registryButton.focus({ preventScroll: true });
  });
  drawer.addEventListener("click", (event) => {
    const fromDeferredList = event.target.closest("button") &&
      event.composedPath().some((node) => node.id === "deferred-character-list");
    if (event.target.closest("#backup-export, #backup-import") || fromDeferredList) drawer.close();
  });

  function runAction(previous) {
    const model = current();
    const target = actionFor(model, previous);
    if (!target) return;
    if (target.closest(".wizard-controls")) {
      model.root.querySelector('[data-station-show="work"]')?.click();
    }
    target.click();
  }
  prevButton.addEventListener("click", () => runAction(true));
  mainButton.addEventListener("click", () => runAction(false));
  function setLayout() {
    document.body.classList.toggle("terminal-compact", compact.matches && !document.querySelector("#console-editors"));
    if (!compact.matches && drawer.open) drawer.close();
    refresh();
  }
  const viewport = window.visualViewport;
  let unoccludedHeight = viewport?.height ?? window.innerHeight;
  function syncKeyboard() {
    if (!viewport) return;
    const editing = document.activeElement?.matches('input:not([type="checkbox"], [type="radio"], [type="file"]), textarea');
    if (!editing) unoccludedHeight = viewport.height;
    const keyboard = editing && viewport.scale === 1 && unoccludedHeight - viewport.height > 120;
    document.body.classList.toggle("terminal-keyboard", Boolean(keyboard));
  }
  viewport?.addEventListener("resize", syncKeyboard);
  document.addEventListener("focusout", () => requestAnimationFrame(syncKeyboard));
  compact.addEventListener("change", setLayout);
  const observer = new MutationObserver(refresh);
  observer.observe(screen, { childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ["class", "disabled", "hidden", "aria-pressed", "data-station-active"] });
  observer.observe(document.body, { attributes: true, attributeFilter: ["data-registry-mode"] });
  setLayout();
})();
