import { doctor } from "./doctor.ts";
import { commandHelp, commandsJson, docs, ownOptionsText } from "./help.ts";
import { install } from "./install.ts";
import { wrap } from "./wrap.ts";

const USAGE = `browser-kit: headless browsers for agents (Playwright CLI, pinned)

Setup
  browser-kit install [--force]     install the pinned browsers and Camoufox
  browser-kit doctor                open each engine headless and report

Browsing (Playwright CLI commands, with managed safety defaults)
  browser-kit [options] open [url]
  browser-kit [options] <command> [args]

Finding commands
  browser-kit commands --json       every command with its arguments, in one call
  browser-kit <command> --help      details for one command
  browser-kit docs [topic]          reference guides for the installed version

Options
${ownOptionsText()}
`;

const argv = process.argv.slice(2);
const wantsHelp = argv.includes("--help") || argv.includes("-h");
const VALUE_FLAGS = new Set(["--engine", "--agent", "--profile", "--session", "-s"]);
const command = argv.find((a, i) => !a.startsWith("-") && !VALUE_FLAGS.has(argv[i - 1]));
let code: number;
if (command === "install") code = await install(argv.slice(1));
else if (command === "doctor") code = await doctor();
else if (command === "commands") code = commandsJson();
else if (command === "docs") code = docs(argv[argv.indexOf("docs") + 1]);
else if (!command) {
  process.stdout.write(USAGE);
  code = wantsHelp || argv.length === 0 ? 0 : 2;
} else if (wantsHelp) code = commandHelp(command);
else code = await wrap(argv);
process.exit(code);
