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
  for (const m of stdout.matchAll(/\]\((\/[^)\s#]+)(#[^)]*)?\)/g)) {
    const file = m[1];
    if (!file.startsWith(insideDir + "/") || !TEXT_FILES.has(extname(file)) || !existsSync(file)) continue;
    const raw = readFileSync(file, "utf8").replace(OUR_MARKER_LINE, "");
    writeFileSync(file, markUntrusted(raw));
  }
}
