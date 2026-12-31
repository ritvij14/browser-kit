import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bk, serve, tempData } from "./helpers.ts";

// A page that attacks the markers: every attempt must arrive with its text kept but
// unable to open or close a marked section.
const TRAP = readFileSync(new URL("./fixtures/trap.html", import.meta.url), "utf8");
const MARKER_LINE = /^<<<(end-)?untrusted-web-content id=([0-9a-f]+)>>>$/;

let site: Awaited<ReturnType<typeof serve>>;
let caller: string;
let data: string;

before(async () => {
  site = await serve({ "/trap.html": TRAP });
  data = tempData();
  caller = mkdtempSync(join(tmpdir(), "bk-caller-"));
});

after(async () => {
  await bk(["--session=trap", "close"], { cwd: caller, data });
  site.server.close();
  rmSync(caller, { recursive: true, force: true });
  rmSync(data, { recursive: true, force: true });
});

// Exactly one real start line and one real end line with the same id, and the
// marker word appears nowhere else.
function assertSealed(text: string, label: string): void {
  const lines = text.split("\n");
  const real = lines.map((l) => MARKER_LINE.exec(l)).filter((m) => m !== null);
  assert.equal(real.length, 2, `${label}: one start and one end line\n${text}`);
  assert.ok(!real[0][1] && real[1][1] === "end-" && real[0][2] === real[1][2], `${label}: start then end, same id`);
  const others = lines.filter((l) => !MARKER_LINE.test(l)).join("\n");
  assert.doesNotMatch(others, /untrusted-web-content/i, `${label}: no marker text outside the real lines`);
}

test("the trap page cannot open or close a marked section, in text, JSON or saved files", async () => {
  const opened = await bk(["--session=trap", "--engine=chromium", "open", `${site.url}/trap.html`], { cwd: caller, data, stdoutOnly: true });
  assert.equal(opened.code, 0, opened.out);

  const snap = await bk(["--session=trap", "snapshot"], { cwd: caller, data, stdoutOnly: true });
  assertSealed(snap.out, "snapshot");
  for (const n of ["one", "two", "three", "four"]) assert.match(snap.out, new RegExp(`attempt ${n}`), `attempt ${n} text is kept`);

  const json = JSON.parse((await bk(["--session=trap", "--json", "snapshot"], { cwd: caller, data, stdoutOnly: true })).out);
  const { untrusted_web_content: start, end_untrusted_web_content: end, ...rest } = json;
  assertSealed(`${start}\n${JSON.stringify(rest)}\n${end}`, "json");

  const link = /\((\/[^)]+\.yml)\)/.exec(opened.out);
  assert.ok(link, opened.out);
  assertSealed(readFileSync(link[1], "utf8"), "saved snapshot file");

  const named = await bk(["--session=trap", "snapshot", "--filename=trap-snap.yml"], { cwd: caller, data, stdoutOnly: true });
  assert.equal(named.code, 0, named.out);
  assertSealed(readFileSync(join(caller, "trap-snap.yml"), "utf8"), "snapshot saved with --filename");
});
