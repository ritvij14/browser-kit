import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { KIT_DIR, stateDir } from "./paths.ts";
import type { RuntimeSet } from "./paths.ts";
import { run, tail } from "./run.ts";

export const ENGINES = ["chromium", "firefox", "webkit", "camoufox"] as const;
export type Engine = (typeof ENGINES)[number];

export function stateHome(): string {
  return join(stateDir(), "home");
}

export function stateTmp(): string {
  return join(stateDir(), "tmp");
}

// The Playwright CLI reads ~/.playwright/cli.config.json and PLAYWRIGHT_MCP_*
// variables. A fixed HOME under our state folder and a minimal environment keep
// both under our control.
export function cliEnv(set: RuntimeSet): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: stateHome(),
    TMPDIR: process.env.TMPDIR,
    PLAYWRIGHT_BROWSERS_PATH: set.browsersPath,
  };
}

// A saved profile keeps one identity so sites that remember a login see the same
// device. The identity is tied to the Camoufox version: after an update the old
// one would claim the wrong Firefox version, so a new one is generated.
async function camoufoxIdentity(set: RuntimeSet, identityFile?: string): Promise<Record<string, unknown>> {
  const version = JSON.parse(readFileSync(set.installedFile, "utf8")).camoufox;
  if (identityFile && existsSync(identityFile)) {
    const saved = JSON.parse(readFileSync(identityFile, "utf8"));
    if (saved.camoufox === version) return saved.launchOptions;
  }
  const launchOptions = await camoufoxLaunchOptions(set);
  if (identityFile) {
    mkdirSync(dirname(identityFile), { recursive: true });
    writeFileSync(identityFile, JSON.stringify({ camoufox: version, launchOptions }), { mode: 0o600 });
  }
  return launchOptions;
}

async function camoufoxLaunchOptions(set: RuntimeSet): Promise<Record<string, unknown>> {
  mkdirSync(stateTmp(), { recursive: true });
  const r = await run(
    set.python,
    [join(KIT_DIR, "py", "make_config.py"), "--state-home", stateHome(), "--tmpdir", stateTmp()],
    { env: { PATH: process.env.PATH, HOME: set.camoufoxHome } },
  );
  if (r.code !== 0) throw new Error(`camoufox config failed:\n${tail(r.stderr)}`);
  return JSON.parse(r.stdout);
}

export type EngineOptions = { output: string; headed?: boolean; userDataDir?: string; identityFile?: string };

export async function writeEngineConfig(
  set: RuntimeSet,
  engine: Engine,
  file: string,
  opts: EngineOptions,
): Promise<void> {
  let browserName: string = engine;
  let launchOptions: Record<string, unknown> = {};
  if (engine === "chromium") launchOptions = { channel: "chromium" };
  if (engine === "camoufox") {
    browserName = "firefox";
    launchOptions = await camoufoxIdentity(set, opts.identityFile);
  }
  launchOptions.headless = !opts.headed;
  const browser: Record<string, unknown> = opts.userDataDir
    ? { browserName, isolated: false, userDataDir: opts.userDataDir, launchOptions }
    : { browserName, isolated: true, launchOptions };
  const config = { browser, outputDir: opts.output };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(config, null, 1));
}
