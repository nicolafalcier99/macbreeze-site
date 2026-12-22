// A working copy of the app's Overview window: same layout, wording, colours and rules as
// OverviewView, TemperatureCard, TemperatureTrend and FanCurveEditorView in the app. The readings
// are simulated, and nothing here touches a real fan.
(() => {
  const card = document.getElementById("fan-demo-card");
  if (!card) return;

  const byId = (id) => document.getElementById(id);
  const fansEl = byId("fan-demo-fans");
  const bannerEl = byId("fan-demo-banner");
  const linkEl = byId("fan-demo-link");
  const blastEl = byId("fan-demo-blast");
  const appsEl = byId("fan-demo-apps");
  const captionEl = byId("fan-demo-caption");
  const pageEl = card.querySelector(".fan-demo-page");
  const SVG_NS = "http://www.w3.org/2000/svg";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TEMP_MIN = 30;
  const TEMP_MAX = 100;
  const MIN_POINTS = 4; // FanCurve.minimumPointCount
  const RPM_MIN = 1200;
  const RPM_MAX = 6800;
  const RPM_STEP = 25 / (RPM_MAX - RPM_MIN); // the app's arrow-key steps, as a share of the range
  const RPM_STEP_SHIFT = 125 / (RPM_MAX - RPM_MIN);
  const AUTO_BLAST_TRIP = 95; // AutoBlastMonitor's defaults
  const AUTO_BLAST_RELEASE = 85;
  const AUTO_BLAST_TRIP_HOLD = 4;
  const AUTO_BLAST_RELEASE_HOLD = 10;
  const AUTO_CURVE = [[30, 0.02], [60, 0.05], [72, 0.18], [85, 0.5], [95, 0.85], [100, 1]];
  const DEFAULT_CURVE = [[50, 0], [65, 0.35], [80, 0.75], [90, 1]]; // FanCurve.default

  const APPS = {
    resolve: { label: "DaVinci Resolve", icon: "images/app-davinci.png", curve: [[50, 0.1], [62, 0.3], [75, 0.55], [90, 0.8]], load: 72 },
    blender: { label: "Blender", icon: "images/app-blender.png", curve: [[40, 0.2], [55, 0.55], [68, 0.85], [80, 1]], load: 72 },
    ai: { label: "Claude", icon: "images/app-claude.png", fixed: 1, load: 72 },
  };

  let nextPointId = 1;
  const makeCurve = (points) => points.map(([temp, speed]) => ({ id: nextPointId++, temp, speed }));
  const makeFan = (id, side) => ({
    id,
    side,
    mode: "auto",
    manual: null, // what you last chose for Manual, kept when you switch away, as the app does
    curve: makeCurve(DEFAULT_CURVE),
    expanded: true,
    speed: 0.05,
    selected: null,
    resetting: false,
  });

  const state = {
    fans: [makeFan(0, "Left"), makeFan(1, "Right")],
    linked: true,
    blast: false,
    autoBlast: false,
    app: "none",
    temp: 48,
    gpu: 44,
    breathe: 0.1,
  };
  let hotFor = 0;
  let coolFor = 0;

  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const lockedApp = () => (state.app === "none" ? null : APPS[state.app]);
  const levelOf = (celsius) => (celsius >= 80 ? "Hot" : celsius >= 60 ? "Warm" : "Normal");
  const rpmOf = (share) => RPM_MIN + Math.round(share * (RPM_MAX - RPM_MIN));
  const formatRpm = (rpm) => String(rpm);

  function speedOn(points, temp) {
    const first = points[0];
    const last = points[points.length - 1];
    const tempOf = (p) => (Array.isArray(p) ? p[0] : p.temp);
    const speedOf = (p) => (Array.isArray(p) ? p[1] : p.speed);
    if (temp <= tempOf(first)) return speedOf(first);
    if (temp >= tempOf(last)) return speedOf(last);
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (temp <= tempOf(b)) {
        const span = tempOf(b) - tempOf(a);
        return span > 0 ? speedOf(a) + (speedOf(b) - speedOf(a)) * ((temp - tempOf(a)) / span) : speedOf(a);
      }
    }
    return speedOf(last);
  }

  // The speed each fan is being told to run at right now. The hottest of CPU and GPU drives Sensor.
  function commanded(fan) {
    if (state.blast || state.autoBlast) return 1;
    const app = lockedApp();
    if (app) return app.fixed === undefined ? speedOn(app.curve, state.temp) : app.fixed;
    const lead = state.linked ? state.fans[0] : fan;
    if (lead.mode === "manual") return lead.manual ?? lead.speed;
    if (lead.mode === "sensor") return speedOn(lead.curve, state.temp);
    return speedOn(AUTO_CURVE, state.temp);
  }

  function simulate(dt) {
    const app = lockedApp();
    const load = app ? app.load : 46 + 58 * state.breathe;
    const average = (state.fans[0].speed + state.fans[1].speed) / 2;
    const target = Math.max(38, load - 26 * average);
    state.temp += (target - state.temp) * Math.min(1, dt * 0.4);
    state.gpu += (target - 4 - state.gpu) * Math.min(1, dt * 0.4);
    for (const fan of state.fans) fan.speed += (commanded(fan) - fan.speed) * Math.min(1, dt * 1.3);

    if (!state.autoBlast) {
      hotFor = state.temp >= AUTO_BLAST_TRIP ? hotFor + dt : 0;
      if (hotFor >= AUTO_BLAST_TRIP_HOLD) {
        state.autoBlast = true;
        coolFor = 0;
        rebuild();
      }
    } else {
      coolFor = state.temp <= AUTO_BLAST_RELEASE ? coolFor + dt : 0;
      if (coolFor >= AUTO_BLAST_RELEASE_HOLD) {
        state.autoBlast = false;
        hotFor = 0;
        rebuild();
      }
    }
  }

  function settleNow() {
    for (let i = 0; i < 60; i++) simulate(0.5);
  }

  // ---------- Small DOM helpers ----------
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const svgEl = (name, attrs = {}, parent) => {
    const node = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (parent) parent.appendChild(node);
    return node;
  };
  const ICONS = {
    chevronRight: '<path d="M6 3.5 10.5 8 6 12.5"/>',
    chevronDown: '<path d="M3.5 6 8 10.5 12.5 6"/>',
    info: '<circle cx="8" cy="8" r="6.2"/><path d="M8 7.2v4M8 4.9v.4"/>',
    plus: '<circle cx="8" cy="8" r="6.2"/><path d="M8 5v6M5 8h6"/>',
    minus: '<circle cx="8" cy="8" r="6.2"/><path d="M5 8h6"/>',
    reset: '<path d="M3.2 8a4.8 4.8 0 1 0 1.5-3.5L3 6.2M3 2.8v3.4h3.4"/>',
  };
  const icon = (name) => {
    const holder = el("span", "fan-demo-icon");
    holder.setAttribute("aria-hidden", "true");
    holder.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
    return holder;
  };

  // Everything drawn fresh on each frame registers here; a rebuild clears the list.
  let views = [];

  // ---------- The curve editor ----------
  const PLOT = { left: 38, top: 2, width: 240, height: 140, inset: 8 };
  const VIEW_WIDTH = PLOT.left + PLOT.width + 10;
  const VIEW_HEIGHT = PLOT.top + PLOT.height + 18;
  const xOf = (temp) => PLOT.left + PLOT.inset + ((clamp(temp, TEMP_MIN, TEMP_MAX) - TEMP_MIN) / (TEMP_MAX - TEMP_MIN)) * (PLOT.width - PLOT.inset * 2);
  const yOf = (speed) => PLOT.top + PLOT.inset + (1 - clamp(speed, 0, 1)) * (PLOT.height - PLOT.inset * 2);
  const tempFromX = (x) => TEMP_MIN + ((x - PLOT.left - PLOT.inset) / (PLOT.width - PLOT.inset * 2)) * (TEMP_MAX - TEMP_MIN);
  const speedFromY = (y) => 1 - (y - PLOT.top - PLOT.inset) / (PLOT.height - PLOT.inset * 2);

  function buildEditor(fan, fixedCurve) {
    const readOnly = Boolean(fixedCurve);
    const points = () => fixedCurve || fan.curve;
    const root = el("div", "fan-demo-editor");

    const graphHead = el("div", "fan-demo-editor-head");
    graphHead.append(el("span", "", "Fan speed"));
    if (!readOnly) {
      const help = el("button", "fan-demo-plain");
      help.type = "button";
      help.setAttribute("aria-label", "How to use the fan curve editor");
      help.append(icon("info"));
      const pop = el("p", "fan-demo-help", `Drag points to reshape, double-click empty space (or use + below) to add one, drag a point off the graph to remove it (minimum ${MIN_POINTS}). Select a point (click, or its number on the right) and use arrow keys to nudge it, or type exact values. The amber dot marks the current temperature and the speed the curve asks for there.`);
      pop.hidden = true;
      help.addEventListener("click", () => { pop.hidden = !pop.hidden; });
      graphHead.append(help, pop);
    }
    root.append(graphHead);

    const columns = el("div", "fan-demo-editor-columns");
    root.append(columns);
    const graph = el("div", "fan-demo-graph");
    columns.append(graph);

    const svg = svgEl("svg", { class: "fan-demo-plot", viewBox: `0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`, role: "group", "aria-label": "Fan speed in percent against temperature in degrees Celsius" });
    graph.append(svg);
    svgEl("rect", { class: "fan-demo-plot-panel", x: PLOT.left, y: PLOT.top, width: PLOT.width, height: PLOT.height, rx: 6 }, svg);
    for (const percent of [100, 75, 50, 25, 0]) {
      svgEl("line", { class: "fan-demo-grid-h", x1: PLOT.left, x2: PLOT.left + PLOT.width, y1: yOf(percent / 100), y2: yOf(percent / 100) }, svg);
      const label = svgEl("text", { class: "fan-demo-axis-text", x: PLOT.left - 5, y: yOf(percent / 100) + 3.5, "text-anchor": "end" }, svg);
      label.textContent = percent;
    }
    for (let temp = 30; temp <= 100; temp += 10) {
      svgEl("line", { class: "fan-demo-grid-v", x1: xOf(temp), x2: xOf(temp), y1: PLOT.top, y2: PLOT.top + PLOT.height }, svg);
      const label = svgEl("text", { class: "fan-demo-axis-text", x: xOf(temp), y: PLOT.top + PLOT.height + 13, "text-anchor": "middle" }, svg);
      label.textContent = `${temp}°`;
    }
    const area = svgEl("path", { class: "fan-demo-curve-fill" }, svg);
    const line = svgEl("path", { class: "fan-demo-curve-line" }, svg);
    const marker = svgEl("line", { class: "fan-demo-marker", y1: PLOT.top, y2: PLOT.top + PLOT.height }, svg);
    const handlesGroup = svgEl("g", {}, svg);
    const dot = svgEl("circle", { class: "fan-demo-marker-dot", r: 5 }, svg);
    graph.append(el("p", "fan-demo-axis-x", "Temperature"));

    const sorted = () => { if (!readOnly) fan.curve.sort((a, b) => a.temp - b.temp); };
    const pointer = (event) => {
      const rect = svg.getBoundingClientRect();
      const scale = VIEW_WIDTH / rect.width;
      return { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * scale };
    };

    const handles = new Map();
    function syncHandles() {
      const seen = new Set();
      for (const point of points()) {
        seen.add(point.id ?? point);
        if (readOnly || handles.has(point.id)) continue;
        const handle = svgEl("g", { class: "fan-demo-handle", tabindex: 0, role: "slider", "aria-valuemin": 0, "aria-valuemax": 100 }, handlesGroup);
        svgEl("circle", { class: "fan-demo-handle-hit", r: 16 }, handle);
        const face = svgEl("circle", { class: "fan-demo-handle-dot", r: 6 }, handle);
        const tip = svgEl("title", {}, handle);
        handles.set(point.id, { handle, face, tip });
        handle.addEventListener("pointerdown", (event) => {
          event.preventDefault();
          fan.selected = point.id;
          handle.focus({ preventScroll: true });
          const move = (e) => {
            const at = pointer(e);
            point.temp = Math.round(clamp(tempFromX(at.x), TEMP_MIN, TEMP_MAX));
            point.speed = clamp(speedFromY(at.y), 0, 1);
            sorted();
            afterChange();
          };
          const stop = (e) => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", stop);
            window.removeEventListener("pointercancel", stop);
            const at = pointer(e);
            const margin = 24;
            const outside = at.x < PLOT.left - margin || at.x > PLOT.left + PLOT.width + margin || at.y < PLOT.top - margin || at.y > PLOT.top + PLOT.height + margin;
            if (outside && e.type === "pointerup") removePoint(point.id);
          };
          window.addEventListener("pointermove", move);
          window.addEventListener("pointerup", stop);
          window.addEventListener("pointercancel", stop);
        });
        handle.addEventListener("keydown", (event) => {
          const big = event.shiftKey;
          const moves = {
            ArrowLeft: [big ? -5 : -1, 0],
            ArrowRight: [big ? 5 : 1, 0],
            ArrowUp: [0, big ? RPM_STEP_SHIFT : RPM_STEP],
            ArrowDown: [0, big ? -RPM_STEP_SHIFT : -RPM_STEP],
          };
          const change = moves[event.key];
          if (!change) return;
          event.preventDefault();
          point.temp = clamp(point.temp + change[0], TEMP_MIN, TEMP_MAX);
          point.speed = clamp(point.speed + change[1], 0, 1);
          fan.selected = point.id;
          sorted();
          afterChange();
        });
      }
      for (const [id, parts] of handles) {
        if (!seen.has(id)) {
          parts.handle.remove();
          handles.delete(id);
        }
      }
    }

    function removePoint(id) {
      if (fan.curve.length <= MIN_POINTS) return;
      fan.curve = fan.curve.filter((p) => p.id !== id);
      if (fan.selected === id) fan.selected = null;
      afterChange();
    }
    function addPoint(temp, speed) {
      fan.curve.push({ id: nextPointId++, temp: Math.round(clamp(temp, TEMP_MIN, TEMP_MAX)), speed: clamp(speed, 0, 1) });
      sorted();
      afterChange();
    }

    let listEl = null;
    let addEl = null;
    if (!readOnly) {
      svg.addEventListener("dblclick", (event) => {
        if (event.target.closest(".fan-demo-handle")) return;
        const at = pointer(event);
        addPoint(tempFromX(at.x), speedFromY(at.y));
      });

      const side = el("div", "fan-demo-points-col");
      columns.append(side);
      listEl = el("ol", "fan-demo-points");
      side.append(listEl);

      const actions = el("div", "fan-demo-point-actions");
      addEl = el("button", "fan-demo-plain fan-demo-add");
      addEl.type = "button";
      addEl.append(icon("plus"), el("span", "", "Add Point"));
      addEl.addEventListener("click", () => addPoint(65, speedOn(fan.curve, 65)));
      const resetEl = el("button", "fan-demo-plain fan-demo-reset");
      resetEl.type = "button";
      resetEl.append(icon("reset"), el("span", "", "Reset"));
      resetEl.addEventListener("click", () => { fan.resetting = true; afterChange(); });
      actions.append(addEl, resetEl);
      side.append(actions);

      const confirm = el("div", "fan-demo-confirm");
      confirm.hidden = true;
      confirm.append(el("strong", "", "Reset this fan curve?"), el("p", "", "This discards all your edits to this curve and can’t be undone."));
      const yes = el("button", "fan-demo-confirm-yes", "Reset to Default");
      yes.type = "button";
      yes.addEventListener("click", () => {
        fan.curve = makeCurve(DEFAULT_CURVE);
        fan.selected = null;
        fan.resetting = false;
        afterChange();
      });
      const no = el("button", "fan-demo-confirm-no", "Cancel");
      no.type = "button";
      no.addEventListener("click", () => { fan.resetting = false; afterChange(); });
      const buttons = el("div", "fan-demo-confirm-buttons");
      buttons.append(no, yes);
      confirm.append(buttons);
      side.append(confirm);
      root._confirm = confirm;
    }

    const rows = new Map();
    function syncList() {
      if (!listEl) return;
      const list = fan.curve;
      for (const [id, row] of rows) {
        if (!list.some((p) => p.id === id)) {
          row.li.remove();
          rows.delete(id);
        }
      }
      list.forEach((point, index) => {
        let row = rows.get(point.id);
        if (!row) {
          const li = el("li", "fan-demo-point");
          const badge = el("button", "fan-demo-point-index");
          badge.type = "button";
          badge.addEventListener("click", () => {
            fan.selected = point.id;
            afterChange();
            handles.get(point.id)?.handle.focus({ preventScroll: true });
          });
          const makeInput = (label, commit) => {
            const input = el("input", "fan-demo-point-input");
            input.type = "text";
            input.inputMode = "numeric";
            input.setAttribute("aria-label", label);
            const done = () => { commit(input); afterChange(); };
            input.addEventListener("blur", done);
            input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
            return input;
          };
          const tempInput = makeInput("Temperature, degrees Celsius", (input) => {
            const value = parseFloat(input.value);
            if (Number.isFinite(value)) point.temp = Math.round(clamp(value, TEMP_MIN, TEMP_MAX));
            sorted();
          });
          const speedInput = makeInput("Fan speed, percent", (input) => {
            const value = parseInt(input.value, 10);
            if (Number.isFinite(value)) point.speed = clamp(value, 0, 100) / 100;
          });
          const remove = el("button", "fan-demo-plain fan-demo-point-remove");
          remove.type = "button";
          remove.setAttribute("aria-label", "Remove point");
          remove.append(icon("minus"));
          remove.addEventListener("click", () => removePoint(point.id));
          li.append(badge, tempInput, el("span", "fan-demo-point-unit", "°C"), speedInput, el("span", "fan-demo-point-unit", "%"), remove);
          row = { li, badge, tempInput, speedInput, remove };
          rows.set(point.id, row);
        }
        listEl.appendChild(row.li); // keeps the rows in temperature order
        row.li.classList.toggle("is-selected", fan.selected === point.id);
        row.badge.textContent = index + 1;
        row.badge.setAttribute("aria-label", `Select curve point ${index + 1}`);
        if (document.activeElement !== row.tempInput) row.tempInput.value = Math.round(point.temp);
        if (document.activeElement !== row.speedInput) row.speedInput.value = Math.round(point.speed * 100);
        row.remove.disabled = list.length <= MIN_POINTS;
      });
      if (root._confirm) root._confirm.hidden = !fan.resetting;
    }

    return {
      root,
      update() {
        const list = points();
        const coords = list.map((p) => (Array.isArray(p) ? [xOf(p[0]), yOf(p[1])] : [xOf(p.temp), yOf(p.speed)]));
        line.setAttribute("d", "M" + coords.map((c) => `${c[0].toFixed(1)} ${c[1].toFixed(1)}`).join("L"));
        area.setAttribute("d", `M${coords[0][0].toFixed(1)} ${yOf(0)}L${coords.map((c) => `${c[0].toFixed(1)} ${c[1].toFixed(1)}`).join("L")}L${coords[coords.length - 1][0].toFixed(1)} ${yOf(0)}Z`);
        const hottest = Math.max(state.temp, state.gpu);
        const speedNow = speedOn(list, hottest);
        marker.setAttribute("x1", xOf(hottest));
        marker.setAttribute("x2", xOf(hottest));
        dot.setAttribute("cx", xOf(hottest));
        dot.setAttribute("cy", yOf(speedNow));
        if (!readOnly) {
          syncHandles();
          for (const point of list) {
            const parts = handles.get(point.id);
            if (!parts) continue;
            parts.handle.setAttribute("transform", `translate(${xOf(point.temp).toFixed(1)} ${yOf(point.speed).toFixed(1)})`);
            parts.handle.classList.toggle("is-selected", fan.selected === point.id);
            const words = `${Math.round(point.temp)}°C · ${Math.round(point.speed * 100)}%`;
            parts.handle.setAttribute("aria-valuenow", Math.round(point.speed * 100));
            parts.handle.setAttribute("aria-valuetext", words);
            parts.handle.setAttribute("aria-label", `Curve point ${list.indexOf(point) + 1}`);
            parts.tip.textContent = words;
          }
          syncList();
        }
      },
    };
  }

  // ---------- Fan cards ----------
  const progressBar = () => {
    const track = el("div", "fan-demo-progress");
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-label", "Fan speed in the demo");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    const fill = el("span", "fan-demo-progress-fill");
    track.append(fill);
    return { track, fill };
  };

  const setProgress = (bar, share) => {
    bar.fill.style.transform = `scaleX(${clamp(share, 0, 1).toFixed(3)})`;
    bar.track.setAttribute("aria-valuenow", Math.round(share * 100));
  };

  function buildAutomationPanel(names, unitFans) {
    const app = lockedApp();
    const panel = el("div", "fan-demo-fan-card fan-demo-automation");
    const head = el("div", "fan-demo-automation-head");
    const appIcon = el("img", "fan-demo-automation-icon");
    appIcon.src = app.icon;
    appIcon.alt = "";
    appIcon.width = 28;
    appIcon.height = 28;
    const who = el("div", "fan-demo-automation-who");
    who.append(el("strong", "", app.label), el("span", "", `is setting ${names.toLowerCase()}`));
    const rpm = el("span", "fan-demo-automation-rpm");
    head.append(appIcon, who, rpm);
    panel.append(head);

    if (app.fixed === undefined) {
      panel.append(el("div", "fan-demo-setting", "Curve"));
      const editor = buildEditor(unitFans[0], app.curve);
      editor.root.classList.add("is-read-only");
      panel.append(editor.root);
      views.push(editor.update);
    } else {
      panel.append(el("div", "fan-demo-setting", `Manual: ${Math.round(app.fixed * 100)}%`));
      const bar = progressBar();
      bar.track.classList.add("is-neutral");
      setProgress(bar, app.fixed);
      panel.append(bar.track);
    }

    const foot = el("div", "fan-demo-automation-foot");
    foot.append(el("span", "", "Set by this automation, so it cannot be changed here."));
    const link = el("a", "fan-demo-link-text", "App Automations");
    link.href = "#tour";
    link.addEventListener("click", () => document.querySelector('.tour-tab[data-tour="automations"]')?.click());
    foot.append(link);
    panel.append(foot);

    views.push(() => {
      const average = unitFans.reduce((sum, fan) => sum + fan.speed, 0) / unitFans.length;
      rpm.textContent = `${formatRpm(rpmOf(average))} RPM`;
    });
    return panel;
  }

  function buildFanCard(name, unitFans) {
    const lead = unitFans[0];
    const panel = el("div", "fan-demo-fan-card");
    const head = el("div", "fan-demo-fan-head");
    const rpm = el("span", "fan-demo-fan-rpm");
    head.append(el("strong", "", name), rpm);
    panel.append(head);

    const controls = el("div", "fan-demo-controls");
    panel.append(controls);

    const blocked = state.blast || state.autoBlast;
    const picker = el("div", "fan-demo-modes");
    picker.setAttribute("role", "group");
    picker.setAttribute("aria-label", `${name} mode picker`);
    picker.title = state.blast
      ? "Blast is engaged and controls every fan directly. Disable Blast to change mode."
      : state.autoBlast
        ? "The Auto-Blast safety net has taken over. It rejects every other command until temperatures come down."
        : "Auto keeps the system in control; Manual lets you set a fixed speed";
    for (const [mode, label] of [["auto", "Auto"], ["manual", "Manual"], ["sensor", "Sensor"]]) {
      const button = el("button", "fan-demo-mode", label);
      button.type = "button";
      button.dataset.mode = mode;
      button.disabled = blocked;
      const on = lead.mode === mode;
      button.classList.toggle("active", on);
      button.setAttribute("aria-pressed", String(on));
      button.addEventListener("click", () => {
        for (const fan of unitFans) {
          // Back to the speed you last chose for Manual; only if there is none yet, the speed
          // the fan is running at right now.
          if (mode === "manual" && fan.manual === null) fan.manual = fan.speed;
          fan.mode = mode;
        }
        rebuild();
        reveal(state.linked ? 0 : lead.id);
      });
      picker.append(button);
    }
    controls.append(picker);

    const middle = el("div", "fan-demo-slider-slot");
    controls.append(middle);
    let slider = null;
    let sliderText = null;
    if (lead.mode === "manual") {
      slider = el("input", "fan-demo-slider");
      slider.type = "range";
      slider.min = 0;
      slider.max = 100;
      slider.step = 1;
      slider.disabled = blocked;
      slider.setAttribute("aria-label", `${name} manual speed`);
      slider.value = Math.round((lead.manual ?? lead.speed) * 100);
      slider.addEventListener("input", () => {
        const share = Number(slider.value) / 100;
        for (const fan of unitFans) fan.manual = share;
        afterChange();
      });
      sliderText = el("span", "fan-demo-slider-value");
      middle.append(slider, sliderText);
    }

    const bar = progressBar();
    controls.append(bar.track);

    if (lead.mode === "sensor") {
      const toggle = el("button", "fan-demo-plain fan-demo-disclosure");
      toggle.type = "button";
      toggle.append(icon(lead.expanded ? "chevronDown" : "chevronRight"), el("span", "", lead.expanded ? "Hide Curve" : "Edit Curve"));
      toggle.setAttribute("aria-expanded", String(lead.expanded));
      toggle.addEventListener("click", () => {
        lead.expanded = !lead.expanded;
        rebuild();
        reveal(state.linked ? 0 : lead.id);
      });
      panel.append(toggle);
      if (lead.expanded) {
        const editor = buildEditor(lead, null);
        panel.append(editor.root);
        views.push(editor.update);
      }
    }

    views.push(() => {
      // While you set Manual the readout is your target; during Blast it is the real, climbing speed.
      const manualShare = lead.mode === "manual" && !state.blast && !state.autoBlast ? lead.manual : null;
      const shown = manualShare ?? unitFans.reduce((sum, fan) => sum + fan.speed, 0) / unitFans.length;
      rpm.textContent = `${formatRpm(rpmOf(shown))} RPM`;
      setProgress(bar, shown);
      bar.track.classList.toggle("is-red", (state.blast || state.autoBlast) && shown >= 0.95);
      if (slider) {
        if (document.activeElement !== slider) slider.value = Math.round((lead.manual ?? 0) * 100);
        slider.style.setProperty("--value", `${slider.value}%`);
        sliderText.textContent = `${slider.value}%`;
        slider.setAttribute("aria-valuetext", `${slider.value} percent, ${rpmOf(Number(slider.value) / 100)} RPM`);
      }
    });
    return panel;
  }

  function buildPerFanBoxes() {
    const row = el("div", "fan-demo-per-fan");
    for (const fan of state.fans) {
      const box = el("div", "fan-demo-per-fan-box");
      const value = el("strong", "");
      box.append(el("span", "", fan.side), value);
      row.append(box);
      views.push(() => {
        // Real hardware never quite agrees: the right fan sits a few RPM off the left.
        value.textContent = `${formatRpm(rpmOf(fan.speed) + (fan.id ? 6 : 0))} RPM`;
      });
    }
    return row;
  }

  // The window never changes size, so what doesn't fit scrolls inside it, as in the app. After a
  // change that adds something, the page moves just far enough to show it, or it would look as if
  // nothing had happened. Only the window's own page moves, never the website around it.
  function reveal(index = 0) {
    const panel = fansEl.children[index];
    if (!panel) return;
    const view = pageEl.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const below = box.bottom + 16 - view.bottom;
    if (below <= 0) return;
    const shift = Math.min(below, box.top - view.top - 16);
    if (shift > 0) pageEl.scrollBy({ top: shift, behavior: reducedMotion ? "auto" : "smooth" });
  }

  function markMore() {
    pageEl.classList.toggle("has-more", pageEl.scrollHeight - pageEl.clientHeight - pageEl.scrollTop > 2);
  }

  function rebuild() {
    views = [renderReadings];
    fansEl.replaceChildren();
    const app = lockedApp();
    if (state.linked) {
      fansEl.append(app ? buildAutomationPanel("Fans", state.fans) : buildFanCard("Both Fans", state.fans));
      fansEl.append(buildPerFanBoxes());
    } else {
      for (const fan of state.fans) {
        const name = `${fan.side} Fan`;
        fansEl.append(app ? buildAutomationPanel(name, [fan]) : buildFanCard(name, [fan]));
      }
    }

    // Link Fans and Blast, drawn as in the app.
    linkEl.classList.toggle("is-on", state.linked);
    linkEl.querySelector(".fan-demo-action-text").textContent = state.linked ? "Linked Fans" : "Link Fans";
    linkEl.setAttribute("aria-pressed", String(state.linked));
    linkEl.disabled = Boolean(app);
    linkEl.title = state.linked ? "Fans are linked. Unlink to control them independently." : "Link both fans so they always match speed";
    blastEl.classList.toggle("is-on", state.blast);
    blastEl.querySelector(".fan-demo-action-text").textContent = state.blast ? "Blast Engaged" : "Blast";
    blastEl.setAttribute("aria-pressed", String(state.blast));

    bannerEl.hidden = !state.autoBlast;

    appsEl.querySelectorAll(".fan-demo-app").forEach((button) => {
      const on = button.dataset.app === state.app;
      button.classList.toggle("active", on);
      button.setAttribute("aria-pressed", String(on));
    });

    setCaption();
    render();
    markMore();
  }

  let lastCaption = "";
  function setCaption() {
    const app = lockedApp();
    const mode = state.fans[0].mode;
    let text;
    if (state.autoBlast) text = "The Auto-Blast safety net took over: every fan is at full speed until it cools down. It runs on the free version too and can’t be switched off.";
    else if (state.blast) text = "Blast: full-speed override, on top of any mode. Cools things right down. Click Blast Engaged to release it.";
    else if (app) text = `${app.label} is running, so its automation sets the fans. Pick None to try modes again.`;
    else if (mode === "manual") text = "Manual: drag the slider to set a fixed speed. Set it low and let the load climb to see Auto-Blast step in.";
    else if (mode === "sensor") text = "Sensor: the fans follow your curve. Drag a point or type exact values. Visual curves are part of Pro.";
    else text = "Auto: macOS drives the fans on its own.";
    if (text !== lastCaption) {
      captionEl.textContent = text;
      lastCaption = text;
    }
  }

  // ---------- Temperatures ----------
  const HISTORY = 90;
  const histories = {
    cpu: Array.from({ length: HISTORY }, (_, i) => 50 + 14 * Math.sin(i / 11) + 6 * Math.sin(i / 3.7)),
    gpu: Array.from({ length: HISTORY }, (_, i) => 46 + 12 * Math.sin(i / 11 - 0.4) + 5 * Math.sin(i / 4.3)),
  };
  // The made-up past leads smoothly into the first live reading, with no step at the join.
  for (const [series, start] of [[histories.cpu, state.temp], [histories.gpu, state.gpu]]) {
    for (let i = 0; i < 14; i++) {
      const at = HISTORY - 14 + i;
      series[at] += (start - series[at]) * ((i + 1) / 14);
    }
  }
  const trendPath = (values, closed) => {
    const points = values.map((value, i) => `${((i / (HISTORY - 1)) * 200).toFixed(1)} ${(44 - ((clamp(value, TEMP_MIN, TEMP_MAX) - TEMP_MIN) / (TEMP_MAX - TEMP_MIN)) * 44).toFixed(1)}`);
    return `M${points.join("L")}${closed ? "L200 44L0 44Z" : ""}`;
  };
  const tempCards = [
    { key: "cpu", value: byId("fan-demo-cpu"), level: byId("fan-demo-cpu-level"), stats: byId("fan-demo-cpu-stats"), line: byId("fan-demo-cpu-line"), wash: byId("fan-demo-cpu-wash"), avg: byId("fan-demo-cpu-avg") },
    { key: "gpu", value: byId("fan-demo-gpu"), level: byId("fan-demo-gpu-level"), stats: byId("fan-demo-gpu-stats"), line: byId("fan-demo-gpu-line"), wash: byId("fan-demo-gpu-wash"), avg: byId("fan-demo-gpu-avg") },
  ];
  const batteryEl = byId("fan-demo-battery");
  const wifiEl = byId("fan-demo-wifi");
  const powerEl = byId("fan-demo-power");

  function renderReadings() {
    const now = { cpu: state.temp, gpu: state.gpu };
    for (const t of tempCards) {
      const celsius = Math.round(now[t.key]);
      const word = levelOf(celsius);
      t.value.textContent = `${celsius}°C`;
      t.value.dataset.level = word;
      t.level.textContent = word;
      t.level.dataset.level = word;
    }
    batteryEl.textContent = `${Math.round(31 + 3 * state.breathe)}°C`;
    wifiEl.textContent = `${Math.round(38 + 4 * state.breathe)}°C`;
    powerEl.textContent = `${(5 + Math.max(0, state.temp - 40) * 0.85).toFixed(1)} W`;
  }

  function renderTrends() {
    for (const t of tempCards) {
      const values = histories[t.key];
      const max = Math.max(...values);
      const average = values.reduce((sum, value) => sum + value, 0) / values.length;
      t.line.setAttribute("d", trendPath(values, false));
      t.wash.setAttribute("d", trendPath(values, true));
      const y = (44 - ((clamp(average, TEMP_MIN, TEMP_MAX) - TEMP_MIN) / (TEMP_MAX - TEMP_MIN)) * 44).toFixed(1);
      t.avg.setAttribute("y1", y);
      t.avg.setAttribute("y2", y);
      t.stats.textContent = `Max ${Math.round(max)}°C · Avg ${Math.round(average)}°C`;
    }
  }

  function render() {
    for (const draw of views) draw();
  }

  function afterChange() {
    if (reducedMotion) settleNow();
    setCaption();
    render();
  }

  // ---------- Controls in the window and under it ----------
  linkEl.addEventListener("click", () => {
    state.linked = !state.linked;
    if (state.linked) {
      const [left, right] = state.fans;
      right.mode = left.mode;
      right.manual = left.manual;
    }
    rebuild();
  });
  blastEl.addEventListener("click", () => {
    state.blast = !state.blast;
    rebuild();
    if (reducedMotion) afterChange();
  });
  appsEl.querySelectorAll(".fan-demo-app").forEach((button) => {
    button.addEventListener("click", () => {
      state.app = button.dataset.app;
      rebuild();
      reveal();
      if (reducedMotion) afterChange();
    });
  });
  // The sidebar's other pages are shown in the screenshots further down.
  card.querySelectorAll(".fan-demo-nav[data-tour]").forEach((link) => {
    link.addEventListener("click", () => document.querySelector(`.tour-tab[data-tour="${link.dataset.tour}"]`)?.click());
  });

  pageEl.addEventListener("scroll", markMore, { passive: true });
  new ResizeObserver(markMore).observe(pageEl);
  renderTrends();
  rebuild();

  if (reducedMotion) {
    settleNow();
    renderTrends();
    render();
    return;
  }

  // ---------- Loop: only while the window is on screen ----------
  let running = false;
  let last = 0;
  let lastHistory = 0;
  const started = performance.now();
  function tick(now) {
    if (!running) return;
    requestAnimationFrame(tick);
    const elapsed = now - last;
    if (elapsed < 33) return;
    last = now;
    state.breathe = (Math.sin((now - started) / 6400 - 1.2) + 1) / 2;
    simulate(Math.min(elapsed, 100) / 1000);
    if (now - lastHistory > 700) {
      lastHistory = now;
      histories.cpu.push(state.temp);
      histories.cpu.shift();
      histories.gpu.push(state.gpu);
      histories.gpu.shift();
      renderTrends();
    }
    render();
  }
  new IntersectionObserver((entries) => {
    const visible = entries[entries.length - 1].isIntersecting;
    if (visible && !running) {
      running = true;
      last = performance.now();
      requestAnimationFrame(tick);
    } else if (!visible) {
      running = false;
    }
  }).observe(card);
})();
