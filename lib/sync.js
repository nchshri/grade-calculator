import { fetchGrades } from "./brightspace.js";
import { load, save } from "./store.js";

let running = null;

/** Fetch grades and cache them. A course that could not be read keeps its last known grades. */
export function sync() {
  running ??= (async () => {
    const res = await fetchGrades();
    const old = await load("grades.json", { courses: [] });
    const courses = (res.courses ?? []).filter((c) => !c.authPending);
    const failed = [...(res.courses ?? []).filter((c) => c.authPending), ...(res.failedCourses ?? [])];
    if (!courses.length && res.authPending) throw new Error(res.notice ?? "Sign-in is still in progress. Try again shortly.");
    for (const f of failed) {
      const prev = old.courses.find((c) => c.courseId === f.courseId);
      if (prev) courses.push({ ...prev, stale: true });
    }
    const data = {
      fetchedAt: new Date().toISOString(),
      courses,
      restricted: res.restrictedCourses ?? [],
      failed: failed.map((c) => c.courseName),
    };
    await save("grades.json", data);
    return data;
  })().finally(() => { running = null; });
  return running;
}
