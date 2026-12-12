// Stand-in for Brightspace with invented data, used by `npm run demo`.
import { createInterface } from "node:readline";

const g = (id, name, n, d, wn = null, wd = null) => ({
  gradeObjectId: String(id), name, pointsNumerator: n, pointsDenominator: d,
  weightedNumerator: wn, weightedDenominator: wd, displayGrade: n === null ? "" : `${n} / ${d}`,
});
const grades = {
  restrictedCourses: [],
  courses: [
    { courseId: 1, courseName: "Demo: Data Structures", grades: [
      g(1, "Homework 1", 90, 100), g(2, "Homework 2", 70, 100), g(3, "Homework 3", null, 100),
      g(4, "Midterm", 80, 100), g(5, "Final Calculated Grade", 81, 100)] },
    { courseId: 2, courseName: "Demo: Linear Algebra", grades: [
      g(10, "Quizzes", 18, 20, 36, 40), g(11, "Quiz 1", 8, 10, 40, 50), g(12, "Quiz 2", 10, 10, 50, 50), g(13, "Exam", 75, 100, 45, 60)] },
  ],
};
const syllabus = {
  courseId: 1,
  description: "## Grading\n\n| Component | Weight |\n| --- | --- |\n| Homework | 40% |\n| Midterm Exam | 25% |\n| Final Exam | 35% |\n\nLate work loses 10% per day.",
};

createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.id === undefined) return;
  const send = (x) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: m.id, ...x })}\n`);
  if (m.method === "initialize") send({ result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } } });
  else if (m.method === "tools/list") send({ result: { tools: ["get_my_grades", "get_syllabus"].map((name) => ({ name, inputSchema: { type: "object" } })) } });
  else if (m.method === "tools/call") send({ result: { content: [{ type: "text", text: JSON.stringify(m.params.name === "get_syllabus" ? syllabus : grades) }] } });
  else send({ error: { code: -32601, message: "Method not found" } });
});
