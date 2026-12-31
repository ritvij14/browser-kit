import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, resolve } from "node:path";

// Commands whose output carries no page-controlled text.
export const UNMARKED_COMMANDS = new Set(["close", "list", "delete-data"]);

const MARKER_WORD = /(end-)?untrusted-web-content/gi;
const OUR_MARKER_LINE = /^<<<(end-)?untrusted-web-content id=[0-9a-f]+>>>\n?/gm;
const TEXT_FILES = new Set([".yml", ".yaml", ".md", ".log", ".txt"]);

// Page text that imitates a marker is rewritten, so only browser-kit can open
// or close a section.
export function defuse(text: string): string {
  return text.replace(MARKER_WORD, "[marker-text-removed]");
}

export function markUntrusted(text: string): string {
  const id = randomBytes(8).toString("hex");
  const body = defuse(text).replace(/\n?$/, "\n");
  return `<<<untrusted-web-content id=${id}>>>\n${body}<<<end-untrusted-web-content id=${id}>>>\n`;
}

// The CLI prints file links relative to its own working folder (our state
// folder), which means nothing to the caller. Make them absolute.
export function absoluteLinks(stdout: string, cliCwd: string): string {
  return stdout.replace(/\]\(([^)\s]+)\)/g, (whole, target: string) => {
    if (isAbsolute(target) || /^[a-z]+:/i.test(target)) return whole;
    return `](${resolve(cliCwd, target)})`;
  });
}

// Snapshot, console and network files the CLI saves can be read directly by an
// agent, so they get the same markers. A file the CLI appends to later (console
// logs) is re-marked as a whole each time it is linked.
export function markLinkedFiles(stdout: string, insideDir: string): void {
  markFiles([...stdout.matchAll(/\]\((\/[^)\s#]+)(#[^)]*)?\)/g)].map((m) => m[1]), insideDir);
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
