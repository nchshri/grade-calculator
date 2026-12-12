// npm run grades: sync, then print every course.
import { close } from "./lib/brightspace.js";
import { load } from "./lib/store.js";
import { sync } from "./lib/sync.js";
import { buildCourse, calculate, letter } from "./public/calc.js";

try {
  const data = await sync();
  const settings = await load("settings.json", { courses: {} });
  const added = await load("added.json", []);
  for (const raw of [...data.courses, ...added]) {
    if (settings.hidden?.includes(String(raw.courseId))) continue;
    const r = calculate(buildCourse(raw, settings.courses[raw.courseId] ?? raw.defaults));
    const grade = r.current === null ? "nothing graded" : `${r.current.toFixed(2)}%  ${letter(r.current, settings.scale)}`;
    console.log(`${raw.courseName}\n  ${grade}${raw.stale ? "  (old data)" : ""}`);
    for (const w of r.warnings) console.log(`  ! ${w}`);
  }
  for (const c of data.restricted) console.log(`${c.courseName}\n  Grades are blocked for this course. See ${c.gradeUrl}`);
  if (data.failed.length) console.log(`Could not read: ${data.failed.join(", ")}`);
} catch (e) {
  console.error(`${e.message}\n\nNot signed in yet? Run: npm run login`);
  process.exitCode = 1;
} finally {
  await close();
}
