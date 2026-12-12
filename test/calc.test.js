import test from "node:test";
import assert from "node:assert/strict";
import { buildCourse, calculate, curvesFor, guessGroup, key, letter, matchGroup, predictGpa, needed, parseWeights } from "../public/calc.js";

const g = (id, name, n, d, wd = null) => ({ gradeObjectId: String(id), name, pointsNumerator: n, pointsDenominator: d, weightedDenominator: wd });
const build = (grades, saved) => buildCourse({ courseId: 1, courseName: "T", grades }, saved);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test("names become groups", () => {
  assert.equal(guessGroup("Homework 3: Recursion"), "Homework");
  assert.equal(guessGroup("HW03"), "HW");
  assert.equal(guessGroup("CS252 Attendance Quiz 20260828"), "Attendance Quiz");
  assert.equal(guessGroup("CS252 Lab 1 Quiz"), "Lab");
  assert.equal(guessGroup("MA 26500 Exam 1"), "Exam");
  assert.equal(guessGroup("HW 101 Review"), "HW");
  assert.equal(guessGroup("LAB101 Review"), "LAB");
  assert.equal(guessGroup("CS252"), "CS");
  assert.equal(guessGroup("Final Exam"), "Final Exam");
  assert.equal(key("Quizzes"), key("Quiz"));
  assert.equal(key("Homeworks"), key("HW"));
  assert.equal(key("Class"), "class");
});

test("weighted grade ignores ungraded work; what-if and needed agree", () => {
  const c = build([g(1, "Homework 1", 90, 100), g(2, "Homework 2", null, 100), g(3, "Midterm", 70, 100)],
    { groups: { Homework: { weight: 40 }, Midterm: { weight: 20 }, "Final Exam": { weight: 40, custom: true } } });
  const r = calculate(c);
  near(r.current, 50 / 0.6);
  near(needed(r, 90).pct, 100);
  near(calculate(c, { "group:Final Exam": 100 }).current, 90);
  near(calculate(c, { 2: 70 }).groups[0].pct, 80);
});

test("a zero counts as graded", () => {
  near(calculate(build([g(1, "Lab 1", 0, 10), g(2, "Lab 2", 10, 10)])).current, 50);
});

test("drop lowest, but never everything", () => {
  const rows = [g(1, "Quiz 1", 2, 10), g(2, "Quiz 2", 8, 10)];
  near(calculate(build(rows, { groups: { Quiz: { drop: 1 } } })).groups[0].pct, 80);
  near(calculate(build(rows, { groups: { Quiz: { drop: 9 } } })).groups[0].pct, 80);
});

test("equal versus points", () => {
  const rows = [g(1, "Lab 1", 10, 10), g(2, "Lab 2", 45, 90)];
  near(calculate(build(rows)).groups[0].pct, 55);
  near(calculate(build(rows, { groups: { Lab: { mode: "equal" } } })).groups[0].pct, 75);
});

test("bonus items add points", () => {
  near(calculate(build([g(1, "Lab 1", 8, 10), g(2, "Lab 2 bonus", 1, 0)])).current, 90);
});

test("category and total rows give weights but are not double counted", () => {
  const r = calculate(build([g(1, "Quizzes", 18, 20, 40), g(2, "Quiz 1", 8, 10, 50), g(3, "Quiz 2", 10, 10, 50),
    g(4, "Exam", 75, 100, 60), g(5, "Final Calculated Grade", 1, 100)]));
  near(r.totalWeight, 100);
  near(r.current, 0.4 * 90 + 0.6 * 75);
});

test("incomplete Brightspace weights are not guessed", () => {
  assert.equal(calculate(build([g(1, "Quiz 1", 8, 10, 50), g(2, "Quiz 2", 8, 10, 50), g(3, "Exam", 7, 10, 60)])).weighted, false);
});

test("a cleared weight stays cleared", () => {
  assert.equal(build([g(1, "Exam", 7, 10, 60)], { groups: { Exam: { weight: null } } }).groups[0].weight, null);
});

test("syllabus weights", () => {
  const t = "| Homework | 40% |\n| Midterm Exam | 25% |\nFinal Exam: 35%\nLate work loses 10% per day\nA 93%";
  assert.deepEqual(parseWeights(t), [{ name: "Homework", weight: 40 }, { name: "Midterm Exam", weight: 25 }, { name: "Final Exam", weight: 35 }]);
  assert.deepEqual(parseWeights("20% Quizzes, 80% Exams"), [{ name: "Quizzes", weight: 20 }, { name: "Exams", weight: 80 }]);
  assert.equal(matchGroup("Midterm Exam", ["Homework", "Midterm"]), "Midterm");
  assert.equal(matchGroup("Exam", ["Midterm Exam", "Final Exam"]), null);
});

test("a removed group does not count, and moving its item out brings the item back", () => {
  const rows = [g(1, "Homework 1", 90, 100), g(2, "Midterm", 50, 100)];
  const groups = { Homework: { weight: 40 }, Midterm: { weight: 60, hidden: true } };
  const c = build(rows, { groups });
  assert.deepEqual(c.removedGroups, ["Midterm"]);
  const r = calculate(c);
  near(r.current, 90);
  near(r.totalWeight, 40);
  near(calculate(build(rows, { groups, itemGroup: { 2: "Homework" } })).current, 70);
});

test("combined groups share one weight and one drop rule", () => {
  const rows = [g(1, "Quizzes", 10, 20, 20), g(2, "Quiz 1", 2, 10, 50), g(3, "Quiz 2", 8, 10, 50), g(4, "Lab", 10, 10, 30), g(5, "Exam", 70, 100, 50)];
  const saved = { groups: { Quizzes: { weight: 20 } }, combined: { Coursework: { members: ["Quizzes", "Lab"], weight: 50, drop: 1 } } };
  const c = build(rows, saved);
  assert.deepEqual(c.groups.map((x) => [x.name, x.weight]), [["Coursework", 50], ["Exam", 50]]);
  const r = calculate(c);
  near(r.groups[0].pct, 90); // drops Quiz 1, ignores the category total row
  near(r.current, 80);
  saved.combined.Coursework.hidden = true;
  near(calculate(build(rows, saved)).current, 70);
});

test("extra credit adds on top, by weight or by points", () => {
  const rows = [g(1, "Exam 1", 80, 100), g(2, "Participation 1", 0.1, 0.1), g(3, "Participation 2", 0, 0.1)];
  const groups = (p) => ({ groups: { Exam: { weight: 60 }, Final: { weight: 40, custom: true }, Participation: { extra: true, ...p } } });
  const byWeight = calculate(build(rows, groups({ weight: 4 })));
  near(byWeight.current, 82);
  near(byWeight.totalWeight, 100);
  near(0.6 * 80 + 0.4 * needed(byWeight, 90).pct + byWeight.bonus, 90);
  const byPoints = calculate(build(rows, groups({})));
  near(byPoints.current, 80.1);
  assert.deepEqual(byPoints.warnings, []);
  near(calculate(build(rows, { groups: { Participation: { extra: true } } })).current, 80.1);
  near(calculate(build([rows[0], g(2, "Bonus", 2, 0)], { groups: { Exam: { weight: 100 }, Bonus: { extra: true } } })).current, 82);
});

test("scores the user adds count, survive category rules, and warn about duplicates", () => {
  const saved = {
    groups: { Homework: { weight: 50 }, Midterm: { weight: 50, custom: true } },
    manual: [{ id: "manual-1", name: "Midterm", earned: 55, possible: 100 }], itemGroup: { "manual-1": "Midterm" },
  };
  const hw = g(1, "Homework 1", 85, 100);
  const r = calculate(build([hw, g(2, "Seat Assignment Midterm", null, null)], saved));
  near(r.current, 70);
  assert.deepEqual(r.warnings, []);
  assert.match(calculate(build([hw, g(3, "Midterm Exam", 55, 100)], saved)).warnings.join(), /counted twice/);
  near(calculate(build([hw], { manual: [{ id: "m", name: "Homework", earned: 65, possible: 100 }] })).current, 75);
});

test("adding a group keeps Brightspace's weights for the others", () => {
  const c = build([g(1, "Essay", 8, 10, 40)], { groups: { Midterm: { custom: true } } });
  assert.deepEqual(c.groups.map((x) => x.weight), [40, null]);
});

test("curves match the right course and accept partial cutoffs", () => {
  const [y19, y20] = curvesFor("Fall 2026 MA 261 241 242 243 REC - Merge");
  assert.equal(letter(56, y19.scale), "C-");
  assert.equal(letter(56, y20.scale), "D");
  assert.equal(curvesFor("Fall 2026 CS 25200-LE1 LEC").length, 0);
  const [own] = curvesFor("CS 252", { curve: { A: 80, C: 50 } });
  assert.deepEqual([85, 60, 10].map((p) => letter(p, own.scale)), ["A", "C", "F"]);
});

test("a multiplier scales its group", () => {
  near(calculate(build([g(1, "Project 1", 90, 100)], { groups: { Project: { weight: 100, multiplier: 1.05 } } })).current, 94.5);
});

test("predicted GPA replaces a retaken grade once the retake has a letter", () => {
  const t = { past: [{ code: "MA 1", credits: 4, points: 6.8 }, { code: "CS 1", credits: 4, points: 16 }], current: [{ code: "MA 1", credits: 4 }, { code: "CS 2", credits: 2 }] };
  near(predictGpa(t, {}).overall, 2.85);
  const r = predictGpa(t, { "MA 1": "B" });
  near(r.before, 2.85); near(r.semester, 3); near(r.overall, 28 / 8);
  near(predictGpa(t, { "MA 1": "F", "CS 2": "A+" }).overall, 24 / 10);
});

test("letters", () => {
  assert.equal(letter(93), "A");
  assert.equal(letter(89.99), "B+");
  assert.equal(letter(null), "–");
});
