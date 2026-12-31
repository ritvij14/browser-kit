import { accessSync, constants, existsSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";

// Agent name passed with --agent, and the program that agent runs as.
export const AGENTS: Record<string, string> = { pi: "pi", claude: "claude" };

function onPath(program: string, pathEnv: string): boolean {
  return pathEnv.split(delimiter).some((dir) => {
    const file = join(dir, program);
    try {
      accessSync(file, constants.X_OK);
      return statSync(file).isFile();
    } catch {
      return false;
    }
  });
}

// --agent is only a label the caller types, so this cannot prove who is calling.
// It stops typos, and stops a removed agent's saved logins from being reused.
export function checkAgent(name: string, pathEnv: string, profilesRoot: string): string | undefined {
  const profiles = join(profilesRoot, name);
  const hint = existsSync(profiles) ? ` Its saved profiles are in ${profiles}; delete that folder if the agent is gone for good.` : "";
  const program = AGENTS[name];
  if (!program) return `--agent must be one of: ${Object.keys(AGENTS).join(", ")}.${hint}`;
  if (!onPath(program, pathEnv)) return `--agent=${name} refused: ${program} is not installed (not found on PATH).${hint}`;
  return undefined;
}
