import { existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { kitHome, readVersions, runtimeDir, runtimeSet, setIdFor } from "./paths.ts";
import type { Versions } from "./paths.ts";
import { run, tail } from "./run.ts";

async function findPython(version: string): Promise<string> {
  const candidates = [
    `python${version}`,
    `/opt/homebrew/opt/python@${version}/bin/python${version}`,
    `/usr/local/opt/python@${version}/bin/python${version}`,
  ];
  for (const candidate of candidates) {
    const r = await run(candidate, ["--version"]);
    if (r.code === 0 && (r.stdout + r.stderr).includes(`Python ${version}.`)) return candidate;
  }
  throw new Error(`Python ${version} not found. Camoufox's fingerprint generator fails on newer Python.`);
}

async function step(title: string, cmd: string, args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  process.stderr.write(`- ${title}\n`);
  const r = await run(cmd, args, { env, timeoutMs: 30 * 60_000 });
  if (r.code !== 0) throw new Error(`${title} failed:\n${tail(r.stdout + r.stderr)}`);
}

export async function installSet(v: Versions, force = false): Promise<string> {
  const set = runtimeSet(join(runtimeDir(), setIdFor(v)));
  if (existsSync(set.installedFile) && !force) {
    process.stderr.write(`- ${set.id} already installed\n`);
    return set.dir;
  }
  rmSync(set.dir, { recursive: true, force: true });
  mkdirSync(set.camoufoxHome, { recursive: true });
  const cache = join(kitHome(), "cache");
  const base = { PATH: process.env.PATH, HOME: set.camoufoxHome };

  await step(`npm playwright@${v.playwright}`, "npm", [
    "install", "--prefix", join(set.dir, "node"), "--no-save", "--ignore-scripts",
    "--no-audit", "--no-fund", `playwright@${v.playwright}`,
  ], { ...base, npm_config_cache: join(cache, "npm") });

  await step("chromium, firefox, webkit", "node", [set.cliJs, "install", "--no-shell", "chromium", "firefox", "webkit"],
    { ...base, PLAYWRIGHT_BROWSERS_PATH: set.browsersPath });

  const python = await findPython(v.python);
  await step(`python ${v.python} venv`, python, ["-m", "venv", join(set.dir, "venv")], base);
  await step(`camoufox==${v.camoufox}`, set.python, [
    "-m", "pip", "install", "-q", "--upgrade", "pip>=26.2.2", "certifi>=2026.10.18", `camoufox==${v.camoufox}`,
  ], { ...base, PIP_CACHE_DIR: join(cache, "pip") });
  await step("camoufox browser", set.python, ["-m", "camoufox", "fetch"], base);

  // Camoufox drives its browser through Python Playwright; the CLI uses npm
  // Playwright. They must be the same version or the CLI cannot start Camoufox.
  const pin = await run(set.python, ["-c", "import importlib.metadata as m; print(m.version('playwright'))"], { env: base });
  const pyPlaywright = pin.stdout.trim();
  if (pyPlaywright !== v.playwright) {
    throw new Error(`camoufox ${v.camoufox} uses Playwright ${pyPlaywright}, versions.json pins ${v.playwright}`);
  }

  writeFileSync(set.installedFile, JSON.stringify({ ...v, installedAt: new Date().toISOString() }, null, 1));
  return set.dir;
}

export function activate(setDir: string): void {
  const link = join(runtimeDir(), "current");
  const tmp = `${link}.tmp-${process.pid}`;
  symlinkSync(setDir.split("/").pop() as string, tmp);
  renameSync(tmp, link);
}

export async function install(args: string[]): Promise<number> {
  try {
    const dir = await installSet(readVersions(), args.includes("--force"));
    activate(dir);
    process.stderr.write(`- active: ${dir}\n`);
    return 0;
  } catch (e) {
    process.stderr.write(`${(e as Error).message}\n`);
    return 1;
  }
}
