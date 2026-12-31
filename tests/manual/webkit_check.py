"""A small check of the built page in Safari's engine. Run it before a change of
the page lands:

    uv run python tests/manual/webkit_check.py

The browser tests run in Chrome only, and Safari's engine differs: a content rule
that Chrome took once stopped every tab's page there (#1358). This opens the built
page of a private hub in WebKitGTK, on screens of its own (Xvfb), and uses it with
real keys and a real mouse. It sends no message and starts no agent. It is no iPhone:
no touch, no on-screen keyboard, no zoom. Those need a simulator.

Needs WebKitGTK with its Python binding (Debian: gir1.2-webkit2-4.1, python3-gi,
python3-gi-cairo) and xvfb. Without them it says "skipped" and why, and
ends with 77. It ends with 0 only if everything was good.
"""

import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PHONE, DESK = (390, 844), (1300, 900)
SKIPPED = 77  # not 0: nothing was checked
WAIT = 15  # seconds for one state; a ceiling, not a sleep
LAST = "the last line of the chat"

# Two pages as the real tabs have them: one with a strict rule and files of its own,
# one with its script inside. Each says "started" once its own data has come.
APP = """fetch('data.json').then(r => r.json()).then(d => {
  localStorage.setItem('started', d.text + ' ' + getComputedStyle(document.body).marginTop); });
document.querySelector('input').addEventListener('input', e => localStorage.setItem('typed', e.target.value));"""
FIELD = "<input style='position:fixed;left:10px;top:10px;width:200px;height:30px'>"
PAGES = {
    "strict": ("default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'",
               f"<!doctype html><html><head><link rel=stylesheet href=app.css></head><body>{FIELD}<script src=app.js></script></body></html>"),
    "plain": (None, f"<!doctype html><html><head><style>body {{ margin: 7px }}</style></head><body>{FIELD}<script>{APP}</script></body></html>"),
}
FILES = {"app.js": ("text/javascript", APP), "app.css": ("text/css", "body { margin: 7px }"),
         "data.json": ("application/json", '{"text": "data"}')}


# --- one step, in a process of its own with the system's Python -----------------------

# Before the scripts of Buzz and of each tab: tells what goes wrong there.
RECORD = """{ const tell = text => webkit.messageHandlers.wrong.postMessage((window === top ? '' : 'in the tab: ') + text);
addEventListener('error', e => tell(e.message || 'did not load: ' + e.target.outerHTML), true);
addEventListener('unhandledrejection', e => tell('promise: ' + (e.reason?.message ?? e.reason)));
addEventListener('securitypolicyviolation', e => tell('refused by ' + e.effectiveDirective + ': ' + e.blockedURI.replace(/.*[/]/, '…/'))); }"""


def middle(selector):
    return f"""(() => {{ const e = document.querySelector({json.dumps(selector)}); if (!e || e.disabled) return null;
      const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return r.width && e.contains(document.elementFromPoint(x, y)) ? [x, y] : null; }})()"""


def value(selector):
    return f"document.querySelector({json.dumps(selector)})?.value"


def active(selector):
    return f"!!document.activeElement?.matches({json.dumps(selector)})"


# A step says what must become true: ("what", "an expression in the page"). It gets the
# value once it is true, or the check ends there. ("press", x, y) and ("keys", ...) act.
def click(what, selector):
    x, y = yield f"{what} can be pressed", middle(selector)
    yield "press", x, y


def write(selector, text):
    yield f"the cursor is in {selector}", active(selector)
    yield "keys", *text
    yield f"{selector} has the typed text {text!r}", f"{value(selector)} === {json.dumps(text)}"


def page_starts():
    yield "the overview shows the agent", "document.body?.innerText.includes('otter')"
    yield "the page has its styles and does not scroll sideways", (
        "document.styleSheets.length > 0 && document.documentElement.scrollWidth <= innerWidth")


def tab(name):
    kept = f"new Map(JSON.parse(localStorage.getItem('agent-swarm:tab:{name}') || '[]'))"
    yield "the tab's page runs, with its own script, style and data", f"{kept}.get('started') === 'data 7px'"
    yield "Buzz shows no note over the tab", "!document.querySelector('.tab-note')"
    x, y = yield "the tab's frame is drawn", """(() => { const r = document.querySelector('.tab-frame').getBoundingClientRect();
      return r.height > 300 && [r.x + 60, r.y + 25]; })()"""
    yield "press", x, y
    yield "the cursor is in the tab", active(".tab-frame")
    yield "keys", *"tab"
    yield "the tab's field has the typed text", f"{kept}.get('typed') === 'tab'"


def full_chat():
    yield from click("the button for the full chat", "[aria-label='Focus conversation']")
    yield "the chat covers the whole window", """(() => { const r = document.querySelector('.thread.focused')?.getBoundingClientRect();
      return !!r && Math.abs(r.top) < 1 && Math.abs(r.left) < 1 && Math.abs(r.right - innerWidth) < 1 && Math.abs(r.bottom - innerHeight) < 1; })()"""
    yield from click("the message box", ".thread.focused .composer textarea")
    yield from write(".thread.focused .composer textarea", "hello")
    yield "the last message is above the message box, and both are on the screen", f"""(() => {{
      const box = document.querySelector('.thread.focused .composer').getBoundingClientRect();
      const last = [...document.querySelectorAll('.thread.focused .msg')].findLast(m => m.textContent.includes({json.dumps(LAST)}))?.getBoundingClientRect();
      return !!last && last.top >= 0 && last.bottom <= box.top + 1 && box.bottom <= innerHeight + 1; }})()"""
    yield "the page behind has not moved", "scrollY === 0 && document.scrollingElement.scrollTop === 0"


def task_window():
    yield from click("the button for a new task", ".team-task-button")
    yield from write(".task-dialog .task-title", "try this")
    yield from click("the details", ".task-dialog textarea")
    yield from write(".task-dialog textarea", "more")
    yield from click("the close button", ".task-dialog-heading button")
    yield "the window is closed", "!document.querySelector('dialog[open]')"


def switcher():
    yield "the page is ready", middle(".quick-switch-launchers button")
    yield "keys", "ctrl+k"
    yield from write(".quick-switch input", "stoat")
    yield "keys", "Return"
    yield "Buzz is at the other agent", "location.hash.includes('stoat') && !document.querySelector('dialog[open]')"


STEPS = {
    "the page starts": ("#/", DESK, page_starts),
    "a tab with a strict rule": ("#/tab/strict", DESK, lambda: tab("strict")),
    "a tab without a rule": ("#/tab/plain", DESK, lambda: tab("plain")),
    "a full-screen chat, phone size": ("#/agent/otter", PHONE, full_chat),
    "the task window": ("#/agent/otter", DESK, task_window),
    "the agent switcher": ("#/agent/otter", DESK, switcher),
}


def run_step(name, base, picture):
    import ctypes

    import gi
    for library, version in (("Gtk", "3.0"), ("WebKit2", "4.1"), ("GdkX11", "3.0")):
        gi.require_version(library, version)
    from gi.repository import GdkX11, GLib, Gtk, WebKit2  # noqa: F401  (GdkX11 gives get_xid)

    x11, xtest = ctypes.CDLL("libX11.so.6"), ctypes.CDLL("libXtst.so.6")
    x11.XOpenDisplay.restype, x11.XStringToKeysym.restype = ctypes.c_void_p, ctypes.c_ulong
    display = ctypes.c_void_p(x11.XOpenDisplay(None))
    address, (width, height), step = STEPS[name]

    view = WebKit2.WebView.new_with_context(WebKit2.WebContext.new_ephemeral())
    view.get_settings().set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.NEVER)
    wrong, manager = [], view.get_user_content_manager()
    manager.connect("script-message-received::wrong", lambda _, m: wrong.append(m.get_js_value().to_string()))
    manager.register_script_message_handler("wrong")
    manager.add_script(WebKit2.UserScript(
        RECORD, WebKit2.UserContentInjectedFrames.ALL_FRAMES, WebKit2.UserScriptInjectionTime.START, None, None))
    window = Gtk.Window(type=Gtk.WindowType.TOPLEVEL)
    window.set_default_size(width, height)
    window.add(view)
    window.show_all()
    view.load_uri(f"{base}/{address}")

    def press(x, y):
        xtest.XTestFakeMotionEvent(display, -1, int(x), int(y), 0)
        for down in (1, 0):
            xtest.XTestFakeButtonEvent(display, 1, down, 0)

    def key(combination):
        names = [{"ctrl": "Control_L", " ": "space"}.get(k, k) for k in combination.split("+")]
        codes = [x11.XKeysymToKeycode(display, ctypes.c_ulong(x11.XStringToKeysym(n.encode()))) for n in names]
        for down, order in ((1, codes), (0, codes[::-1])):
            for code in order:
                xtest.XTestFakeKeyEvent(display, code, down, 0)

    def everything():
        # No window manager here: the window gets the keyboard by hand.
        yield "the page has loaded", "document.readyState === 'complete'"
        x11.XSetInputFocus(display, ctypes.c_ulong(window.get_window().get_xid()), 1, 0)
        x11.XFlush(display)
        view.grab_focus()
        yield "the window has the keyboard", "document.hasFocus()"
        yield from step()
        yield "the page answers", "true"
        if wrong:
            raise AssertionError("everything worked, but there were errors")

    plan, now = everything(), {}

    def end(problem=None):
        if problem is None:
            return Gtk.main_quit()
        now["problem"] = problem

        def drawn(_, result):
            view.get_snapshot_finish(result).write_to_png(picture)
            Gtk.main_quit()
        view.get_snapshot(WebKit2.SnapshotRegion.VISIBLE, WebKit2.SnapshotOptions.NONE, None, drawn)
        GLib.timeout_add(3000, Gtk.main_quit)

    def go_on(answer=None):
        try:
            what, *rest = plan.send(answer)
        except StopIteration:
            return end()
        except AssertionError as e:
            return end(str(e))
        if what in ("press", "keys"):
            for one in ([rest] if what == "press" else rest):
                press(*one) if what == "press" else key(one)
            x11.XFlush(display)
            GLib.timeout_add(50, go_on)
        else:
            now.update(what=what, code=rest[0], until=time.monotonic() + WAIT)
            ask()

    def ask():
        view.evaluate_javascript(f"JSON.stringify({now['code']}) ?? 'null'", -1, None, None, None, answered)

    def answered(_, result):
        try:
            answer = json.loads(view.evaluate_javascript_finish(result).to_string())
        except GLib.Error as e:  # the page is still loading, or the expression failed
            answer, now["error"] = None, e.message
        if answer:
            return go_on(answer)
        if time.monotonic() < now["until"]:
            GLib.timeout_add(50, ask)
            return
        end(f"not so after {WAIT} s: {now['what']}")

    GLib.idle_add(go_on)
    GLib.timeout_add_seconds(50, lambda: (now.setdefault("problem", f"stuck at: {now.get('what')}"), Gtk.main_quit())[1])
    Gtk.main()
    if now.get("problem"):
        print("\n".join([now["problem"], *dict.fromkeys(wrong)][:6]))
        sys.exit(1)


# --- the hub, the stand-in tabs and the report ----------------------------------------

def missing():
    """(a Python that has WebKitGTK, None), or (None, what is missing)."""
    if not shutil.which("Xvfb"):
        return None, "Xvfb is not installed"
    need = "import gi, cairo; gi.require_version('WebKit2', '4.1'); gi.require_foreign('cairo'); from gi.repository import WebKit2"
    for python in (sys.executable, "/usr/bin/python3"):
        if os.path.exists(python) and subprocess.run([python, "-c", need], capture_output=True).returncode == 0:
            return python, None
    return None, "WebKitGTK 4.1 with its Python binding is not installed"


class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        name, _, file = self.path.strip("/").partition("/")
        rule, body = PAGES[name]
        kind = "text/html"
        if file:
            kind, body = FILES.get(file, ("text/plain", ""))
        self.send_response(200)
        self.send_header("Content-Type", f"{kind}; charset=utf-8")
        if rule:
            self.send_header("Content-Security-Policy", rule)
        self.end_headers()
        self.wfile.write(body.encode())

    def log_message(self, *args):
        pass


def start_hub(folder):
    """A private hub: its own database and home, no tmux, no keys, no local model.
    Returns its address."""
    kept = {k: os.environ[k] for k in ("PATH", "LANG", "TMPDIR") if k in os.environ}
    os.environ.clear()
    pages = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Page)
    threading.Thread(target=pages.serve_forever, daemon=True).start()
    no_tmux = folder / "bin" / "tmux"
    no_tmux.parent.mkdir()
    no_tmux.write_text("#!/bin/sh\nexit 1\n")
    no_tmux.chmod(0o700)
    os.environ.update(kept, HOME=str(folder), TMUX_TMPDIR=str(folder), PATH=f"{no_tmux.parent}:{kept['PATH']}",
                      AGENT_SWARM_SUMMARY_URL="http://127.0.0.1:9", AGENT_SWARM_REX=str(folder / "no-rex"),
                      AGENT_SWARM_TABS=",".join(f"{n}=http://127.0.0.1:{pages.server_port}/{n}/" for n in PAGES))
    sys.path.insert(0, str(ROOT))
    import uvicorn

    from agent_swarm import db, server, tmux

    panes = {f"%{n}": {"label": f"check:0.{n}", "command": "claude", "title": "", "cwd": str(folder)} for n in range(2)}
    tmux.pane_table, tmux.server_id = lambda: panes, lambda: "check"
    tmux.resolve_pane = lambda pane: (pane, panes[pane]["label"])
    app = server.create_app(folder / "db.sqlite", monitor=False)
    conn = db.connect(folder / "db.sqlite")
    for number in range(40):
        ends = ("owner", "otter") if number % 2 else ("otter", "owner")
        text = LAST if number == 39 else f"message {number}\n\n" + "some words to fill the line " * 6
        conn.execute("INSERT INTO messages(sender, recipient, content, ts, status) VALUES(?,?,?,?,'delivered')",
                     (*ends, text, time.time() - 4000 + number * 60))
    conn.commit()
    conn.close()
    hub = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=0, log_level="warning"))
    threading.Thread(target=hub.run, daemon=True).start()
    while not hub.started:
        time.sleep(0.05)
    base = f"http://127.0.0.1:{hub.servers[0].sockets[0].getsockname()[1]}"
    for pane, name in zip(panes, ("otter", "stoat")):
        body = json.dumps({"tmux_pane": pane, "requested_user": name}).encode()
        urllib.request.urlopen(urllib.request.Request(f"{base}/register", body, {"Content-Type": "application/json"})).close()
    return base


def start_step(python, name, base, folder, pictures):
    """The step on a screen of its own. Returns its two processes."""
    width, height = STEPS[name][1]
    read, write_end = os.pipe()
    screen = subprocess.Popen(["Xvfb", "-displayfd", str(write_end), "-screen", "0", f"{width}x{height}x24", "-nolisten", "tcp"],
                              pass_fds=[write_end], stderr=subprocess.DEVNULL)
    os.close(write_end)
    with os.fdopen(read) as said:
        number = said.readline().strip()
    env = {**os.environ, "DISPLAY": f":{number}", "GDK_BACKEND": "x11", "NO_AT_BRIDGE": "1",
           "DBUS_SESSION_BUS_ADDRESS": "disabled:", "XDG_RUNTIME_DIR": str(folder)}
    picture = pictures / f"{name.replace(' ', '-').replace(',', '')}.png"
    return screen, subprocess.Popen([python, __file__, "--step", name, base, str(picture)], env=env,
                                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True), picture


def main():
    python, lacks = missing()
    if lacks:
        print(f"skipped: {lacks}. The page was NOT checked in Safari's engine.")
        return SKIPPED
    began, failed = time.monotonic(), 0
    pictures = Path(tempfile.mkdtemp(prefix="webkit-check-"))
    with tempfile.TemporaryDirectory(prefix="webkit-check-hub-", ignore_cleanup_errors=True) as folder:
        base = start_hub(Path(folder))
        running = {name: start_step(python, name, base, Path(folder), pictures) for name in STEPS}
        for name, (screen, step, picture) in running.items():
            problem = step.communicate(timeout=90)[0]
            screen.terminate()
            screen.wait()
            if step.returncode == 0:
                print(f"ok      {name}")
                continue
            failed += 1
            print(f"FAILED  {name}")
            for line in problem.splitlines() or [f"it ended with {step.returncode}"]:
                print(f"        {line[:300]}")
            if picture.exists():
                print(f"        picture: {picture}")
    if not failed:
        pictures.rmdir()
    print(f"{len(STEPS) - failed} of {len(STEPS)} good in Safari's engine (WebKitGTK), {time.monotonic() - began:.0f} s")
    return 1 if failed else 0


if __name__ == "__main__":
    if sys.argv[1:2] == ["--step"]:
        run_step(*sys.argv[2:])
    else:
        sys.exit(main())
