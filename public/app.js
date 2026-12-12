import { buildCourse, calculate, DEFAULT_SCALE, key, letter, matchGroup, needed } from "./calc.js";

const $ = (id) => document.getElementById(id);
const state = { grades: null, settings: { courses: {} }, selected: null, whatIf: {}, suggestions: {} };
const fmt = (n) => (n === null ? "–" : `${n.toFixed(2)}%`);
const scale = () => state.settings.scale ?? DEFAULT_SCALE;

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.includes("-")) n.setAttribute(k, v);
    else n[k] = v;
  }
  n.append(...kids.filter((k) => k !== null && k !== undefined));
  return n;
}

async function api(path, options) {
  const res = await fetch(path, options);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

function message(text) {
  $("message").textContent = text ?? "";
  $("message").hidden = !text;
}

async function sync() {
  $("sync").disabled = true;
  $("sync").classList.add("busy");
  $("status").textContent = "Syncing. Approve the sign-in on your phone if asked.";
  try {
    state.grades = await api("/api/sync", { method: "POST" });
    message(state.grades.failed.length ? `Could not read: ${state.grades.failed.join(", ")}. Any grades shown for these are from an earlier sync.` : "");
  } catch (e) {
    message(`Sync failed: ${e.message}\nIf you have not signed in yet, run "npm run login" in the grade-calculator folder, then sync again.`);
  }
  $("sync").disabled = false;
  $("sync").classList.remove("busy");
  render();
}

// ---- Saved settings ----
const saved = (id) => (state.settings.courses[id] ??= {});
function change(id, edit) {
  edit(saved(id));
  render();
  api("/api/settings", { method: "PUT", body: JSON.stringify(state.settings) })
    .catch((e) => message(`Settings were not saved: ${e.message}`));
}
/** The saved entry for a group, whichever spelling it was saved under. */
function group(s, name) {
  s.groups ??= {};
  const existing = Object.keys(s.groups).find((n) => key(n) === key(name));
  return (s.groups[existing ?? name] ??= {});
}

// ---- Rendering ----
let shown = {}; // the course and grade last on screen, to animate only real changes

function sprout(pct) {
  const mood = pct === null ? "good" : pct >= 90 ? "great" : pct >= 80 ? "good" : pct >= 70 ? "okay" : "rough";
  const face = el("button", { className: `sprout ${mood}`, "aria-hidden": "true", tabIndex: -1, onclick: () => {
    face.classList.remove("hop");
    void face.offsetWidth; // restart the animation
    face.classList.add("hop");
  } }, ...["leaf l", "leaf r", "eye l", "eye r", "mouth"].map((c) => el("i", { className: c })));
  return face;
}

function scoreBar(pct) {
  const fill = el("div");
  fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  return el("div", { className: "bar", "aria-hidden": "true" }, fill);
}

function render() {
  // Rebuilding the page would lose the field being tabbed to, so put focus back.
  const focus = document.activeElement?.getAttribute("data-key");
  const list = (state.grades?.courses ?? []).map((raw) => ({ ...buildCourse(raw, state.settings.courses[raw.courseId]), stale: raw.stale }));
  if (!$("sync").disabled) {
    $("status").textContent = state.grades
      ? `Synced ${new Date(state.grades.fetchedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`
      : "Not synced yet";
  }
  if (!list.some((c) => c.id === state.selected)) state.selected = list[0]?.id ?? null;
  $("courses").replaceChildren(
    ...list.map((c) => el("button", { "data-key": `nav:${c.id}`, "aria-current": c.id === state.selected, onclick: () => { state.selected = c.id; render(); } },
      el("span", {}, c.name), el("b", {}, letter(calculate(c).current, scale())))),
    ...(state.grades?.restricted ?? []).map((c) => el("p", { className: "soft" },
      `${c.courseName}: grade access is blocked. `, el("a", { href: c.gradeUrl, target: "_blank", rel: "noopener" }, "Open in Brightspace"))),
  );
  const c = list.find((x) => x.id === state.selected);
  $("course").replaceChildren(...(c ? courseView(c)
    : [el("p", {}, state.grades ? "Brightspace returned no courses with grades." : "Your courses will appear here after the first sync.")]));
  const grade = c ? calculate(c, state.whatIf[c.id]).current : null;
  const opened = shown.id !== c?.id;
  for (const n of ["courses", "course"]) $(n).classList.toggle("enter", opened);
  $("course").classList.toggle("changed", !opened && shown.grade !== grade);
  shown = { id: c?.id, grade };
  if (focus) document.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
}

function table(heads, rows) {
  return el("div", { className: "scroll" }, el("table", {},
    el("thead", {}, el("tr", {}, ...heads.map((h) => el("th", {}, h)))), el("tbody", {}, ...rows)));
}

function needText(result, target) {
  if (!result.weighted) return "Set weights below to see what you need.";
  const need = needed(result, target);
  if (!need) return "Every weighted group already has grades. Try what-if scores below.";
  if (need.pct <= 0) return "Already secured, as long as your graded groups hold.";
  return `${need.pct.toFixed(1)}% average on ungraded groups (${+need.weightLeft.toFixed(2)}% of the grade)`
    + (need.pct > 100 ? ". Not reachable without extra credit." : "");
}

function courseView(c) {
  const guesses = (state.whatIf[c.id] ??= {});
  const r = calculate(c, guesses);
  const real = calculate(c);
  const target = state.settings.courses[c.id]?.target ?? 90;
  const exploring = Object.keys(guesses).length > 0;
  const guess = (k, v) => { if (v === "") delete guesses[k]; else guesses[k] = Number(v); render(); };
  const id = (k) => `${c.id}:${k}`;
  const numberInput = (k, label, value, onValue, extra = {}) => el("input", {
    type: "number", step: "any", value: value ?? "", "aria-label": label, "data-key": id(k), onchange: (e) => onValue(e.target.value), ...extra,
  });
  const select = (k, label, options, value, onValue) => {
    const s = el("select", { "aria-label": label, "data-key": id(k), onchange: (e) => onValue(e.target.value) },
      ...options.map(([v, text]) => el("option", { value: v }, text)));
    s.value = value;
    return s;
  };

  const groupRows = r.groups.map((g) => {
    const edit = (f) => change(c.id, (x) => f(group(x, g.name)));
    return el("tr", {},
      el("td", {}, g.name),
      el("td", {}, numberInput(`w:${g.name}`, `${g.name} weight`, g.weight, (v) => edit((x) => { x.weight = v === "" ? null : Number(v); }), { min: 0 })),
      el("td", {}, numberInput(`d:${g.name}`, `${g.name}: number of lowest scores dropped`, g.drop, (v) => edit((x) => { x.drop = Number(v); }), { min: 0, step: 1 })),
      el("td", {}, select(`m:${g.name}`, `${g.name}: how items are weighted`, [["points", "By points"], ["equal", "Equally"]], g.mode, (v) => edit((x) => { x.mode = v; }))),
      el("td", {}, ...(g.pct !== null && !g.assumed ? [fmt(g.pct), scoreBar(g.pct)]
        : [numberInput(`gw:${g.name}`, `${g.name} what-if percent`, guesses[`group:${g.name}`], (v) => guess(`group:${g.name}`, v), { placeholder: "what if" })])),
      el("td", {}, el("button", {
        className: "quiet", "aria-label": `Remove ${g.name}`,
        onclick: () => {
          delete guesses[`group:${g.name}`];
          if (c.items.some((i) => i.group === g.name)) edit((x) => { x.hidden = true; });
          else change(c.id, (x) => { for (const n of Object.keys(x.groups ?? {})) if (key(n) === key(g.name)) delete x.groups[n]; });
        },
      }, "Remove")));
  });

  const dropped = new Set(r.groups.flatMap((g) => g.droppedIds));
  const itemRows = c.items.map((i) => {
    const groups = [...new Set([...c.groups.map((g) => g.name), i.group])].map((n) => [n, n]);
    return el("tr", { className: i.excluded || dropped.has(i.id) ? "off" : "" },
      el("td", {}, i.name),
      el("td", {}, i.earned === null ? (i.display || "Not graded") : `${+i.earned.toFixed(2)} / ${+i.possible.toFixed(2)}`),
      el("td", {}, i.possible === null || i.removed ? "" : numberInput(`i:${i.id}`, `${i.name} what-if points`, guesses[i.id], (v) => guess(i.id, v), { placeholder: "points" })),
      el("td", {}, select(`g:${i.id}`, `${i.name} group`, groups, i.group, (v) => change(c.id, (x) => { (x.itemGroup ??= {})[i.id] = v; }))),
      el("td", {}, el("input", {
        type: "checkbox", checked: !i.excluded, disabled: i.removed, "aria-label": `Count ${i.name}`, "data-key": id(`x:${i.id}`),
        onchange: (e) => change(c.id, (x) => { (x.excluded ??= {})[i.id] = !e.target.checked; }),
      }), i.removed ? " group removed" : dropped.has(i.id) ? " dropped" : i.summary && i.excluded ? " category total" : ""));
  });

  const newGroup = el("input", { placeholder: "e.g. Final exam", "aria-label": "New group name", "data-key": id("new") });
  const addGroup = () => {
    const n = newGroup.value.trim();
    if (n && !c.groups.some((g) => key(g.name) === key(n))) change(c.id, (x) => { const g = group(x, n); g.custom = true; delete g.hidden; });
  };
  newGroup.onkeydown = (e) => { if (e.key === "Enter") addGroup(); };

  return [
    el("h2", {}, c.name),
    c.stale && el("p", { className: "warn" }, "The last sync could not read this course. These are older grades."),
    el("div", { className: "top" },
      el("div", { className: "score" }, sprout(r.current), el("div", {},
        el("div", { className: "soft" }, exploring ? `With what-if scores (actual: ${fmt(real.current)})` : "Current grade"),
        el("div", { className: "big" }, fmt(r.current), el("small", {}, letter(r.current, scale()))))),
      el("div", { className: "goal" },
        el("label", { className: "soft" }, "To finish with ",
          numberInput("target", "Target percent", target, (v) => change(c.id, (x) => { x.target = v === "" ? 90 : Number(v); })), " % you need"),
        el("div", {}, needText(real, target))),
      exploring ? el("button", { onclick: () => { state.whatIf[c.id] = {}; render(); } }, "Clear what-if scores") : null),
    ...r.warnings.map((w) => el("p", { className: "warn" }, w)),
    c.groups.some((g) => g.fromBrightspace) && el("p", { className: "soft" }, "Weights came from Brightspace. Check them against your syllabus."),
    el("h3", {}, "Weights"),
    table(["Group", "Weight %", "Drop lowest", "Items weighted", "Score", ""], groupRows),
    el("div", { className: "actions" }, newGroup, el("button", { onclick: addGroup }, "Add group"),
      el("button", { onclick: (e) => findWeights(c, e.target) }, "Find weights in syllabus")),
    c.removedGroups.length ? el("div", { className: "actions" }, el("span", { className: "soft" }, "Removed (not counted):"),
      ...c.removedGroups.map((n) => el("button", { className: "quiet", onclick: () => change(c.id, (x) => { delete group(x, n).hidden; }) }, `Restore ${n}`))) : null,
    suggestionView(c),
    el("h3", {}, "Items"),
    c.items.length ? table(["Item", "Score", "What if", "Group", "Count"], itemRows) : el("p", { className: "soft" }, "No grades have been released yet."),
  ].filter(Boolean);
}

async function findWeights(c, button) {
  button.disabled = true;
  button.textContent = "Reading syllabus…";
  try {
    state.suggestions[c.id] = (await api(`/api/weights/${c.id}`)).suggestions;
    message("");
  } catch (e) { message(`Could not read the syllabus: ${e.message}`); }
  render();
}

function suggestionView(c) {
  const list = state.suggestions[c.id];
  if (!list) return null;
  if (!list.length) return el("p", { className: "soft" }, "No weights found in the Brightspace syllabus. Enter them above.");
  const names = c.groups.map((g) => g.name);
  const apply = () => {
    delete state.suggestions[c.id];
    change(c.id, (x) => {
      for (const { name, weight } of list) {
        const hit = matchGroup(name, names);
        const g = group(x, hit ?? name);
        if (!hit) g.custom = true;
        g.weight = weight;
        delete g.hidden;
      }
    });
  };
  const total = +list.reduce((a, b) => a + b.weight, 0).toFixed(2);
  return el("div", {},
    el("p", {}, `Found in the syllabus (total ${total}%). Check these before applying:`),
    el("ul", {}, ...list.map((s) => el("li", {}, `${s.name}: ${s.weight}% → ${matchGroup(s.name, names) ?? "new group"}`))),
    el("div", { className: "actions" }, el("button", { onclick: apply }, "Apply weights"),
      el("button", { onclick: () => { delete state.suggestions[c.id]; render(); } }, "Dismiss")));
}

// ---- Start ----
const isOld = () => !state.grades || Date.now() - new Date(state.grades.fetchedAt) > 30 * 60_000;
$("sync").onclick = sync;
try {
  Object.assign(state, await api("/api/state"));
  render();
  if (isOld()) sync();
  setInterval(() => { if (isOld() && !$("sync").disabled && !document.hidden) sync(); }, 5 * 60_000);
} catch (e) {
  // Do not continue with blank settings: the next edit would overwrite the saved ones.
  $("sync").disabled = true;
  message(`Could not load saved data: ${e.message}`);
}
