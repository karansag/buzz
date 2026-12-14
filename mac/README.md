# Buzz for Mac

A macOS desktop wrapper for the Buzz web dashboard. The hub keeps running on your server; this app opens its URL in a dedicated window and adds a menu-bar icon, a Dock badge for agents needing attention, and native macOS notifications.

## Build and install

Requirements: macOS Command Line Tools (`xcode-select --install`), Rust ([rustup](https://rustup.rs)), and Node.js 22+. Xcode.app is not required.

From this directory:

```sh
npm ci
npm run build
ditto src-tauri/target/release/bundle/macos/Buzz.app /Applications/Buzz.app
```

Use `ditto` so the code signature stays intact.

- The build applies an ad-hoc signature (`signingIdentity: "-"` in `tauri.conf.json`), which macOS requires for notifications. Because ad-hoc signatures change on every rebuild, macOS may re-prompt for notification permission after rebuilding.
- Local builds open directly. A copy downloaded from elsewhere is quarantined until allowed in **System Settings > Privacy & Security > Open Anyway**. Distributing to others requires an Apple Developer identity ([Tauri macOS signing guide](https://v2.tauri.app/distribute/sign/macos/)).
- Use `npm run icons` to regenerate icons from `../web/public/static/icon.svg`, and `npm run dev` for local development.

## Usage and security

On first launch, enter your hub URL (HTTPS, or HTTP on `localhost`). It is saved in `~/Library/Application Support/com.karansag.agent-swarm/settings.json`.

- Closing the window hides it; reopen from the Dock or menu bar, and press `Cmd+Q` to quit. The app reopens on the last page you visited.
- `Ctrl+Option+Cmd+S`, from any app, brings Buzz forward on the swarm supervisor's page with its terminal filling the window (also **Open supervisor** in the menu-bar and Buzz menus). If another app already holds that hotkey, Buzz logs it and the menu item still works. Inside the dashboard, `Cmd+Shift+S` does the same from any view and toggles the full terminal when you are already there; `Esc` returns the terminal to the page.
- The Dock badge counts agents needing attention, and transitions into `needs attention` or explicit `buzz notify` alerts send native notifications. Clicking a notification opens that agent's page.
- On macOS 14+, the page keeps polling while hidden; notifications require the app to stay running and the hub to stay reachable.
- Only the exact saved hub origin (scheme, host, port) can call the native notification bridge; setup commands are restricted to the bundled setup page, and external links open in your default browser.

## Checks

Run unit and Rust build checks on Linux or macOS (without WebKit):

```sh
npm test
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo check --manifest-path src-tauri/Cargo.toml --no-default-features
```

## Troubleshooting

Quit all running copies and start the binary directly to inspect notification logs:

```sh
"/Applications/Buzz.app/Contents/MacOS/agent-swarm-mac" 2> buzz-mac.log
```

If the log stays empty, another instance was already running and took over the launch.

If stderr logs `authorization granted=no error=Error Domain=UNErrorDomain Code=1 "(null)"`, macOS denied notifications. Check:
1. **Signature:** `codesign -dv --verbose=4 "/Applications/Buzz.app"` must show `Identifier=com.karansag.agent-swarm` and a `Sealed Resources` line. Rebuild if missing.
2. **Duplicate bundles:** list registered copies with:
   ```sh
   /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -dump | grep -B5 com.karansag.agent-swarm
   ```
   Remove stale registrations with `lsregister -u "<path>"`.
3. **System Settings:** confirm Buzz is enabled under **System Settings > Notifications**.

A `queued` log line means macOS accepted the notification; Focus modes or banner settings can still hide it.
