// Talks to the pinned, read-only brightspace-mcp-server over stdio.
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const entry = process.env.GRADES_MCP_ENTRY
  ?? fileURLToPath(new URL("../node_modules/brightspace-mcp-server/build/index.js", import.meta.url));

let connecting = null;

function connect() {
  connecting ??= (async () => {
    const client = new Client({ name: "grade-calculator", version: "1.0.0" });
    client.onclose = () => { connecting = null; };
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [entry], env: { ...process.env, D2L_NO_UPDATE_CHECK: "1" }, stderr: "ignore",
    }));
    return client;
  })().catch((e) => { connecting = null; throw e; });
  return connecting;
}

async function call(name, args = {}) {
  const client = await connect();
  // Sign-in can wait on a phone approval, so allow a few minutes.
  const res = await client.callTool({ name, arguments: args }, { timeout: 240_000 });
  const text = res.content?.find((c) => c.type === "text")?.text ?? "";
  if (res.isError) throw new Error(text || `${name} failed`);
  try { return JSON.parse(text); } catch { throw new Error(text || `${name} returned no data`); }
}

export const fetchGrades = () => call("get_my_grades");

export async function fetchSyllabusText(courseId) {
  const s = await call("get_syllabus", { courseId });
  const texts = [s.description, s.syllabusText];
  const collect = (v) => {
    if (typeof v === "string") texts.push(v);
    else if (v && typeof v === "object") Object.values(v).forEach(collect);
  };
  collect(s.simpleSyllabus);
  return texts.filter(Boolean).join("\n");
}

export async function close() {
  const client = await connecting?.catch(() => null);
  await client?.close();
}
