import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { currentSet } from "./paths.ts";
import type { RuntimeSet } from "./paths.ts";
import { REFUSED_COMMANDS, REFUSED_FLAGS } from "./wrap.ts";

export const OWN_OPTIONS = [
  ["--engine=chromium|firefox|webkit|camoufox", "default: chromium for local addresses, firefox otherwise"],
  ["--agent=pi|claude", "name of the calling agent"],
  ["--session=<name>", "reuse one browser across commands (default: \"default\")"],
  ["--profile=<name>", "keep logins in a saved profile (needs --agent)"],
  ["--headed", "show the window (only when the owner wants to watch)"],
] as const;

export function ownOptionsText(): string {
  return OWN_OPTIONS.map(([flag, text]) => `  ${flag.padEnd(44)}${text}`).join("\n");
}

type HelpJson = { commands: Record<string, { help: string; flags?: Record<string, string>; args?: string[] }> };

function toolsDir(set: RuntimeSet): string {
  return join(set.dir, "node", "node_modules", "playwright-core", "lib", "tools");
}

function helpJson(set: RuntimeSet): HelpJson {
  return JSON.parse(readFileSync(join(toolsDir(set), "cli-client", "help.json"), "utf8"));
}

// Flags the CLI documents but browser-kit replaces (--profile, --headed) or refuses.
const HIDDEN_FLAGS = [...Object.keys(REFUSED_FLAGS), "--profile", "--headed"];

function rename(text: string): string {
  return text.replace(/playwright-cli/g, "browser-kit");
}

function summary(help: string): string {
  return help.split("\n").slice(1).find((l) => l.trim())?.trim() ?? "";
}

function requireSet(): RuntimeSet | null {
  const set = currentSet();
  if (!set) process.stderr.write("browser-kit: not installed (run: browser-kit install)\n");
  return set;
}

export function commandHelp(command: string): number {
  if (REFUSED_COMMANDS[command]) {
    process.stderr.write(`browser-kit: ${command} refused: ${REFUSED_COMMANDS[command]}\n`);
    return 2;
  }
  const set = requireSet();
  if (!set) return 1;
  const entry = helpJson(set).commands[command];
  if (!entry) {
    process.stderr.write(`browser-kit: unknown command ${command} (see: browser-kit commands --json)\n`);
    return 2;
  }
  const lines = rename(entry.help).split("\n").filter((l) => !HIDDEN_FLAGS.some((f) => new RegExp(`^\\s+${f}\\b`).test(l)));
  process.stdout.write(`${lines.join("\n")}\nbrowser-kit options (any command):\n${ownOptionsText()}\n`);
  return 0;
}

export function commandsJson(): number {
  const set = requireSet();
  if (!set) return 1;
  const commands = Object.entries(helpJson(set).commands)
    .filter(([name]) => !REFUSED_COMMANDS[name])
    .map(([name, entry]) => ({
      name,
      summary: summary(entry.help),
      args: entry.args ?? [],
      flags: Object.keys(entry.flags ?? {}).filter((f) => !HIDDEN_FLAGS.includes(`--${f}`)),
    }));
  const options = OWN_OPTIONS.map(([flag, text]) => ({ flag, text }));
  // Compact on purpose: agents read this in one call, and indentation only costs tokens.
  process.stdout.write(`${JSON.stringify({ usage: "browser-kit [options] <command> [args]", options, commands })}\n`);
  return 0;
}

export function docs(topic: string | undefined): number {
  const set = requireSet();
  if (!set) return 1;
  const skillDir = join(toolsDir(set), "skills", "playwright-cli");
  const files: Record<string, string> = { overview: join(skillDir, "SKILL.md") };
  for (const f of readdirSync(join(skillDir, "references"))) {
    if (f.endsWith(".md")) files[basename(f, ".md")] = join(skillDir, "references", f);
  }
  if (!topic) {
    process.stdout.write(`Topics (Microsoft's reference for the installed Playwright CLI):\n${Object.keys(files).map((t) => `  ${t}`).join("\n")}\n\nRead one: browser-kit docs <topic>\n`);
    return 0;
  }
  const file = files[topic];
  if (!file) {
    process.stderr.write(`browser-kit: no docs topic "${topic}" (run: browser-kit docs)\n`);
    return 2;
  }
  const refused = Object.keys(REFUSED_COMMANDS).join(", ");
  process.stdout.write(`> Written for playwright-cli. Under browser-kit these commands are refused: ${refused}. Session and profile flags work as in \`browser-kit --help\`.\n\n${rename(readFileSync(file, "utf8"))}`);
  return 0;
}
