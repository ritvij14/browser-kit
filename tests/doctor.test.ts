import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BIN = new URL("../bin/browser-kit", import.meta.url).pathname;

test("doctor fails and names every engine as missing when nothing is installed", () => {
  const home = mkdtempSync(join(tmpdir(), "bk-test-"));
  try {
    const r = spawnSync(BIN, ["doctor"], {
      env: { ...process.env, BROWSER_KIT_HOME: home },
      encoding: "utf8",
    });
    assert.notEqual(r.status, 0);
    for (const engine of ["chromium", "firefox", "webkit", "camoufox"]) {
      assert.match(r.stdout, new RegExp(`^${engine}\\s+missing`, "m"));
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
