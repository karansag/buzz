"""Check the built iPhone and iPad app before offering it to App Store Connect."""

import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys


def require(ok, field):
    if not ok:
        raise SystemExit(f"Archive check failed: {field}")


def check(app, build, selection="simple"):
    require(selection in ("simple", "full"), "app selection")
    full = selection == "full"
    folder = "Full" if full else "App"
    info = plistlib.loads((app / "Info.plist").read_bytes())
    project = (Path(__file__).parent / folder / "project.yml").read_text()
    for field, setting in [("CFBundleIdentifier", "PRODUCT_BUNDLE_IDENTIFIER"),
                           ("CFBundleShortVersionString", "MARKETING_VERSION")]:
        match = re.search(rf'(?m)^ +{setting}: +"?([\w.-]+)"? *$', project)
        require(match and info.get(field) == match[1], field)
    if full:
        require(info.get("CFBundleIdentifier") == "org.karansag.buzz.full", "full app ID")
    require(info.get("CFBundleVersion") == build, "build number")
    require(info.get("CFBundleDisplayName") == ("Buzz Full" if full else "Buzz"), "display name")
    require(info.get("CFBundleSupportedPlatforms") == ["iPhoneOS"], "device platform")
    require(info.get("UIDeviceFamily") == [1, 2], "iPhone and iPad")
    require(info.get("ITSAppUsesNonExemptEncryption") is False, "encryption declaration")
    require(isinstance(info.get("UILaunchScreen"), dict), "launch screen")
    # Without these texts iOS ends the app at the first tap on the microphone or "Camera".
    for name in ("Microphone", "Camera"):
        text = info.get(f"NS{name}UsageDescription")
        require(isinstance(text, str) and text.strip(), f"{name.lower()} text")
    expected = {"UIInterfaceOrientation" + s for s in ("Portrait", "LandscapeLeft", "LandscapeRight")}
    require(expected <= set(info.get("UISupportedInterfaceOrientations", [])), "phone orientations")
    require(expected | {"UIInterfaceOrientationPortraitUpsideDown"} ==
            set(info.get("UISupportedInterfaceOrientations~ipad", [])), "iPad orientations")
    require(not info.get("UIRequiresFullScreen"), "iPad window support")
    require(info.get("UIApplicationSceneManifest", {}).get("UIApplicationSupportsMultipleScenes") is full,
            "scene support")
    require((app / "Assets.car").is_file(), "asset catalog")
    for field in ("CFBundleIcons", "CFBundleIcons~ipad"):
        icon = info.get(field, {}).get("CFBundlePrimaryIcon", {})
        require(icon.get("CFBundleIconName") == "AppIcon", field)
    require(not any(app.rglob("*.xctest")), "test bundle in app")
    # Without its font the library ends the app at the first formula.
    fonts = app / "SwiftMath_SwiftMath.bundle/mathFonts.bundle"
    for kind in ("otf", "plist"):
        require((fonts / f"latinmodern-math.{kind}").is_file(), "font for formulas")
    licenses = app / "Licenses.txt"
    require(licenses.is_file() and "SwiftMath" in licenses.read_text(), "licences")
    manifest = app / "PrivacyInfo.xcprivacy"
    require(manifest.is_file(), "missing privacy manifest")
    privacy = plistlib.loads(manifest.read_bytes())
    require(any(row.get("NSPrivacyAccessedAPIType") == "NSPrivacyAccessedAPICategoryUserDefaults"
                and "CA92.1" in row.get("NSPrivacyAccessedAPITypeReasons", [])
                for row in privacy.get("NSPrivacyAccessedAPITypes", [])), "UserDefaults reason")


def main():
    selection = os.environ.get("BUZZ_APP", "simple")
    product = "BuzzFull" if selection == "full" else "Buzz"
    app = Path(sys.argv[1]) / "Products/Applications" / f"{product}.app"
    check(app, sys.argv[2], selection)
    require(list(app.parent.glob("*.app")) == [app], "one application")
    subprocess.run(["xcrun", "lipo", str(app / product), "-verify_arch", "arm64"], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print("Verified the archived iPhone and iPad app, version, icon and privacy manifest.")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError:
        sys.exit("Archive check failed: expected an arm64 executable.")
    except Exception:
        sys.exit("Archive check failed: cannot inspect the app or read its property lists.")
