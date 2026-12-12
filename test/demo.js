// npm run demo: the real app with invented grades, kept apart from your data.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.GRADES_MCP_ENTRY = fileURLToPath(new URL("./fake-mcp.js", import.meta.url));
process.env.GRADES_DATA_DIR = mkdtempSync(join(tmpdir(), "grades-demo-"));
process.env.PORT ??= "4318";
await import("../server.js");
