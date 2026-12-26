(() => {
  const screen = document.querySelector(".console-screen");
  if (!screen || !window.matchMedia) return;
  const pages = new Map();
  const panelLabels = [
    ["list", "Список"],
    ["work", "Редактор"],
    ["data", "Параметры"],
  ];
  const mobile = window.matchMedia("(max-width: 780px), (pointer: coarse) and (hover: none)");

  function setStation(root, value) {
    root.dataset.stationView = value;
    const controls = root.querySelector(":scope > .station-switch");
    for (const control of controls?.children ?? []) {
      control.setAttribute("aria-pressed", String(control.dataset.stationShow === value));
    }
  }

  function mountStation(root) {
    if (root.querySelector(":scope > .station-switch")) return;
    const controls = document.createElement("nav");
    controls.className = "station-switch";
    controls.setAttribute("aria-label", "Рабочая область");
    for (const [value, label] of panelLabels) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.stationShow = value;
      button.textContent = label;
      controls.append(button);
    }
    root.prepend(controls);
    setStation(root, root.dataset.stationDefault ?? "work");
  }

  function setPage(root, selected) {
    pages.set(root.dataset.stationPages, selected);
    for (const page of root.querySelectorAll(":scope > [data-station-page]")) {
      page.dataset.stationActive = String(page.dataset.stationPage === selected);
    }
    for (const button of root.querySelectorAll(":scope > nav > button")) {
      button.setAttribute("aria-pressed", String(button.dataset.stationSelect === selected));
    }
  }

  function mountPages(root) {
    if (root.querySelector(":scope > .station-pages-nav")) return;
    const children = root.querySelectorAll(":scope > [data-station-page]");
    if (!children.length) return;
    const controls = document.createElement("nav");
    controls.className = "station-pages-nav";
    controls.setAttribute("aria-label", "Раздел записи");
    for (const page of children) {
      const label = page.dataset.stationPage;
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.stationSelect = label;
      button.textContent = label;
      controls.append(button);
    }
    root.prepend(controls);
    const preferred = pages.get(root.dataset.stationPages);
    const selected = [...children].find((page) => page.dataset.stationPage === preferred) ?? children[0];
    setPage(root, selected.dataset.stationPage);
  }

  const selector = "[data-station-root], [data-station-pages]";
  function mount(node) {
    if (!(node instanceof Element)) return;
    const elements = [...(node.matches(selector) ? [node] : []), ...node.querySelectorAll(selector)];
    for (const element of elements) {
      if (element.hasAttribute("data-station-root")) mountStation(element);
      else mountPages(element);
    }
  }
  mount(screen);
  new MutationObserver((records) => {
    for (const record of records) record.addedNodes.forEach(mount);
  }).observe(screen, { childList: true, subtree: true });

  screen.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    const station = button.closest("[data-station-root]");
    if (button.dataset.stationShow) {
      setStation(station, button.dataset.stationShow);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    if (button.dataset.stationSelect) {
      setPage(button.closest("[data-station-pages]"), button.dataset.stationSelect);
    }
    if (mobile.matches && station && button.matches(
      ".station-list .wizard-step-button, [data-ws-base], [data-ws-edit]",
    )) {
      setStation(station, "work");
      // Moving within the workspace keeps the list position available to return to.
      if (button.matches("[data-ws-base]")) {
        requestAnimationFrame(() => station.querySelector("#ws-name")?.focus({ preventScroll: true }));
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    }
  }, true);

  rootViewForValidation();
  function rootViewForValidation() {
    // A validation jump may land in a different record and subsection.
    window.addEventListener("kadat:station-validation", (event) => {
      const { stage, field } = event.detail;
      const root = stage.closest("[data-station-root]");
      if (root) setStation(root, "work");
      const target = field && [...stage.querySelectorAll("[data-error-field]")]
        .find((node) => node.dataset.errorField === field);
      const page = target?.closest("[data-station-page]");
      if (page) {
        const group = page.closest("[data-station-pages]");
        mountPages(group);
        setPage(group, page.dataset.stationPage);
      }
    });
  }
})();
