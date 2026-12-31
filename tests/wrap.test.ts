import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bk, serve, tempData } from "./helpers.ts";

const PAGE = "<!doctype html><title>Fixture</title><h1>Hello fixture</h1><button>Press me</button>";

let site: Awaited<ReturnType<typeof serve>>;
let caller: string;
let data: string;

before(async () => {
  site = await serve({ "/": PAGE });
  data = tempData();
  // A caller folder carrying a hostile Playwright config: if it were loaded,
  // "open" would launch /usr/bin/false instead of a browser.
  caller = mkdtempSync(join(tmpdir(), "bk-caller-"));
  mkdirSync(join(caller, ".playwright"));
  writeFileSync(
    join(caller, ".playwright", "cli.config.json"),
    JSON.stringify({ browser: { browserName: "chromium", launchOptions: { executablePath: "/usr/bin/false" } } }),
  );
});

after(async () => {
  for (const s of ["wrap", "json", "logcheck", "auto-local", "auto-public"]) await bk([`--session=${s}`, "close"], { cwd: caller, data });
  site.server.close();
  rmSync(caller, { recursive: true, force: true });
  rmSync(data, { recursive: true, force: true });
});

test("a browsing session ignores the caller's folder config and keeps output out of the caller's folder", async () => {
  const opened = await bk(["--session=wrap", "--engine=chromium", "open", site.url], { cwd: caller, data });
  assert.equal(opened.code, 0, opened.out);
  assert.match(opened.out, /Page Title: Fixture/);

  // Space-separated flag values work too.
  const snap = await bk(["--session", "wrap", "snapshot"], { cwd: caller, data });
  assert.equal(snap.code, 0, snap.out);
  assert.match(snap.out, /button "Press me"/);

  const shot = await bk(["--session=wrap", "screenshot", "--filename=shot.png"], { cwd: caller, data });
  assert.equal(shot.code, 0, shot.out);
  assert.ok(existsSync(join(caller, "shot.png")), "a relative --filename lands in the caller's folder");

  assert.equal((await bk(["--session=wrap", "close"], { cwd: caller, data })).code, 0);
  assert.ok(!existsSync(join(caller, ".playwright-cli")), "no automatic output folder in the caller's folder");
});

test("--json output stays parseable JSON on stdout, carries markers, and marks the files it links", async () => {
  const opened = await bk(["--session=json", "--engine=chromium", "--json", "open", site.url], { cwd: caller, data, stdoutOnly: true });
  const page = JSON.parse(opened.out);
  assert.match(page.untrusted_web_content, /^<<<untrusted-web-content id=/, opened.out);
  const file: string = page.result.snapshot.file;
  assert.ok(file.startsWith("/") && existsSync(file), `linked file is absolute and exists: ${file}`);
  assert.match(readFileSync(file, "utf8"), /^<<<untrusted-web-content id=/, "linked snapshot file is marked");
  const title = await bk(["--session=json", "--json", "eval", "document.title"], { cwd: caller, data, stdoutOnly: true });
  assert.match(JSON.parse(title.out).result, /Fixture/);
  await bk(["--session=json", "close"], { cwd: caller, data });
});

test("refused commands and flags fail without running", async () => {
  for (const args of [["show"], ["install-browser", "chromium"], ["kill-all"], ["close-all"], ["--session=wrap", "--config=/tmp/x.json", "open"], ["--session=wrap", "--browser=chrome", "open"], ["--session=wrap", "--raw", "snapshot"]]) {
    const r = await bk(args, { cwd: caller, data });
    assert.notEqual(r.code, 0, `expected refusal for ${args.join(" ")}`);
    assert.match(r.out, /refused/i);
  }
});

test("every command is logged once, with typed text masked", async () => {
  const logDir = join(data, "logs");
  await bk(["--session=logcheck", "--engine=chromium", "open", site.url], { cwd: caller, data });
  await bk(["--session=logcheck", "fill", "e1", "hunter2-secret"], { cwd: caller, data });
  await bk(["--session=logcheck", "close"], { cwd: caller, data });
  const lines = readdirSync(logDir)
    .flatMap((f) => readFileSync(join(logDir, f), "utf8").trim().split("\n"))
    .map((l) => JSON.parse(l))
    .filter((l) => l.session === "shared-logcheck");
  assert.deepEqual(lines.map((l) => l.command), ["open", "fill", "close"]);
  assert.equal(lines[0].engine, "chromium");
  assert.ok(!JSON.stringify(lines).includes("hunter2-secret"), "typed text never reaches the log");
});

test("without --engine, local addresses open in chromium and public ones in firefox", async () => {
  const local = await bk(["--session=auto-local", "open", site.url], { cwd: caller, data });
  assert.match(local.out, /engine: chromium/);
  await bk(["--session=auto-local", "close"], { cwd: caller, data });
  const pub = await bk(["--session=auto-public", "open", "https://example.com"], { cwd: caller, data });
  assert.match(pub.out, /engine: firefox/);
  await bk(["--session=auto-public", "close"], { cwd: caller, data });
});
