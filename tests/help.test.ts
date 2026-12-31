import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { bk } from "./helpers.ts";

// The contract: these are never offered to agents.
const REFUSED = ["show", "install", "install-browser", "attach", "kill-all", "close-all", "tray"];
const opts = { cwd: tmpdir(), data: join(tmpdir(), "bk-help-unused") };

function installedCommands(): string[] {
  const runtime = realpathSync(join(homedir(), ".browser-kit", "runtime", "current"));
  const help = JSON.parse(readFileSync(join(runtime, "node/node_modules/playwright-core/lib/tools/cli-client/help.json"), "utf8"));
  return Object.keys(help.commands);
}

test("commands --json lists every installed command except the refused ones, each with a summary", async () => {
  const r = await bk(["commands", "--json"], { ...opts, stdoutOnly: true });
  assert.equal(r.code, 0, r.err);
  const listed = JSON.parse(r.out).commands as { name: string; summary: string }[];
  const expected = installedCommands().filter((c) => !REFUSED.includes(c)).sort();
  assert.deepEqual(listed.map((c) => c.name).sort(), expected);
  for (const c of listed) assert.ok(c.summary.length > 5, `${c.name} has a summary`);
});

test("per-command help speaks browser-kit and hides flags browser-kit refuses", async () => {
  const click = await bk(["click", "--help"], opts);
  assert.equal(click.code, 0);
  assert.match(click.out, /browser-kit click <target>/);
  const open = await bk(["open", "--help"], opts);
  assert.doesNotMatch(open.out, /playwright-cli|--config|--browser\b|--extension/);
  assert.match(open.out, /--engine/);
  const show = await bk(["show", "--help"], opts);
  assert.notEqual(show.code, 0);
  assert.match(show.out, /refused/);
});

test("docs lists topics and prints the installed reference for one", async () => {
  const list = await bk(["docs"], opts);
  assert.match(list.out, /storage-state/);
  const doc = await bk(["docs", "storage-state"], opts);
  assert.equal(doc.code, 0);
  assert.match(doc.out, /browser-kit state-save/);
  assert.doesNotMatch(doc.out, /playwright-cli /);
  const missing = await bk(["docs", "no-such-topic"], opts);
  assert.notEqual(missing.code, 0);
});
