import { bestLetter, buildCourse, calculate, GRADE_POINTS, predictGpa, combinedName, curvesFor, DEFAULT_SCALE, key, letter, matchGroup, needed } from "./calc.js";

const $ = (id) => document.getElementById(id);
const state = { grades: null, added: [], transcript: null, settings: { courses: {} }, selected: null, whatIf: {}, suggestions: {}, picked: {}, showHidden: false };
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
  saveAndRender();
}
function setHidden(id, hide) {
  const hidden = new Set(state.settings.hidden ?? []);
  if (hide) hidden.add(id); else hidden.delete(id);
  state.settings.hidden = [...hidden];
  if (!hide) state.selected = id;
  saveAndRender();
}
function saveAndRender() {
  render();
  api("/api/settings", { method: "PUT", body: JSON.stringify(state.settings) })
    .catch((e) => message(`Settings were not saved: ${e.message}`));
}
/** The saved entry for a group, whichever spelling it was saved under. */
function group(s, name) {
  const combined = Object.keys(s.combined ?? {}).find((n) => key(n) === key(name));
  if (combined) return s.combined[combined];
  s.groups ??= {};
  const existing = Object.keys(s.groups).find((n) => key(n) === key(name));
  return (s.groups[existing ?? name] ??= {});
}

function combine(c, names, label) {
  const taken = [...c.groups.map((g) => g.name).filter((n) => !names.includes(n)), ...c.removedGroups];
  if (taken.some((n) => key(n) === key(label))) return message(`There is already a group called "${label}". Pick another name.`);
  const parts = c.groups.filter((g) => names.includes(g.name));
  const allExtra = parts.every((g) => g.extra);
  const weights = parts.filter((g) => allExtra || !g.extra).map((g) => g.weight).filter((w) => w !== null);
  message("");
  state.picked[c.id] = new Set();
  for (const n of names) delete state.whatIf[c.id]?.[`group:${n}`];
  change(c.id, (x) => {
    x.combined ??= {};
    for (const g of parts) if (g.members) ungroupIn(x, g.name, label);
    x.combined[label] = {
      members: parts.flatMap((g) => g.members ?? [g.name]),
      weight: weights.length ? +weights.reduce((a, b) => a + b, 0).toFixed(4) : null,
      extra: allExtra,
    };
  });
}

/** Undo a combined group. Items placed in it by hand go to `moveTo`, or back to their own group. */
function ungroupIn(x, name, moveTo) {
  const combined = Object.keys(x.combined).find((n) => key(n) === key(name));
  const { members } = x.combined[combined];
  delete x.combined[combined];
  if (members.some((m) => key(m) === key(name))) return;
  for (const [item, g] of Object.entries(x.itemGroup ?? {})) {
    if (key(g) !== key(name)) continue;
    if (moveTo) x.itemGroup[item] = moveTo;
    else delete x.itemGroup[item];
  }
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
  const all = [...(state.grades?.courses ?? []), ...state.added].map((raw) => ({ ...buildCourse(raw, state.settings.courses[raw.courseId]), stale: raw.stale, added: raw.added, reported: raw.reported }));
  const isHidden = (c) => (state.settings.hidden ?? []).includes(c.id);
  const list = all.filter((c) => !isHidden(c));
  const hidden = all.filter(isHidden);
  if (!$("sync").disabled) {
    $("status").textContent = state.grades
      ? `Synced ${new Date(state.grades.fetchedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`
      : "Not synced yet";
  }
  const gpa = state.transcript && gpaRows(all);
  if (!list.some((c) => c.id === state.selected) && !(gpa && state.selected === "gpa")) state.selected = list[0]?.id ?? null;
  $("courses").replaceChildren(
    ...(gpa ? [el("button", { "data-key": "nav:gpa", "aria-current": state.selected === "gpa", onclick: () => { state.selected = "gpa"; render(); } },
      el("span", {}, "Predicted GPA"), el("b", { className: "gpa" }, gpa.low.overall?.toFixed(2) ?? "–"))] : []),
    ...list.map((c) => el("button", { "data-key": `nav:${c.id}`, "aria-current": c.id === state.selected, onclick: () => { state.selected = c.id; render(); } },
      el("span", {}, c.name), el("b", {}, letter(calculate(c).current, scale())))),
    ...(state.grades?.restricted ?? []).map((c) => el("p", { className: "soft" },
      `${c.courseName}: grade access is blocked. `, el("a", { href: c.gradeUrl, target: "_blank", rel: "noopener" }, "Open in Brightspace"))),
    ...(hidden.length ? [
      el("button", { className: "quiet", "data-key": "hidden", "aria-expanded": state.showHidden, onclick: () => { state.showHidden = !state.showHidden; render(); } },
        `${state.showHidden ? "Close hidden classes" : "Hidden classes"} (${hidden.length})`),
      ...(state.showHidden ? hidden.map((c) => el("div", { className: "hidden-course" }, el("span", {}, c.name),
        el("button", { className: "quiet", "aria-label": `Show ${c.name}`, onclick: () => setHidden(c.id, false) }, "Show"))) : []),
    ] : []),
  );
  const c = list.find((x) => x.id === state.selected);
  const onGpa = gpa && state.selected === "gpa";
  $("course").replaceChildren(...(onGpa ? gpaView(gpa) : c ? courseView(c)
    : [el("p", {}, hidden.length ? "All your classes are hidden. Open Hidden classes to bring one back." : state.grades ? "Brightspace returned no courses with grades." : "Your courses will appear here after the first sync.")]));
  const grade = onGpa ? gpa.low.overall : c ? calculate(c, state.whatIf[c.id]).current : null;
  const opened = shown.id !== state.selected;
  for (const n of ["courses", "course"]) $(n).classList.toggle("enter", opened);
  $("course").classList.toggle("changed", !opened && shown.grade !== grade);
  shown = { id: state.selected, grade };
  if (focus) document.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
}

// ---- GPA ----
/** Each class this semester with its likely letter, plus the GPA with and without a curve. */
function gpaRows(all) {
  const picked = state.settings.gpa ?? {};
  const rows = state.transcript.current.map((t) => {
    const c = all.find((x) => x.id === t.courseId);
    const guesses = (c && state.whatIf[c.id]) ?? {};
    const pct = c ? calculate(c, guesses).current : null;
    let low = null, high = null;
    if (pct !== null) {
      const curves = curvesFor(c.name, state.settings.courses[c.id]);
      const own = curves.filter((v) => !v.source).map((v) => letter(pct, v.scale));
      const page = c.reported && pct >= c.reported.percent ? [c.reported.letter] : [];
      low = bestLetter([letter(pct, scale()), ...own, ...page]);
      high = bestLetter([low, ...curves.map((v) => letter(pct, v.scale))]);
    }
    const choice = picked[t.code];
    const old = state.transcript.past.filter((p) => p.code === t.code).at(-1);
    return { ...t, pct, low: choice ?? low, high: choice ?? high, choice, old, whatIf: Object.keys(guesses).length > 0 };
  });
  const run = (k) => predictGpa(state.transcript, Object.fromEntries(rows.map((r) => [r.code, r[k]])));
  return { rows, low: run("low"), high: run("high") };
}

function gpaView({ rows, low, high }) {
  const show = (n) => (n === null ? "–" : n.toFixed(2));
  const missing = rows.filter((r) => !r.low);
  const change = low.overall === null ? 0 : low.overall - low.before;
  const pick = (r, v) => {
    state.settings.gpa ??= {};
    if (v) state.settings.gpa[r.code] = v; else delete state.settings.gpa[r.code];
    saveAndRender();
  };
  return [
    el("h2", {}, "Predicted GPA"),
    el("div", { className: "top" },
      el("div", { className: "score" }, sprout(low.overall === null ? null : low.overall * 25), el("div", {},
        el("div", { className: "soft" }, "Overall after this semester"),
        el("div", { className: "big" }, show(low.overall)),
        high.overall !== low.overall ? el("div", { className: "curve" }, "With past curves: ", el("b", {}, show(high.overall))) : null)),
      el("div", { className: "goal" },
        el("div", {}, `Now: ${show(low.before)} (${change >= 0 ? "+" : "−"}${Math.abs(change).toFixed(2)})`),
        el("div", {}, `This semester: ${show(low.semester)}${high.semester !== low.semester ? `, or ${show(high.semester)} with curves` : ""}`))),
    missing.length ? el("p", { className: "warn" }, `Not counted yet: ${missing.map((r) => r.code).join(", ")}. Pick an expected grade below to include ${missing.length > 1 ? "them" : "it"}.`) : null,
    rows.some((r) => r.whatIf) ? el("p", { className: "soft" }, "Includes your what-if scores.") : null,
    el("h3", {}, "This semester"),
    table(["Class", "Credits", "Percent", "Likely grade", "With curve", "Use instead"], rows.map((r) => {
      const s = el("select", { "aria-label": `${r.code} expected grade`, "data-key": `gpa:${r.code}`, onchange: (e) => pick(r, e.target.value) },
        el("option", { value: "" }, "Automatic"), ...Object.keys(GRADE_POINTS).map((l) => el("option", { value: l }, l)));
      s.value = r.choice ?? "";
      return el("tr", {},
        el("td", {}, r.code, el("small", { className: "members" }, r.title),
          r.old ? el("small", { className: "members" }, `Retake: ${r.low ? "replaces" : "will replace"} your ${r.old.grade} from ${r.old.term}`) : null),
        el("td", {}, r.credits), el("td", {}, fmt(r.pct)), el("td", {}, r.low ?? "–"), el("td", {}, r.high ?? "–"), el("td", {}, s));
    })),
    el("p", { className: "soft" }, "Likely grades use your percentage so far, so work that isn't graded yet can still change them."),
  ].filter(Boolean);
}

function table(heads, rows) {
  return el("div", { className: "scroll" }, el("table", { className: { Group: "weights", "Lowest % for": "cutoffs" }[heads[0]] ?? "" },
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

  const picked = (state.picked[c.id] ??= new Set());
  for (const n of picked) if (!c.groups.some((g) => g.name === n)) picked.delete(n);
  const groupRows = r.groups.map((g) => {
    const edit = (f) => change(c.id, (x) => f(group(x, g.name)));
    return el("tr", { className: picked.has(g.name) ? "picked" : "" },
      el("td", {}, el("label", { className: "pick" }, el("input", {
        type: "checkbox", checked: picked.has(g.name), "aria-label": `Select ${g.name}`, "data-key": id(`p:${g.name}`),
        onchange: (e) => { if (e.target.checked) picked.add(g.name); else picked.delete(g.name); render(); },
      }), el("span", {}, g.name, g.members ? el("small", { className: "members" }, g.members.join(", ")) : null))),
      el("td", {}, numberInput(`w:${g.name}`, `${g.name} weight`, g.weight, (v) => edit((x) => { x.weight = v === "" ? null : Number(v); }), { min: 0, placeholder: g.extra ? "points" : "" })),
      el("td", {}, select(`t:${g.name}`, `${g.name}: how the group counts`, [["", "Regular"], ["1", "Extra credit"]], g.extra ? "1" : "", (v) => edit((x) => { x.extra = !!v; }))),
      el("td", {}, numberInput(`d:${g.name}`, `${g.name}: number of lowest scores dropped`, g.drop, (v) => edit((x) => { x.drop = Number(v); }), { min: 0, step: 1 })),
      el("td", {}, select(`m:${g.name}`, `${g.name}: how items are weighted`, [["points", "By points"], ["equal", "Equally"]], g.mode, (v) => edit((x) => { x.mode = v; }))),
      el("td", {}, g.extra ? el("div", { className: "added" }, `+${g.added.toFixed(2)}% to grade`) : null, ...(g.pct !== null && !g.assumed ? [fmt(g.pct), scoreBar(g.pct), g.multiplier === null ? null : el("label", { className: "soft" }, "includes × ",
          numberInput(`x:${g.name}`, `${g.name} multiplier`, g.multiplier, (v) => edit((x) => { x.multiplier = v === "" ? 1 : Number(v); }), { min: 0 }))]
        : [numberInput(`gw:${g.name}`, `${g.name} what-if percent`, guesses[`group:${g.name}`], (v) => guess(`group:${g.name}`, v), { placeholder: "what if" })])),
      el("td", {}, g.members ? el("button", {
        className: "quiet", "aria-label": `Ungroup ${g.name}`,
        onclick: () => { delete guesses[`group:${g.name}`]; change(c.id, (x) => ungroupIn(x, g.name)); },
      }, "Ungroup") : null, " ", el("button", {
        className: "quiet", "aria-label": `Remove ${g.name}`,
        onclick: () => {
          delete guesses[`group:${g.name}`];
          if (g.members || c.items.some((i) => i.group === g.name)) edit((x) => { x.hidden = true; });
          else change(c.id, (x) => { for (const n of Object.keys(x.groups ?? {})) if (key(n) === key(g.name)) delete x.groups[n]; });
        },
      }, "Remove")));
  });

  const dropped = new Set(r.groups.flatMap((g) => g.droppedIds));
  const itemRows = c.items.map((i) => {
    const groups = [...new Set([...c.groups.map((g) => g.name), i.group])].map((n) => [n, n]);
    return el("tr", { className: i.excluded || dropped.has(i.id) ? "off" : "" },
      el("td", {}, i.name, i.manual && !c.added ? el("small", { className: "members" }, "Added by you") : null),
      el("td", {}, ...(i.manual ? [numberInput(`s:${i.id}`, `${i.name} score`, i.earned, (v) => change(c.id, (x) => {
        x.manual.find((m) => m.id === i.id).earned = v === "" ? null : Number(v);
      })), ` / ${i.possible}`] : [i.earned === null ? (i.display || "Not graded") : `${+i.earned.toFixed(2)} / ${+i.possible.toFixed(2)}`])),
      el("td", {}, i.possible === null || i.removed ? "" : numberInput(`i:${i.id}`, `${i.name} what-if points`, guesses[i.id], (v) => guess(i.id, v), { placeholder: "points" })),
      el("td", {}, select(`g:${i.id}`, `${i.name} group`, groups, i.group, (v) => change(c.id, (x) => { (x.itemGroup ??= {})[i.id] = v; }))),
      el("td", {}, el("input", {
        type: "checkbox", checked: !i.excluded, disabled: i.removed, "aria-label": `Count ${i.name}`, "data-key": id(`x:${i.id}`),
        onchange: (e) => change(c.id, (x) => { (x.excluded ??= {})[i.id] = !e.target.checked; }),
      }), i.removed ? " group removed" : dropped.has(i.id) ? " dropped" : i.summary && i.excluded ? " category total" : "",
        i.manual ? el("button", {
          className: "quiet delete", "aria-label": `Delete ${i.name}`,
          onclick: () => {
            delete guesses[i.id];
            change(c.id, (x) => { x.manual = x.manual.filter((m) => m.id !== i.id); delete x.itemGroup?.[i.id]; delete x.excluded?.[i.id]; });
          },
        }, "Delete") : null));
  });

  const newGroup = el("input", { placeholder: "e.g. Final exam", "aria-label": "New group name", "data-key": id("new") });
  const addGroup = () => {
    const n = newGroup.value.trim();
    const inside = combinedName(state.settings.courses[c.id], n);
    if (n && inside) return message(`"${n}" is already part of "${inside}". Ungroup it first.`);
    if (n && !c.groups.some((g) => key(g.name) === key(n))) change(c.id, (x) => { const g = group(x, n); g.custom = true; delete g.hidden; });
  };
  newGroup.onkeydown = (e) => { if (e.key === "Enter") addGroup(); };

  // Adding a score that is not on Brightspace
  const field = (label, props) => el("input", { "aria-label": label, "data-key": id(`add:${label}`), ...props });
  const addName = field("Item name", { placeholder: "e.g. Midterm" });
  const addEarned = field("Points earned", { type: "number", step: "any", placeholder: "score" });
  const addPossible = field("Points possible", { type: "number", step: "any", min: 0, value: "100" });
  const waiting = r.groups.find((g) => !c.items.some((i) => i.group === g.name && i.earned !== null && !i.excluded));
  const addTo = select("add:group", "Group for the new item", [...c.groups.map((g) => [g.name, g.name]), ["", "New group from name"]], waiting?.name ?? "", () => {});
  const addItem = () => {
    const name = addName.value.trim() || addTo.value;
    if (!name) return message("Give the item a name.");
    if (addEarned.value === "" || addPossible.value === "" || Number(addPossible.value) < 0) return message("Enter the score and what it is out of.");
    message("");
    const itemId = `manual-${crypto.randomUUID()}`;
    delete guesses[`group:${addTo.value}`]; // the real score replaces the guess
    change(c.id, (x) => {
      (x.manual ??= []).push({ id: itemId, name, earned: Number(addEarned.value), possible: Number(addPossible.value) });
      if (addTo.value) (x.itemGroup ??= {})[itemId] = addTo.value;
    });
  };
  for (const f of [addName, addEarned, addPossible]) f.onkeydown = (e) => { if (e.key === "Enter") addItem(); };

  const own = state.settings.courses[c.id]?.curve ?? {};
  const curves = curvesFor(c.name, state.settings.courses[c.id]);
  const past = curves.filter((v) => v.source);
  const letters = DEFAULT_SCALE.map(([l]) => l).filter((l) => l !== "F");
  const curveRow = (label, cells) => el("tr", {}, el("td", {}, label), ...cells.map((x) => el("td", {}, x)));
  const curveView = [
    el("h3", {}, "Possible curve"),
    el("p", { className: "soft" }, past.length
      ? "Past cutoffs found online. This semester's could be different, so treat these as a rough guess."
      : "I don't have past cutoffs for this course. If your instructor or classmates share some, enter them here."),
    table(["Lowest % for", ...letters], [
      ...past.map((v) => curveRow(v.label, letters.map((l) => v.scale.find(([x]) => x === l)?.[1] ?? "–"))),
      curveRow("Your cutoffs", letters.map((l) => numberInput(`curve:${l}`, `${l} cutoff`, own[l], (v) => change(c.id, (x) => {
        x.curve ??= {};
        if (v === "") delete x.curve[l]; else x.curve[l] = Number(v);
      }), { min: 0 }))),
    ]),
    ...past.map((v) => el("p", { className: "soft" }, `${v.label}: ${v.note}. `, el("a", { href: v.source, target: "_blank", rel: "noopener" }, "Source"))),
  ];

  const combinedLabel = el("input", { value: [...picked].join(" + "), "aria-label": "Name for the combined group", "data-key": id("combined") });
  const doCombine = () => { const n = combinedLabel.value.trim(); if (key(n)) combine(c, [...picked], n); };
  combinedLabel.onkeydown = (e) => { if (e.key === "Enter") doCombine(); };

  return [
    el("div", { className: "title" }, el("h2", {}, c.name), el("button", { className: "quiet", onclick: () => setHidden(c.id, true) }, "Hide class")),
    c.stale && el("p", { className: "warn" }, "The last sync could not read this course. These are older grades."),
    el("div", { className: "top" },
      el("div", { className: "score" }, sprout(r.current), el("div", {},
        el("div", { className: "soft" }, exploring ? `With what-if scores (actual: ${fmt(real.current)})` : "Current grade"),
        el("div", { className: "big" }, fmt(r.current), el("small", {}, letter(r.current, scale()))),
        c.reported ? el("div", { className: "curve" }, `Class page said ${c.reported.percent.toFixed(2)}%, `, el("b", {}, c.reported.letter), ` on ${c.reported.date}`) : null,
        ...(r.current === null ? [] : curves.map((v) => el("div", { className: "curve" }, `${v.label === "Your cutoffs" ? "With your cutoffs" : `If curved like ${v.label}`}: `, el("b", {}, letter(r.current, v.scale))))))),
      el("div", { className: "goal" },
        el("label", { className: "soft" }, "To finish with ",
          numberInput("target", "Target percent", target, (v) => change(c.id, (x) => { x.target = v === "" ? 90 : Number(v); })), " % you need"),
        el("div", {}, needText(real, target))),
      exploring ? el("button", { onclick: () => { state.whatIf[c.id] = {}; render(); } }, "Clear what-if scores") : null),
    ...r.warnings.map((w) => el("p", { className: "warn" }, w)),
    c.groups.some((g) => g.fromBrightspace) && el("p", { className: "soft" }, "Weights came from Brightspace. Check them against your syllabus."),
    c.groups.some((g) => g.extra) ? el("p", { className: "soft" }, "Extra credit adds on top of your grade. Its weight is the most it can add. Leave the weight blank to add its points straight on, so 0.1 points adds 0.1%.") : null,
    el("h3", {}, "Weights"),
    table(["Group", "Weight %", "Counts as", "Drop lowest", "Items weighted", "Score", ""], groupRows),
    picked.size > 1 ? el("div", { className: "actions combine" }, el("span", {}, `Combine ${picked.size} groups as`), combinedLabel,
      el("button", { onclick: doCombine }, "Group together"), el("button", { className: "quiet", onclick: () => { picked.clear(); render(); } }, "Cancel"))
      : c.groups.length > 1 ? el("p", { className: "soft" }, picked.size ? "Tick one more group to combine them." : "Tick two or more groups to combine them into one.") : null,
    el("div", { className: "actions" }, newGroup, el("button", { onclick: addGroup }, "Add group"),
      c.added ? null : el("button", { onclick: (e) => findWeights(c, e.target) }, "Find weights in syllabus")),
    c.removedGroups.length ? el("div", { className: "actions" }, el("span", { className: "soft" }, "Removed (not counted):"),
      ...c.removedGroups.map((n) => el("button", { className: "quiet", onclick: () => change(c.id, (x) => { delete group(x, n).hidden; }) }, `Restore ${n}`))) : null,
    suggestionView(c),
    el("h3", {}, "Items"),
    c.items.length ? table(["Item", "Score", "What if", "Group", "Count"], itemRows) : el("p", { className: "soft" }, "No grades have been released yet."),
    el("h3", {}, "Add a score that isn't on Brightspace"),
    el("div", { className: "actions combine" }, addName, addEarned, "out of", addPossible, "in", addTo, el("button", { onclick: addItem }, "Add item")),
    ...curveView,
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
  const targetOf = (name) => matchGroup(name, names) ?? combinedName(state.settings.courses[c.id], name);
  const apply = () => {
    delete state.suggestions[c.id];
    change(c.id, (x) => {
      // Several syllabus lines can belong to one group, so add them up.
      const totals = new Map();
      for (const { name, weight } of list) {
        const to = targetOf(name) ?? name;
        totals.set(to, (totals.get(to) ?? 0) + weight);
      }
      for (const [name, weight] of totals) {
        const g = group(x, name);
        if (!names.includes(name)) g.custom = true;
        g.weight = weight;
        delete g.hidden;
      }
    });
  };
  const total = +list.reduce((a, b) => a + b.weight, 0).toFixed(2);
  return el("div", {},
    el("p", {}, `Found in the syllabus (total ${total}%). Check these before applying:`),
    el("ul", {}, ...list.map((s) => el("li", {}, `${s.name}: ${s.weight}% → ${targetOf(s.name) ?? "new group"}`))),
    el("div", { className: "actions" }, el("button", { onclick: apply }, "Apply weights"),
      el("button", { onclick: () => { delete state.suggestions[c.id]; render(); } }, "Dismiss")));
}

// ---- Start ----
const isOld = () => !state.grades || Date.now() - new Date(state.grades.fetchedAt) > 30 * 60_000;
$("sync").onclick = sync;
try {
  Object.assign(state, await api("/api/state"));
  // Classes from outside Brightspace start with their own settings until the user edits them.
  for (const c of state.added) state.settings.courses[c.courseId] ??= structuredClone(c.defaults);
  render();
  if (isOld()) sync();
  setInterval(() => { if (isOld() && !$("sync").disabled && !document.hidden) sync(); }, 5 * 60_000);
} catch (e) {
  // Do not continue with blank settings: the next edit would overwrite the saved ones.
  $("sync").disabled = true;
  message(`Could not load saved data: ${e.message}`);
}
