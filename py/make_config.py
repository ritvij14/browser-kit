"""Print Playwright launchOptions for a Camoufox browser as JSON on stdout.

Run with HOME pointing at the runtime set's camoufox-home, so Camoufox finds
the browser and fingerprint model it fetched there.
"""

import argparse
import json

from camoufox.utils import launch_options

parser = argparse.ArgumentParser()
parser.add_argument("--state-home", required=True)
parser.add_argument("--tmpdir", required=True)
args = parser.parse_args()

options = launch_options(headless=True, os="macos", i_know_what_im_doing=True)

# launch_options copies the whole host environment into "env". Keep only the
# Camoufox settings so host values (which can include secrets) never reach a
# config file. Playwright replaces the browser's environment with this dict,
# so HOME and TMPDIR must be set explicitly.
env = {k: v for k, v in (options.get("env") or {}).items() if k.startswith("CAMOU_")}
env["HOME"] = args.state_home
env["TMPDIR"] = args.tmpdir

print(json.dumps({
    "executablePath": options["executable_path"],
    "headless": True,
    "args": options.get("args") or [],
    "env": env,
    "firefoxUserPrefs": options.get("firefox_user_prefs") or {},
}))
