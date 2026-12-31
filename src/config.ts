import { mkdirSync, writeFileSync } from "node:fs";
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

export type EngineOptions = { output: string; headed?: boolean; userDataDir?: string };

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
    launchOptions = await camoufoxLaunchOptions(set);
  }
  launchOptions.headless = !opts.headed;
  const browser: Record<string, unknown> = opts.userDataDir
    ? { browserName, isolated: false, userDataDir: opts.userDataDir, launchOptions }
    : { browserName, isolated: true, launchOptions };
  const config = { browser, outputDir: opts.output };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(config, null, 1));
}
