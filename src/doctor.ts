import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ENGINES, cliEnv, stateHome, writeEngineConfig } from "./config.ts";
import { currentSet, outputDir, stateDir } from "./paths.ts";
import { run } from "./run.ts";

export async function doctor(): Promise<number> {
  const set = currentSet();
  if (!set) {
    for (const engine of ENGINES) console.log(`${engine.padEnd(9)} missing (run: browser-kit install)`);
    return 1;
  }
  mkdirSync(stateHome(), { recursive: true });
  const env = cliEnv(set);
  let failures = 0;
  for (const engine of ENGINES) {
    const session = `doctor-${engine}-${process.pid}`;
    const configFile = join(stateDir(), "doctor", `${engine}.json`);
    let line = "ok";
    try {
      await writeEngineConfig(set, engine, configFile, { output: join(outputDir(), "doctor") });
      const opened = await run(
        "node",
        [set.cliJs, "cli", `-s=${session}`, `--config=${configFile}`, "open", "about:blank"],
        { env, cwd: stateDir(), timeoutMs: 120_000 },
      );
      if (opened.code !== 0 || !/opened with pid/.test(opened.stdout)) {
        line = `failed: ${(opened.stdout + opened.stderr).replace(/\s+/g, " ").slice(0, 200)}`;
      }
    } catch (e) {
      line = `failed: ${String((e as Error).message).replace(/\s+/g, " ").slice(0, 200)}`;
    } finally {
      await run("node", [set.cliJs, "cli", `-s=${session}`, "close"], { env, cwd: stateDir(), timeoutMs: 30_000 });
    }
    if (line !== "ok") failures++;
    console.log(`${engine.padEnd(9)} ${line}`);
  }
  const installed = JSON.parse(readFileSync(set.installedFile, "utf8"));
  console.log(`runtime   ${set.id} (playwright ${installed.playwright}, camoufox ${installed.camoufox}, python ${installed.python})`);
  return failures ? 1 : 0;
}
