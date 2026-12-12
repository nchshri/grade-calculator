import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { close, fetchSyllabusText } from "./lib/brightspace.js";
import { load, save } from "./lib/store.js";
import { sync } from "./lib/sync.js";
import { parseWeights } from "./public/calc.js";

const PORT = Number(process.env.PORT ?? 4317);
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const FILES = {
  "/": ["index.html", "text/html"], "/app.js": ["app.js", "text/javascript"],
  "/calc.js": ["calc.js", "text/javascript"], "/style.css": ["style.css", "text/css"],
  "/fonts/nunito.woff2": ["fonts/nunito.woff2", "font/woff2"], "/fonts/fredoka.woff2": ["fonts/fredoka.woff2", "font/woff2"],
};

async function body(req) {
  let s = "";
  for await (const chunk of req.setEncoding("utf8")) {
    s += chunk;
    if (s.length > 1e6) throw new Error("Request too large");
  }
  return JSON.parse(s);
}

const server = createServer(async (req, res) => {
  const json = (status, value) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(value));
  };
  try {
    // Grades are private: refuse other sites' pages, including through DNS rebinding.
    const origin = req.headers.origin;
    if (!HOSTS.has(req.headers.host) || (origin && !HOSTS.has(origin.replace(/^http:\/\//, "")))) return json(403, { error: "Forbidden" });
    const { pathname } = new URL(req.url, "http://localhost");
    const route = `${req.method} ${pathname}`;
    if (req.method === "GET" && Object.hasOwn(FILES, pathname)) {
      const [file, type] = FILES[pathname];
      const content = await readFile(new URL(`./public/${file}`, import.meta.url));
      res.writeHead(200, {
        "content-type": type.startsWith("text/") ? `${type}; charset=utf-8` : type, "cache-control": "no-store",
        "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
      });
      return res.end(content);
    }
    if (route === "GET /api/state") {
      return json(200, { grades: await load("grades.json", null), settings: await load("settings.json", { courses: {} }), added: await load("added.json", []), transcript: await load("transcript.json", null) });
    }
    if (route === "POST /api/sync") return json(200, await sync());
    if (route === "PUT /api/settings") {
      const s = await body(req);
      if (!s?.courses || typeof s.courses !== "object") return json(400, { error: "Bad settings" });
      await save("settings.json", s);
      return json(200, { ok: true });
    }
    const m = route.match(/^GET \/api\/weights\/(\d+)$/);
    if (m) return json(200, { suggestions: parseWeights(await fetchSyllabusText(Number(m[1]))) });
    json(404, { error: "Not found" });
  } catch (e) {
    json(502, { error: e.message });
  }
});

server.on("error", (e) => {
  console.error(e.code === "EADDRINUSE" ? `Port ${PORT} is busy. The calculator may already be open at http://localhost:${PORT}` : e.message);
  process.exit(1);
});
server.listen(PORT, "127.0.0.1", () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Grade calculator: ${url}  (Ctrl+C to stop)`);
  if (process.platform === "win32" && !process.env.NO_OPEN) spawn("explorer.exe", [url], { stdio: "ignore" }).on("error", () => {});
});
process.on("SIGINT", async () => { await close(); process.exit(0); });
