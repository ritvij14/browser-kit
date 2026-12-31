import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bk, serve, tempData } from "./helpers.ts";

// What a site can read about the browser. Several values together, so two
// independent identities are very unlikely to match by chance.
const FINGERPRINT = `() => { const gl = document.createElement("canvas").getContext("webgl"); const ext = gl && gl.getExtension("WEBGL_debug_renderer_info"); return JSON.stringify({ ua: navigator.userAgent, cores: navigator.hardwareConcurrency, screen: screen.width + "x" + screen.height, avail: screen.availWidth + "x" + screen.availHeight, gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null, webdriver: navigator.webdriver, lang: navigator.languages.join(","), tz: Intl.DateTimeFormat().resolvedOptions().timeZone }); }`;

let site: Awaited<ReturnType<typeof serve>>;
let caller: string;
let data: string;

before(async () => {
  site = await serve({ "/": "<!doctype html><title>Identity</title><p>identity probe</p>" });
  data = tempData();
  caller = mkdtempSync(join(tmpdir(), "bk-caller-"));
});

after(async () => {
  for (const s of [["--session=throw-a"], ["--agent=pi", "--session=keep"], ["--agent=claude", "--session=stay"], ["--session=gone"]]) {
    await bk([...s, "close"], { cwd: caller, data });
  }
  site.server.close();
  rmSync(caller, { recursive: true, force: true });
  rmSync(data, { recursive: true, force: true });
});

// Camoufox upgrades http to https, so the probe page is a data: URL served from memory.
const PROBE_URL = "data:text/html,<title>Identity</title><p>identity probe</p>";

async function fingerprint(args: string[]): Promise<Record<string, unknown>> {
  const opened = await bk([...args, "--engine=camoufox", "open", PROBE_URL], { cwd: caller, data });
  assert.equal(opened.code, 0, opened.out);
  const r = await bk([...args, "--json", "eval", FINGERPRINT], { cwd: caller, data, stdoutOnly: true });
  await bk([...args, "close"], { cwd: caller, data });
  assert.ok(r.out.trim(), `eval printed nothing (exit ${r.code}); stderr: ${r.err}`);
  return JSON.parse(JSON.parse(JSON.parse(r.out).result));
}

// Distinctness between two throwaway sessions is not asserted: Camoufox's macOS
// identity pool is small (mostly the screen size varies), so repeats are normal.
test("a throwaway Camoufox session hides the automation flag and claims a Mac", async () => {
  const a = await fingerprint(["--session=throw-a"]);
  assert.equal(a.webdriver, false);
  assert.match(String(a.ua), /Macintosh/);
});

test("a saved Camoufox profile keeps the same identity when reopened", async () => {
  const first = await fingerprint(["--agent=pi", "--profile=keep", "--session=keep"]);
  const second = await fingerprint(["--agent=pi", "--profile=keep", "--session=keep"]);
  assert.deepEqual(second, first);
});

test("a saved profile keeps site data between sessions; a throwaway session does not", async () => {
  const set = (s: string[]) => bk([...s, "--engine=chromium", "open", site.url], { cwd: caller, data });
  const read = (s: string[]) => bk([...s, "--json", "eval", "localStorage.getItem('k') || 'none'"], { cwd: caller, data, stdoutOnly: true });

  await set(["--agent=claude", "--profile=stay", "--session=stay"]);
  await bk(["--agent=claude", "--profile=stay", "--session=stay", "localstorage-set", "k", "kept"], { cwd: caller, data });
  await bk(["--agent=claude", "--session=stay", "close"], { cwd: caller, data });
  await set(["--agent=claude", "--profile=stay", "--session=stay"]);
  assert.match((await read(["--agent=claude", "--session=stay"])).out, /kept/);
  await bk(["--agent=claude", "--session=stay", "close"], { cwd: caller, data });

  await set(["--session=gone"]);
  await bk(["--session=gone", "localstorage-set", "k", "kept"], { cwd: caller, data });
  await bk(["--session=gone", "close"], { cwd: caller, data });
  await set(["--session=gone"]);
  assert.match((await read(["--session=gone"])).out, /none/);
  await bk(["--session=gone", "close"], { cwd: caller, data });
});
