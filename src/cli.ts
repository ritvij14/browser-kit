import { doctor } from "./doctor.ts";
import { install } from "./install.ts";

const USAGE = `browser-kit: headless browsers for agents (Playwright CLI, pinned)

Setup
  browser-kit install [--force]     install the pinned browsers and Camoufox
  browser-kit doctor                open each engine headless and report
`;

const argv = process.argv.slice(2);
const wantsHelp = argv.includes("--help") || argv.includes("-h");
const command = argv.find((a) => !a.startsWith("-"));
let code: number;
if (command === "install") code = await install(argv.slice(1));
else if (command === "doctor") code = await doctor();
else {
  process.stdout.write(USAGE);
  code = wantsHelp || argv.length === 0 ? 0 : 2;
}
process.exit(code);
