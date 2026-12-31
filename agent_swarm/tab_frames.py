"""The pages behind the dashboard's tabs, shut in a sandbox.

A tab's page is served from the hub's own address, so without this a script in
it could do all that the owner can. Every answer under /tabs/ therefore carries
a `sandbox` rule: to the browser the page is then a stranger, with the origin
"null", which the hub refuses everywhere else.

The page still loads its own data. For that, each opening of a tab gets a
secret path, /tabs/<name>/<secret>/, the one place where "null" may read. The
page can read its own secret, so a secret opens one tab only, by GET only.
web/src/tab-bridge.js is the dashboard's side; static/tab-frame.js runs first
in the page.
"""

from __future__ import annotations

import logging
import os
import re
import secrets
from collections import OrderedDict

# No allow-same-origin and no allow-top-navigation: either opens the sandbox.
# Links in the pages open windows that must work there (GitHub), so those leave
# the sandbox; the page cannot reach into them.
SANDBOX = "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
FRAME_SCRIPT = "buzz-tab-frame.js"
OPENINGS = 200  # the least recently used one ends first
_SECRET_PATH = re.compile(r"/tabs/([a-z0-9-]+)/([A-Za-z0-9_-]{32})/(.*)", re.DOTALL)
_LOGGED = re.compile(r"(/tabs/[^/?\s\"]+/)[A-Za-z0-9_-]{32}(?=[/?\s\"]|$)")

TAB_NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,23}")


def extra_tabs() -> list[dict[str, str]]:
    """Other pages to show as dashboard tabs, from AGENT_SWARM_TABS:
    comma-separated name=url pairs, e.g. "usage=http://127.0.0.1:8531".
    The hub serves each page under /tabs/<name>/, so the dashboard shows it
    from its own origin (the Mac app blocks frames from other origins).
    Entries with a bad name or a non-http(s) url are skipped."""
    tabs = []
    for entry in os.environ.get("AGENT_SWARM_TABS", "").split(","):
        name, _, url = entry.strip().partition("=")
        name, url = name.strip().lower(), url.strip()
        if (TAB_NAME.fullmatch(name) and url.startswith(("http://", "https://"))
                and name not in {t["name"] for t in tabs}):
            tabs.append({"name": name, "url": url})
    return tabs


class TabFrames:
    def __init__(self) -> None:
        self._openings: OrderedDict[str, str] = OrderedDict()

    def open(self, name: str) -> str:
        secret = secrets.token_urlsafe(24)
        self._openings[secret] = name
        while len(self._openings) > OPENINGS:
            self._openings.popitem(last=False)
        return f"/tabs/{name}/{secret}/"

    def page_path(self, url_path: str) -> tuple[str, str] | None:
        """(the tab's root, the path in its page) for a path with a valid secret."""
        match = _SECRET_PATH.fullmatch(url_path)
        if match is None or self._openings.get(match[2]) != match[1]:
            return None
        self._openings.move_to_end(match[2])
        return f"/tabs/{match[1]}/{match[2]}/", match[3]


def tab_rights(name: str) -> dict:
    """What the dashboard does for a tab, from AGENT_SWARM_TAB_ACTIONS:
    comma-separated name=action pairs. An action is the full URL of one POST and
    the names of the fields it may send
    ("prs=https://box.example:8448/api/star repo number starred"), or "copy" for
    the page's copy buttons. "*" among the fields: the page may send this one
    without a press, as a sign-in that asks how far it is."""
    rights = {"copy": False, "actions": []}
    for entry in os.environ.get("AGENT_SWARM_TAB_ACTIONS", "").split(","):
        tab, _, action = entry.partition("=")
        url, *fields = action.split() or [""]
        if tab.strip().lower() != name:
            continue
        if url == "copy":
            rights["copy"] = True
        elif url.startswith(("http://", "https://")):
            rights["actions"].append({"url": url, "fields": [f for f in fields if f != "*"], "unpressed": "*" in fields})
    return rights


def known_tab(name: str) -> dict[str, str] | None:
    return next((t for t in extra_tabs() if t["name"] == name), None) if TAB_NAME.fullmatch(name) else None


def with_frame_script(body: bytes, root: str) -> bytes:
    """The page with the frame script before any script of its own. As a file:
    the pages' own rules refuse a script inside the page."""
    tag = f'<script src="{root}{FRAME_SCRIPT}"></script>'.encode()
    start = re.search(rb"<head(\s[^>]*)?>", body[:4096], re.IGNORECASE) or re.match(rb"\s*<!doctype[^>]*>", body, re.IGNORECASE)
    at = start.end() if start else 0
    return body[:at] + tag + body[at:]


def own_sources(rule: str, address: tuple[str, str, int] | None, root: str) -> str:
    """The page's own content rules, with this opening's address for `'self'`.
    A page in the sandbox has no origin, so in Safari `'self'` allows nothing:
    not even the page's own script. It is also narrower: Chrome takes `'self'`
    for the whole hub. frame-ancestors is about the page around, and stays."""
    if address is None or address[1].startswith("["):  # content rules cannot name an IPv6 address
        return rule
    scheme, name, port = address
    own = f"{scheme}://{name}{'' if port == {'http': 80, 'https': 443}[scheme] else f':{port}'}{root}"
    return re.sub(r"[^;,]+", lambda part: part[0] if part[0].split()[:1] == ["frame-ancestors"]
                  else re.sub(r"(?<!\S)'self'(?!\S)", lambda _: own, part[0], flags=re.IGNORECASE), rule)


class HideSecrets(logging.Filter):
    """Keeps the secret paths out of the web server's access log."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(_LOGGED.sub(r"\1…", a) if isinstance(a, str) else a for a in record.args)
        return True


def hide_secrets_in_log() -> None:
    log = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, HideSecrets) for f in log.filters):
        log.addFilter(HideSecrets())
