import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const KIT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

export type Versions = { playwright: string; camoufox: string; python: string };

export type RuntimeSet = {
  id: string;
  dir: string;
  cliJs: string;
  browsersPath: string;
  python: string;
  camoufoxHome: string;
  installedFile: string;
};

export function readVersions(): Versions {
  return JSON.parse(readFileSync(join(KIT_DIR, "versions.json"), "utf8"));
}

export function kitHome(): string {
  return process.env.BROWSER_KIT_HOME || join(homedir(), ".browser-kit");
}

export function setIdFor(v: Versions): string {
  return `pw${v.playwright}-cf${v.camoufox}`;
}

export function runtimeSet(dir: string): RuntimeSet {
  return {
    id: dir.split("/").pop() as string,
    dir,
    cliJs: join(dir, "node", "node_modules", "playwright", "cli.js"),
    browsersPath: join(dir, "pw-browsers"),
    python: join(dir, "venv", "bin", "python"),
    camoufoxHome: join(dir, "camoufox-home"),
    installedFile: join(dir, "installed.json"),
  };
}

export function runtimeDir(): string {
  return join(kitHome(), "runtime");
}

// An installed set is only usable once installed.json exists; it is written last.
export function currentSet(): RuntimeSet | null {
  const link = join(runtimeDir(), "current");
  if (!existsSync(link)) return null;
  const set = runtimeSet(realpathSync(link));
  return existsSync(set.installedFile) ? set : null;
}

// Sessions, output, logs and profiles. Separate from the runtime so tests can
// use the real browsers with a throwaway data folder.
export function dataHome(): string {
  return process.env.BROWSER_KIT_DATA || kitHome();
}

export function stateDir(): string {
  return join(dataHome(), "state");
}

export function outputDir(): string {
  return join(dataHome(), "output");
}

export function logsDir(): string {
  return join(dataHome(), "logs");
}

export function profilesDir(): string {
  return join(dataHome(), "profiles");
}
