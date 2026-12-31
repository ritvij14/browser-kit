import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkAgent } from "../src/agents.ts";
import { bk, tempData } from "./helpers.ts";

function fakeBin(names: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "bk-bin-"));
  for (const n of names) {
    writeFileSync(join(dir, n), "#!/bin/sh\n");
    chmodSync(join(dir, n), 0o755);
  }
  return dir;
}

test("a known agent whose program is installed is accepted", () => {
  const bin = fakeBin(["pi", "claude"]);
  assert.equal(checkAgent("pi", bin, "/nowhere"), undefined);
  assert.equal(checkAgent("claude", `/missing:${bin}`, "/nowhere"), undefined);
  rmSync(bin, { recursive: true, force: true });
});

test("a known agent whose program is gone is refused, naming its saved profiles", () => {
  const bin = fakeBin(["claude"]);
  const profiles = mkdtempSync(join(tmpdir(), "bk-profiles-"));
  mkdirSync(join(profiles, "pi", "work"), { recursive: true });
  const err = checkAgent("pi", bin, profiles);
  assert.match(err ?? "", /pi is not installed/);
  assert.ok(err?.includes(join(profiles, "pi")), `names the profile folder: ${err}`);
  assert.doesNotMatch(checkAgent("pi", bin, "/nowhere") ?? "", /profiles/, "no profile hint when there are none");
  rmSync(bin, { recursive: true, force: true });
  rmSync(profiles, { recursive: true, force: true });
});

test("an unknown agent name is refused with the allowed names", async () => {
  assert.match(checkAgent("codex", "/usr/bin", "/nowhere") ?? "", /must be one of: pi, claude/);
  const data = tempData();
  const r = await bk(["--agent=codex", "--session=x", "snapshot"], { cwd: tmpdir(), data });
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /must be one of: pi, claude/);
  rmSync(data, { recursive: true, force: true });
});
