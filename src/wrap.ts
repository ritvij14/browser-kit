import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { checkAgent } from "./agents.ts";
import { ENGINES, cliEnv, stateHome, writeEngineConfig } from "./config.ts";
import type { Engine } from "./config.ts";
import { logCommand, maskArgs } from "./log.ts";
import { UNMARKED_COMMANDS, absoluteLinks, markFiles, markJson, markLinkedFiles, markUntrusted } from "./markers.ts";
import { currentSet, outputDir, profilesDir, stateDir } from "./paths.ts";
import { run } from "./run.ts";

export const REFUSED_COMMANDS: Record<string, string> = {
  show: "the dashboard opens a visible window and a local web server",
  install: "browsers are pinned; use `browser-kit install`",
  "install-browser": "browsers are pinned; use `browser-kit install`",
  attach: "attaching to other browsers is not enabled",
  "kill-all": "it kills every agent's browsers; close your own session with `close`",
  "close-all": "it closes every agent's sessions; close your own session with `close`",
  tray: "it starts a visible menu-bar app",
};

// Flags that would let a caller replace the managed config or browser.
export const REFUSED_FLAGS: Record<string, string> = {
  "--config": "browser-kit always uses its own config",
  "--browser": "use --engine",
  "--raw": "its output carries no untrusted-content markers; use --json",
  "--persistent": "use --profile with --agent",
  "--extension": "attaching to other browsers is not enabled",
  "--cdp": "attaching to other browsers is not enabled",
  "--endpoint": "attaching to other browsers is not enabled",
};

const FILE_POSITIONAL_COMMANDS = new Set(["upload", "state-load", "state-save"]);
const NAME = /^[a-z0-9][a-z0-9-]{0,40}$/;

type Own = { engine?: string; agent?: string; profile?: string; session?: string; headed: boolean };
type SessionMeta = { engine: Engine; agent: string; profile?: string };

class Refusal extends Error {}

function parse(argv: string[]): { own: Own; rest: string[] } {
  const own: Own = { headed: false };
  const rest: string[] = [];
  const keys: Record<string, keyof Own> = { "--engine": "engine", "--agent": "agent", "--profile": "profile", "--session": "session", "-s": "session" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--headed") { own.headed = true; continue; }
    const [flag, inline] = a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
    const key = keys[flag];
    if (key) {
      const value = inline ?? argv[++i];
      if (value === undefined) throw new Refusal(`${flag} needs a value`);
      (own as Record<string, unknown>)[key] = value;
      continue;
    }
    if (REFUSED_FLAGS[flag]) throw new Refusal(`${flag} refused: ${REFUSED_FLAGS[flag]}`);
    rest.push(a);
  }
  return { own, rest };
}

function absolutise(rest: string[], command: string, cwd: string): string[] {
  const abs = (p: string) => (isAbsolute(p) ? p : resolve(cwd, p));
  const out: string[] = [];
  let afterCommand = false;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith("--filename=")) out.push(`--filename=${abs(a.slice(11))}`);
    else if (a === "--filename" && rest[i + 1] !== undefined) out.push(a, abs(rest[++i]));
    else if (afterCommand && FILE_POSITIONAL_COMMANDS.has(command) && !a.startsWith("-")) out.push(abs(a));
    else out.push(a);
    if (a === command) afterCommand = true;
  }
  return out;
}

function filenameArg(args: string[]): string | undefined {
  const i = args.findIndex((a) => a === "--filename" || a.startsWith("--filename="));
  if (i === -1) return undefined;
  return args[i] === "--filename" ? args[i + 1] : args[i].slice("--filename=".length);
}

export function autoEngine(url: string | undefined): Engine {
  if (!url) return "chromium";
  let host = "";
  try { host = new URL(url).hostname; } catch { return "chromium"; }
  const local = host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")
    || host === "[::1]" || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === "0.0.0.0";
  return local ? "chromium" : "firefox";
}

function metaFile(id: string): string {
  return join(stateDir(), "sessions", id, "session.json");
}

export async function wrap(argv: string[]): Promise<number> {
  const started = Date.now();
  let parsed;
  try { parsed = parse(argv); } catch (e) {
    if (e instanceof Refusal) { process.stderr.write(`browser-kit: ${e.message}\n`); return 2; }
    throw e;
  }
  const { own, rest } = parsed;
  const command = rest.find((a) => !a.startsWith("-")) ?? "";
  if (REFUSED_COMMANDS[command]) {
    process.stderr.write(`browser-kit: ${command} refused: ${REFUSED_COMMANDS[command]}\n`);
    return 2;
  }
  const agent = own.agent ?? "shared";
  const session = own.session ?? "default";
  for (const [label, value] of [["--agent", agent], ["--session", session], ["--profile", own.profile]] as const) {
    if (value !== undefined && !NAME.test(value)) {
      process.stderr.write(`browser-kit: ${label} must match ${NAME}\n`);
      return 2;
    }
  }
  if (own.agent) {
    const problem = checkAgent(own.agent, process.env.PATH ?? "", profilesDir());
    if (problem) { process.stderr.write(`browser-kit: ${problem}\n`); return 2; }
  }
  if (own.profile && agent === "shared") {
    process.stderr.write("browser-kit: --profile needs --agent (pi or claude), so agents never share logins\n");
    return 2;
  }
  if (own.engine && !(ENGINES as readonly string[]).includes(own.engine)) {
    process.stderr.write(`browser-kit: --engine must be one of ${ENGINES.join(", ")}\n`);
    return 2;
  }

  const set = currentSet();
  if (!set) { process.stderr.write("browser-kit: not installed (run: browser-kit install)\n"); return 1; }
  const id = `${agent}-${session}`;
  const env = cliEnv(set);
  mkdirSync(stateHome(), { recursive: true });

  const cliArgs = [set.cliJs, "cli", `-s=${id}`];
  let banner = "";
  let engine: Engine | undefined;
  if (command === "open") {
    const url = rest[rest.indexOf(command) + 1];
    engine = (own.engine as Engine | undefined) ?? autoEngine(url && !url.startsWith("-") ? url : undefined);
    const meta: SessionMeta = { engine, agent, profile: own.profile };
    const configFile = join(stateDir(), "sessions", id, "config.json");
    const profileDir = own.profile ? join(profilesDir(), agent, own.profile) : undefined;
    await writeEngineConfig(set, engine, configFile, {
      output: join(outputDir(), id),
      headed: own.headed,
      userDataDir: profileDir && join(profileDir, engine),
      identityFile: profileDir && join(profileDir, "camoufox-identity.json"),
    });
    writeFileSync(metaFile(id), JSON.stringify(meta));
    cliArgs.push(`--config=${configFile}`);
    banner = `### browser-kit\n- engine: ${engine}\n- session: ${id}${own.profile ? `\n- profile: ${own.profile}` : ""}\n`;
  } else if (existsSync(metaFile(id))) {
    engine = (JSON.parse(readFileSync(metaFile(id), "utf8")) as SessionMeta).engine;
  }
  const passed = absolutise(rest, command, process.cwd());
  cliArgs.push(...passed);

  // cwd is our state folder so the CLI never resolves anything inside the caller's project.
  const r = await run("node", cliArgs, { env, cwd: stateDir() });
  const failed = r.code !== 0 || /^### Error/m.test(r.stdout);
  const machine = rest.includes("--json");
  let stdout = r.stdout;
  const marked = stdout.trim() !== "" && !UNMARKED_COMMANDS.has(command);
  if (machine) {
    const files: string[] = [];
    if (marked) stdout = markJson(stdout, stateDir(), files);
    markFiles(files, outputDir());
  } else {
    stdout = absoluteLinks(stdout, stateDir(), outputDir());
    markLinkedFiles(stdout, outputDir());
    if (marked) stdout = markUntrusted(stdout);
  }
  // A file the caller named with --filename lies outside our output folder, so
  // it is marked only when this command just wrote it.
  const named = filenameArg(passed);
  if (!failed && marked && named && existsSync(named) && statSync(named).mtimeMs >= started) markFiles([named], dirname(named));
  process.stdout.write((machine ? "" : banner) + stdout);
  process.stderr.write((machine ? banner : "") + r.stderr);

  if (command === "close" && !failed) {
    const meta = existsSync(metaFile(id)) ? (JSON.parse(readFileSync(metaFile(id), "utf8")) as SessionMeta) : undefined;
    if (!meta?.profile) rmSync(join(stateDir(), "sessions", id), { recursive: true, force: true });
  }
  const args = rest.filter((a) => a !== command);
  logCommand({
    ts: new Date().toISOString(), agent, session: id, engine, command,
    args: maskArgs(command, args), exit: failed ? 1 : 0, ms: Date.now() - started,
  });
  return failed ? 1 : 0;
}
