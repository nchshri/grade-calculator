import test from "node:test";
import assert from "node:assert/strict";
import { buildCourse, calculate, guessGroup, key, letter, matchGroup, needed, parseWeights } from "../public/calc.js";

const g = (id, name, n, d, wd = null) => ({ gradeObjectId: String(id), name, pointsNumerator: n, pointsDenominator: d, weightedDenominator: wd });
const build = (grades, saved) => buildCourse({ courseId: 1, courseName: "T", grades }, saved);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test("names become groups", () => {
  assert.equal(guessGroup("Homework 3: Recursion"), "Homework");
  assert.equal(guessGroup("HW03"), "HW");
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

test("letters", () => {
  assert.equal(letter(93), "A");
  assert.equal(letter(89.99), "B+");
  assert.equal(letter(null), "–");
});
