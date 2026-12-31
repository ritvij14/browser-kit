import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { logsDir } from "./paths.ts";

// Commands whose value argument is user-typed text (possibly a password or token).
const TEXT_VALUE_COMMANDS: Record<string, number> = {
  fill: 1,
  type: 0,
  "cookie-set": 1,
  "localstorage-set": 1,
  "sessionstorage-set": 1,
  "dialog-accept": 0,
};

// The index counts positional arguments only, so flags like --raw never shift it.
export function maskArgs(command: string, args: string[]): string[] {
  const index = TEXT_VALUE_COMMANDS[command];
  if (index === undefined) return args;
  let position = -1;
  return args.map((a) => {
    if (a.startsWith("-")) return a;
    position++;
    return position === index ? `<${a.length} chars>` : a;
  });
}

export type LogEntry = {
  ts: string;
  agent: string;
  session: string;
  engine?: string;
  command: string;
  args: string[];
  exit: number;
  ms: number;
};

export function logCommand(entry: LogEntry): void {
  mkdirSync(logsDir(), { recursive: true });
  appendFileSync(join(logsDir(), `${entry.ts.slice(0, 10)}.jsonl`), `${JSON.stringify(entry)}\n`);
}
