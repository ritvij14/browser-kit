import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const BIN = new URL("../bin/browser-kit", import.meta.url).pathname;

// Tests use the real installed runtime but their own data folder, so they never
// touch real sessions, logs or profiles.
export function tempData(): string {
  return mkdtempSync(join(tmpdir(), "bk-data-"));
}

// Async on purpose: fixture servers live in the test process, and a blocking
// spawn would stop them from answering the browser.
export function bk(
  args: string[],
  opts: { cwd: string; data: string; stdoutOnly?: boolean },
): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    const child = spawn(BIN, args, {
      cwd: opts.cwd,
      env: { ...process.env, BROWSER_KIT_DATA: opts.data },
      timeout: 180_000,
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => {
      err += d;
      if (!opts.stdoutOnly) out += d;
    });
    child.on("close", (code) => resolve({ code: code ?? 1, out, err }));
  });
}

export async function serve(pages: Record<string, string>): Promise<{ url: string; server: Server }> {
  const server = createServer((req, res) => {
    const body = pages[new URL(req.url ?? "/", "http://x").pathname];
    if (body === undefined) return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/html" }).end(body);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}`, server };
}
