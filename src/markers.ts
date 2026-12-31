import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, resolve } from "node:path";

// Commands whose output carries no page-controlled text.
export const UNMARKED_COMMANDS = new Set(["close", "list", "delete-data"]);

// Matched against the plain copy built by `skeleton`, so separators may vary.
const MARKER_WORD = /(end[^a-z0-9]{0,5})?untrusted[^a-z0-9]{0,5}web[^a-z0-9]{0,5}content/g;
// Non-Latin letters that look like the Latin letters of the marker word.
const LOOK_ALIKES: Record<string, string> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ѕ": "s",
  "ԁ": "d", "ԝ": "w", "ь": "b", "т": "t", "г": "r", "п": "n", "ս": "u", "ո": "n",
  "α": "a", "ε": "e", "ο": "o", "ρ": "p", "τ": "t", "υ": "u", "ν": "v", "ω": "w", "ι": "i", "ϲ": "c",
};
const OUR_MARKER_LINE = /^<<<(end-)?untrusted-web-content id=[0-9a-f]+>>>\n?/gm;
const TEXT_FILES = new Set([".yml", ".yaml", ".md", ".log", ".txt"]);

// Page text that imitates a marker is rewritten, so only browser-kit can open
// or close a section.
export function defuse(text: string): string {
  const { plain, from } = skeleton(text);
  const spans = [...plain.matchAll(MARKER_WORD)].map((m) => {
    const last = from[m.index + m[0].length - 1];
    return [from[m.index], last + String.fromCodePoint(text.codePointAt(last)!).length];
  });
  let out = text;
  for (const [start, end] of spans.reverse()) out = out.slice(0, start) + "[marker-text-removed]" + out.slice(end);
  return out;
}

// A lowercase copy without invisible characters or accent marks, with
// fullwidth and look-alike letters turned into plain ones. `from[i]` is the
// index in `text` that produced `plain[i]`.
function skeleton(text: string): { plain: string; from: number[] } {
  let plain = "";
  const from: number[] = [];
  let i = 0;
  for (const ch of text) {
    for (const c of ch.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toLowerCase()) {
      plain += LOOK_ALIKES[c] ?? c;
      from.push(i);
    }
    i += ch.length;
  }
  return { plain, from };
}

export function markUntrusted(text: string): string {
  const id = randomBytes(8).toString("hex");
  const body = defuse(text).replace(/\n?$/, "\n");
  return `<<<untrusted-web-content id=${id}>>>\n${body}<<<end-untrusted-web-content id=${id}>>>\n`;
}

// The CLI prints file paths relative to its own working folder (our state
// folder), which means nothing to the caller. Make them absolute, both inside
// markdown links and bare ("New console entries: ../output/..."). Bare paths
// change only when they point into `outputDir`, so page text stays as written.
export function absoluteLinks(stdout: string, cliCwd: string, outputDir: string): string {
  return stdout
    .replace(/\]\(([^)\s]+)\)/g, (whole, target: string) => {
      if (isAbsolute(target) || /^[a-z]+:/i.test(target)) return whole;
      return `](${resolve(cliCwd, target)})`;
    })
    .replace(/(^|\s)(\.\.?\/[^\s)#]+)/gm, (whole, lead: string, target: string) => {
      const abs = resolve(cliCwd, target);
      return abs.startsWith(outputDir + "/") ? lead + abs : whole;
    });
}

// Snapshot, console and network files the CLI saves can be read directly by an
// agent, so they get the same markers. A file the CLI appends to later (console
// logs) is re-marked as a whole each time it is linked.
export function markLinkedFiles(stdout: string, insideDir: string): void {
  markFiles([...stdout.matchAll(/(?:\]\(|^|\s)(\/[^)\s#]+)/gm)].map((m) => m[1]), insideDir);
}

export function markFiles(files: string[], insideDir: string): void {
  for (const file of files) {
    if (!file.startsWith(insideDir + "/") || !TEXT_FILES.has(extname(file)) || !existsSync(file)) continue;
    const raw = readFileSync(file, "utf8").replace(OUR_MARKER_LINE, "");
    writeFileSync(file, markUntrusted(raw));
  }
}

// --json output stays one valid JSON object with the CLI's own keys, so scripts
// keep working; the markers become its first and last keys. Relative "file"
// paths are made absolute and collected into `files`.
export function markJson(text: string, cliCwd: string, files: string[] = []): string {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return markUntrusted(text); }
  const clean = (v: unknown, key?: string): unknown => {
    if (typeof v === "string") {
      if (key === "file" && !/^[a-z]+:/i.test(v)) {
        const abs = isAbsolute(v) ? v : resolve(cliCwd, v);
        files.push(abs);
        return defuse(abs);
      }
      return defuse(v);
    }
    if (Array.isArray(v)) return v.map((item) => clean(item));
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v).map(([k, item]) => [defuse(k), clean(item, k)]));
    }
    return v;
  };
  const body = clean(value);
  const fields = body && typeof body === "object" && !Array.isArray(body) ? body : { result: body };
  const id = randomBytes(8).toString("hex");
  return JSON.stringify({
    untrusted_web_content: `<<<untrusted-web-content id=${id}>>>`,
    ...fields,
    end_untrusted_web_content: `<<<end-untrusted-web-content id=${id}>>>`,
  }, null, 2) + "\n";
}
