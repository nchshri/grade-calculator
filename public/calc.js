// Grade math. Pure functions, shared by the browser, the CLI and the tests.

export const DEFAULT_SCALE = [
  ["A+", 97], ["A", 93], ["A-", 90], ["B+", 87], ["B", 83], ["B-", 80],
  ["C+", 77], ["C", 73], ["C-", 70], ["D+", 67], ["D", 63], ["D-", 60], ["F", 0],
];

/** Purdue grade points. A+ counts the same as A. */
export const GRADE_POINTS = { "A+": 4, A: 4, "A-": 3.7, "B+": 3.3, B: 3, "B-": 2.7, "C+": 2.3, C: 2, "C-": 1.7, "D+": 1.3, D: 1, "D-": 0.7, F: 0 };

export const bestLetter = (letters) => letters.filter((l) => l in GRADE_POINTS).sort((a, b) => GRADE_POINTS[b] - GRADE_POINTS[a])[0] ?? null;

/**
 * GPA after this semester. letters: { courseCode: letter }. A course with no letter
 * yet is left out, and so is its effect on an earlier attempt. Once a retake has a
 * letter, it replaces the earlier grade, even when the new one is lower.
 */
export function predictGpa(transcript, letters) {
  const graded = transcript.current.filter((c) => letters[c.code] in GRADE_POINTS);
  const retaken = new Set(graded.map((c) => c.code));
  const sum = (list, f) => list.reduce((s, c) => s + f(c), 0);
  const kept = transcript.past.filter((c) => !retaken.has(c.code));
  const credits = sum(graded, (c) => c.credits);
  const points = sum(graded, (c) => c.credits * GRADE_POINTS[letters[c.code]]);
  const ratio = (p, c) => (c > 0 ? p / c : null);
  return {
    before: ratio(sum(transcript.past, (c) => c.points), sum(transcript.past, (c) => c.credits)),
    semester: ratio(points, credits),
    overall: ratio(sum(kept, (c) => c.points) + points, sum(kept, (c) => c.credits) + credits),
  };
}

const MA261_SOURCE = "https://github.com/Leader-board/Purdue/blob/master/MA261/Exam%20grading%20FAQ.md";
/** Cutoffs students reported for past semesters, as % of the course total. Estimates, not promises. */
export const PAST_CURVES = [
  {
    course: /\bMA\s*261(00)?\b/, label: "Fall 2019", source: MA261_SOURCE,
    note: "average of two TAs' cutoffs, converted from points out of 550",
    scale: [["A+", 91.3], ["A", 84.8], ["A-", 79.5], ["B+", 75.8], ["B", 72.1], ["B-", 68.7], ["C+", 65.6], ["C", 62.8], ["C-", 55.9], ["D+", 50.5], ["D", 47.6], ["F", 0]],
  },
  {
    course: /\bMA\s*261(00)?\b/, label: "Fall 2020", source: MA261_SOURCE,
    note: "a stricter curve, from a semester with different grading rules",
    scale: [["A+", 95], ["A", 90], ["A-", 87], ["B+", 84], ["B", 80], ["B-", 77], ["C+", 74], ["C", 69], ["C-", 65], ["D+", 60], ["D", 55], ["F", 0]],
  },
  {
    course: /\bSTAT\s*511(00)?\b/, label: "Fall 2024", source: "https://www.coursehero.com/file/241046420/511syllabus-fall24-yuan-5pdf/",
    note: "one instructor's syllabus, with no minus grades by default and some rounding up",
    scale: [["A", 90], ["B", 80], ["C", 70], ["D", 60], ["F", 0]],
  },
];

/** Every curve to show for a course: past semesters, then the user's own cutoffs. */
export function curvesFor(courseName, saved = {}) {
  const own = Object.entries(saved.curve ?? {}).filter(([, v]) => num(v) !== null).map(([l, v]) => [l, Number(v)]);
  return [
    ...PAST_CURVES.filter((c) => c.course.test(courseName)),
    ...(own.length ? [{ label: "Your cutoffs", scale: [...own, ["F", -Infinity]] }] : []),
  ];
}

const SYNONYMS = { hw: "homework", hwk: "homework", assn: "assignment", mt: "midterm", proj: "project" };

/** "Homeworks" and "HW" both become "homework", so names can be compared. */
export function key(name) {
  return String(name).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim().split(" ")
    .map((w) => (/zzes$/.test(w) ? w.slice(0, -3) : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w))
    .map((w) => (Object.hasOwn(SYNONYMS, w) ? SYNONYMS[w] : w)).join(" ");
}

/** "CS252 Lab 1 Quiz" -> "Lab 1 Quiz", but "HW 101 Review" keeps its name. */
const withoutCourseCode = (name) =>
  name.replace(/^\s*(?!(?:HW|HWK|LAB|QUIZ|EXAM|TEST|WEEK|UNIT|PROJ|PART|CH)\b|(?:HW|HWK|LAB|QUIZ|EXAM|TEST|WEEK|UNIT|PROJ|PART|CH)\d)[A-Z]{2,5}[ -]?\d{3,5}[A-Z]?[\s:_-]+(?=.*[A-Za-z])/, "");

/** "Homework 3: Recursion" -> "Homework". A name with no number is its own group. */
export function guessGroup(fullName) {
  const name = withoutCourseCode(String(fullName));
  const m = name.match(/^(.*?)[\s\-_#:(]*\d/);
  const prefix = m?.[1].trim();
  return prefix && /[a-z].*[a-z]/i.test(prefix) ? prefix : String(name).trim();
}

const isTotalRow = (name) =>
  /^((final|current|overall|calculated|adjusted|course)\s+)*(grade|total|score)$|\bsub-?total\b/i.test(String(name).trim());

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

function points(g) {
  const earned = num(g.pointsNumerator), possible = num(g.pointsDenominator);
  if (earned !== null && possible !== null) return { earned, possible };
  // Some instructors release only the percentage.
  const pct = earned === null && String(g.displayGrade ?? "").match(/^\s*(\d+(?:\.\d+)?)\s*%\s*$/);
  return pct ? { earned: Number(pct[1]), possible: 100 } : { earned: null, possible };
}

/**
 * Turn one MCP course plus the user's saved settings into items and groups.
 * The MCP does not say which category an item is in, so groups come from names
 * unless the user moved the item.
 */
export function buildCourse(raw, saved = {}) {
  // Scores the user typed in, for work that is not on Brightspace yet.
  const manual = (saved.manual ?? []).map((m) => ({
    gradeObjectId: m.id, name: m.name, pointsNumerator: m.earned, pointsDenominator: m.possible, manual: true,
  }));
  const items = [...(raw.grades ?? []), ...manual].map((g) => ({
    id: String(g.gradeObjectId),
    name: g.name ?? "Untitled",
    ...points(g),
    display: g.displayGrade ?? "",
    manual: !!g.manual,
    brightspaceWeight: num(g.weightedDenominator),
    group: saved.itemGroup?.[g.gradeObjectId] ?? guessGroup(g.name ?? "Untitled"),
  }));

  // Merge groups whose names differ only in spelling ("Quiz" / "Quizzes").
  const label = new Map();
  for (const it of items) {
    const k = key(it.group);
    if (!label.has(k)) label.set(k, it.group);
    it.group = label.get(k);
  }

  // A category's own row repeats the scores of its items. Counting both would double them.
  for (const it of items) {
    it.summary = !it.manual && !/\d/.test(it.name) && key(it.name) === key(it.group)
      && items.some((o) => o !== it && o.group === it.group && /\d/.test(o.name));
    it.excluded = saved.excluded?.[it.id] ?? (!it.manual && (it.summary || isTotalRow(it.name)));
  }

  let names = [...new Set(items.filter((i) => !isTotalRow(i.name) || !i.excluded).map((i) => i.group))];
  for (const [n, s] of Object.entries(saved.groups ?? {})) {
    if (s.custom && !names.some((x) => key(x) === key(n))) names.push(n);
  }

  const settingsFor = (name) => Object.entries(saved.combined ?? {}).find(([n]) => key(n) === key(name))?.[1]
    ?? Object.entries(saved.groups ?? {}).find(([n]) => key(n) === key(name))?.[1] ?? {};

  // Read Brightspace's weights before combining: they belong to the original groups.
  const auto = brightspaceWeights(items, names.filter((n) => !settingsFor(n).hidden && !settingsFor(n).extra));

  // Groups the user combined act as one group from here on.
  const into = (name) => combinedName(saved, name) ?? name;
  for (const it of items) it.group = into(it.group);
  names = [...new Set(names.map(into))];

  // Groups the user removed: their items stay listed but do not count.
  const hidden = new Set(names.filter((n) => settingsFor(n).hidden).map(key));
  const removedGroups = names.filter((n) => hidden.has(key(n)));
  names = names.filter((n) => !hidden.has(key(n)));
  for (const it of items) {
    it.removed = removedGroups.includes(it.group);
    if (it.removed) it.excluded = true;
  }

  const groups = names.map((name) => {
    const s = settingsFor(name);
    const mine = !!s.members || Object.hasOwn(s, "weight");
    return {
      name,
      weight: mine ? num(s.weight) : auto.get(name) ?? null,
      fromBrightspace: !mine && auto.has(name),
      drop: Math.max(0, Math.floor(num(s.drop) ?? 0)),
      mode: s.mode === "equal" ? "equal" : "points",
      custom: !!s.custom,
      members: s.members ?? null,
      extra: !!s.extra,
      multiplier: num(s.multiplier),
    };
  });
  return { id: String(raw.courseId), name: raw.courseName ?? `Course ${raw.courseId}`, items, groups, removedGroups };
}

/** The combined group that a group name belongs to, or null. */
export function combinedName(saved, name) {
  const k = key(name);
  return Object.entries(saved?.combined ?? {}).find(([n, s]) => key(n) === k || s.members.some((m) => key(m) === k))?.[0] ?? null;
}

/**
 * Brightspace exposes a category's weight on the category's own row. Use these
 * only if every group has one and they fit in 100. Otherwise they could be
 * weights *within* a category, which would give a wrong grade.
 */
function brightspaceWeights(items, names) {
  const out = new Map();
  for (const n of names) {
    const own = items.filter((i) => i.group === n && !i.manual);
    if (!own.length) continue; // a group the user added
    const row = own.find((i) => i.summary) ?? (own.length === 1 ? own[0] : null);
    if (!row || !(row.brightspaceWeight > 0)) return new Map();
    out.set(n, row.brightspaceWeight);
  }
  const sum = [...out.values()].reduce((a, b) => a + b, 0);
  return sum <= 100.5 ? out : new Map();
}

export function letter(pct, scale = DEFAULT_SCALE) {
  if (pct === null) return "–";
  return [...scale].sort((a, b) => b[1] - a[1]).find(([, min]) => pct + 1e-9 >= min)?.[0] ?? "F";
}

/** whatIf: { itemId: score } and/or { "group:<name>": percent } for a group with nothing graded. */
export function calculate(course, whatIf = {}) {
  const warnings = [];
  for (const m of course.items.filter((i) => i.manual && !i.excluded)) {
    const twin = course.items.find((i) => !i.manual && !i.excluded && i.earned !== null && matchGroup(i.name, [m.name]));
    if (twin) warnings.push(`You added "${m.name}", and Brightspace has a score for "${twin.name}". If they are the same, delete yours so it is not counted twice.`);
  }
  const groups = course.groups.map((g) => {
    const graded = course.items
      .filter((i) => i.group === g.name && !i.excluded)
      .map((i) => ({ ...i, earned: num(whatIf[i.id]) ?? i.earned }))
      .filter((i) => i.earned !== null && i.possible !== null);
    const regular = graded.filter((i) => i.possible > 0).sort((a, b) => a.earned / a.possible - b.earned / b.possible);
    const extra = graded.filter((i) => i.possible === 0).reduce((s, i) => s + i.earned, 0);
    // Never drop everything: at least one score stays.
    const dropped = regular.slice(0, Math.min(g.drop, Math.max(0, regular.length - 1)));
    const kept = regular.slice(dropped.length);
    let earned = kept.reduce((s, i) => s + i.earned, 0);
    const possible = kept.reduce((s, i) => s + i.possible, 0);
    const rawPoints = earned + extra;
    let pct = null;
    if (kept.length && g.mode === "equal") {
      pct = (kept.reduce((s, i) => s + i.earned / i.possible, 0) / kept.length) * 100;
      if (extra) warnings.push(`Bonus points in "${g.name}" are not counted while its items are weighted equally.`);
    } else if (kept.length) {
      earned += extra;
      pct = (earned / possible) * 100;
    } else if (extra && !(g.extra && g.weight === null)) {
      warnings.push(`"${g.name}" has only bonus points, so it is not counted. Move those items into another group.`);
    }
    if (pct !== null && g.multiplier !== null) pct *= g.multiplier; // e.g. from peer evaluations
    const guess = num(whatIf[`group:${g.name}`]);
    const assumed = pct === null && guess !== null;
    const finalPct = assumed ? guess : pct;
    // Extra credit adds to the final grade: up to its weight, or its points as they are when it has none.
    const added = !g.extra ? 0 : g.weight === null ? rawPoints : (g.weight * (finalPct ?? 0)) / 100;
    return { ...g, pct: finalPct, added, assumed, earned, possible, count: kept.length, droppedIds: dropped.map((i) => i.id) };
  });

  const bonus = groups.reduce((s, g) => s + g.added, 0);
  const regularGroups = groups.filter((g) => !g.extra);
  const weighted = regularGroups.some((g) => g.weight > 0);
  let current = null, totalWeight = 0, gradedWeight = 0, secured = 0;
  if (weighted) {
    for (const g of regularGroups) {
      totalWeight += g.weight ?? 0;
      if (g.weight === null && g.pct !== null) warnings.push(`"${g.name}" has scores but no weight, so it is not counted.`);
      if (g.pct === null || !(g.weight > 0)) continue;
      gradedWeight += g.weight;
      secured += (g.weight * g.pct) / 100;
    }
    if (gradedWeight > 0) current = (secured / gradedWeight) * 100;
    if (Math.abs(totalWeight - 100) > 0.5) warnings.push(`Weights add up to ${+totalWeight.toFixed(2)}%, not 100%.`);
  } else {
    const used = regularGroups.filter((g) => g.count > 0);
    const possible = used.reduce((s, g) => s + g.possible, 0);
    if (possible > 0) {
      current = (used.reduce((s, g) => s + g.earned, 0) / possible) * 100;
      warnings.push("No weights set. This is total points earned over points possible, which may not match your syllabus.");
    }
  }
  if (current !== null) current += bonus;
  return { current, bonus, weighted, totalWeight, gradedWeight, secured, groups, warnings };
}

/** Average needed across every group with nothing graded yet, holding graded groups where they are. */
export function needed(result, target) {
  const left = result.totalWeight - result.gradedWeight;
  if (!result.weighted || left <= 1e-9) return null;
  return { pct: ((((target - result.bonus) / 100) * result.totalWeight - result.secured) / left) * 100, weightLeft: left };
}

/** Find "Homework ... 20%" pairs in syllabus text. Suggestions only: the user confirms them. */
export function parseWeights(text) {
  const junk = /\b(above|below|least|most|late|penalt\w*|deduct\w*|per day|within|minimum|maximum|grade of|score of|curve|total|lose|credit for)\b/i;
  const found = new Map();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const clean = line.replace(/[*_`]/g, "");
    if (junk.test(clean)) continue;
    const after = [...clean.matchAll(/([A-Za-z][A-Za-z0-9 &/,'.()+-]{2,50}?)[\s:|(=–—-]*(?<![\d.])(\d{1,3}(?:\.\d+)?)\s*%/g)].map((m) => [m[1], m[2]]);
    const before = [...clean.matchAll(/(?:^|[,;|•-])\s*(\d{1,3}(?:\.\d+)?)\s*%\s*[:|–—-]*\s*(?:of |for )?([A-Za-z][A-Za-z0-9 &/'+-]{2,50})/g)].map((m) => [m[2], m[1]]);
    for (const [rawName, w] of before.length >= Math.max(1, after.length) ? before : after) {
      const name = rawName.replace(/\(.*$/, "").replace(/^(and|the)\s+/i, "").replace(/[\s,.:|-]+$/, "").trim();
      const weight = Number(w);
      if (name.length < 3 || weight <= 0 || weight > 100 || name.split(" ").length > 6) continue;
      if (!found.has(key(name))) found.set(key(name), { name, weight });
    }
  }
  return [...found.values()];
}

/** The group a syllabus entry refers to, or null when it is missing or ambiguous. */
export function matchGroup(name, groupNames) {
  const exact = groupNames.find((g) => key(g) === key(name));
  if (exact) return exact;
  const words = key(name).split(" ");
  const hits = groupNames.filter((g) => {
    const gw = key(g).split(" ");
    return gw.every((w) => words.includes(w)) || words.every((w) => gw.includes(w));
  });
  return hits.length === 1 ? hits[0] : null;
}
