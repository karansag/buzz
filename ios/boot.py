#!/usr/bin/env python3
"""Start one simulator, wait until the machine is calm, and print its id.

Right after a start the machine has so much to do that a UI test can hang for
40 seconds and fail. The load goes to the log, so the limits can be checked.
"""

import json
import os
import re
import subprocess
import sys
import time

CALM = 150  # These machines show 100 to 140 during good tests, 550 after a start.
AT_LEAST, AT_MOST, EVERY = 60, 240, 15  # seconds


def newest(listing: dict, name: str, major: int) -> str:
    """The device of that name with the newest iOS that this Xcode was made for."""
    found = []
    for runtime, devices in listing["devices"].items():
        version = re.search(r"\.iOS-([\d-]+)$", runtime)
        if version:
            number = [int(part) for part in version[1].split("-")]
            found += [(number, d["udid"]) for d in devices if d["name"] == name and number[0] == major]
    if not found:
        sys.exit(f"No {name} with iOS {major}")
    return max(found)[1]


def settle(load=os.getloadavg, now=time.monotonic, sleep=time.sleep) -> str:
    """Wait for a low load, within the limits; say how it ended."""
    began = now()
    while True:
        waited, current = now() - began, load()[0]
        print(f"  {waited:3.0f} s: load {current:.0f}", file=sys.stderr, flush=True)
        if waited >= AT_LEAST and current < CALM:
            return "calm"
        if waited >= AT_MOST:
            return "still busy, the tests start anyway"
        sleep(EVERY)


def simctl(*command: str) -> str:
    return subprocess.run(["xcrun", "simctl", *command], check=True, timeout=600, stdout=subprocess.PIPE, text=True).stdout


def main(name: str) -> None:
    sdk = subprocess.check_output(["xcrun", "--sdk", "iphonesimulator", "--show-sdk-version"], text=True)
    device = newest(json.loads(simctl("list", "devices", "available", "--json")), name, int(sdk.split(".")[0]))
    print(f"{name}: load {os.getloadavg()[0]:.0f} before its start", file=sys.stderr, flush=True)
    simctl("shutdown", "all")  # The one before it must not run beside it.
    began = time.monotonic()
    simctl("bootstatus", device, "-b")
    print(f"{name}: started in {time.monotonic() - began:.0f} s", file=sys.stderr, flush=True)
    print(f"{name}: {settle()}", file=sys.stderr, flush=True)
    print(device)


if __name__ == "__main__":
    main(sys.argv[1])
