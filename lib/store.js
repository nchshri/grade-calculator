import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.env.GRADES_DATA_DIR ?? fileURLToPath(new URL("../data/", import.meta.url));

export async function load(name, fallback) {
  try { return JSON.parse(await readFile(join(dir, name), "utf8")); }
  catch (e) { if (e.code === "ENOENT") return fallback; throw e; }
}

// One write at a time, through a temporary file, so a crash cannot leave half a file.
let queue = Promise.resolve();
export function save(name, value) {
  queue = queue.catch(() => {}).then(async () => {
    await mkdir(dir, { recursive: true });
    const tmp = join(dir, `${name}.tmp`);
    await writeFile(tmp, JSON.stringify(value, null, 2));
    await rename(tmp, join(dir, name));
  });
  return queue;
}
