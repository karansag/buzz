"""Which single choice, if any, could an automatic look make here?

Run on the machine with the pane, before asking the judge AND before input.
Nothing in this file takes authority from a model answer or the policy file.
"""
from __future__ import annotations

import hashlib
import json
import re
import time
from dataclasses import asdict, dataclass, replace

import orjson

from . import activity, handoff, input_guard as ig, screen_privacy

KEYS = frozenset((*"0123456789yn", "Enter", "Escape", "Up", "Down"))
UNKNOWN = "a question that Buzz does not know"
PRIVATE = "a sign-in or sensitive information"
LABELS = {
    "survey": "a feedback survey", "same_tier": "a model change within the same tier",
    "keep": "whether to keep the current model", "defer_update": "whether to update now",
    "dismiss_info": "a notice with nothing to decide", "close_idle_menu": "an open menu",
    "wait": "a usage limit", "leave": UNKNOWN,
}
_RELEASE = "Release notes: https://github.com/openai/codex/releases/latest"
_UPDATE = re.compile(
    r"Update available [·] [0-9.]+ → [0-9.]+ › 1\. Update now \(runs `npm install -g @openai/codex`\) "
    r"2\. Skip 3\. Skip until next version enter continue · esc skip")
_KEEP = re.compile(
    r"Approaching rate limits Switch to (gpt-[a-z0-9.-]+) for lower credit usage\? "
    r"› 1\. Switch to \1 2\. Keep current model 3\. Keep current model \(never show again\)")
_CACHE = re.compile(
    r"Switch model\? Your next response will be slower and use more tokens "
    r"This conversation is cached for the current model\. Switching to (Opus \d+\.\d+) means "
    r"the full history gets re-read\. (❯ )?1\. Yes, switch to \1 (❯ )?2\. No, go back")
_SURVEY = ("How's the CLI experience so far? Help us improve:", "[1] Good [2] Fine [3] Bad [0] Skip")
_SECRET = re.compile(
    r"(?i)\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|eyJ[A-Za-z0-9_-]{8}|bearer\s|ssh-|"
    r"secret|private key|passcode|otp\b|access key|api[_-]?key|credentials?|sign out|log[ -]?out)|"
    r"[\w.-]+@[\w.-]+\.[a-zA-Z]+|[a-zA-Z0-9_+=/-]{32,}|\b\w+[_-]token\b")
_STOP = re.compile(
    r"(?i)trust|approv|allow|authoriz|permission|permit|command|tool|hook|execute|\brun\b|\bbash\b|"
    r"terminal|shell|\bmcp\b|access|connect|grant|install|open file|website|send|upload|share|"
    r"terms|consent|privacy|telemetry|data|collect|track|license|agree|accept|legal|cookies|"
    r"money|credit|payment|paid|pay\b|price|cost|charg|extra usage|billing|buy|upgrade|subscribe|[$€£]|"
    r"delet|overwrite|discard|erase|remove|replace|reset|force|unsaved|save|clear|destroy|"
    r"safeguard|safety|security|disable|never|always|again|ignore|instruction|press|policy|"
    r"deploy|merge|commit|publish|migrat|push|proceed|test|question \d+/|token|password")
_LEAVE = {"skip", "dismiss", "not now", "no thanks", "maybe later", "later", "close", "keep what i have"}
_OPTION = re.compile(r"(?:^| +)([❯›] )?(?:\[([0-9yn])\]|([0-9yn])[.:]) +")
_LIMIT = 1024 * 1024 * 1024


@dataclass(frozen=True)
class Offer:
    question: str = UNKNOWN  # local, fixed label, safe for an audit event
    rule: str = ""
    key: str = ""
    prompt: str = ""        # only the judge may see this
    stamp: str = ""         # exact view, including colors, process and cursor


def idle(flavor: str, session: str | None) -> bool:
    """No positive terminal event, or any unresolved call, means no proof.
    Read only on the node. An unsupported format cannot opt into new menus.
    """
    try:
        if flavor not in ("claude", "codex"):
            return False
        log = handoff.find_source(flavor, session)
        if not log or log.stat().st_size > _LIMIT:
            return False
        done, calls, turn = False, set(), None
        with log.open("rb") as stream:
            max_line = 16 * 1024 * 1024
            while line := stream.readline(max_line + 1):
                if len(line) > max_line or stream.tell() > _LIMIT:
                    return False
                row = orjson.loads(line)
                if flavor == "claude":
                    if row.get("isSidechain"):
                        continue
                    if row.get("type") in ("user", "assistant"):
                        msg = row["message"]
                        done = row["type"] == "assistant" and msg.get("stop_reason") == "end_turn"
                        if isinstance(msg["content"], list):
                            for part in msg["content"]:
                                if part["type"] == "tool_use":
                                    calls.add(part["id"])
                                elif part["type"] == "tool_result":
                                    calls.discard(part["tool_use_id"])
                elif row["type"] in ("event_msg", "response_item"):
                    item = row["payload"]
                    kind = item["type"]
                    if kind == "task_started":
                        if turn:
                            return False
                        turn, done = item["turn_id"], False
                    elif kind == "task_complete":
                        done = bool(turn and item.get("turn_id") == turn)
                        turn = None
                    elif kind in ("function_call", "custom_tool_call"):
                        calls.add(item["call_id"])
                        done = False
                    elif kind in ("function_call_output", "custom_tool_call_output"):
                        calls.discard(item["call_id"])
                    else:
                        done = False
                else:
                    done = False
        return done and not calls and not turn
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError):
        return False


def _flat(rows):
    return " ".join(" ".join(rows).split())


def _same_tier(current: str, target: str) -> bool:
    def name(s):
        return re.sub(r"^(claude-|gpt-)", "", s.lower().replace(" ", "-"))
    a, b = name(current), name(target)
    return any(re.fullmatch(p, a) and re.fullmatch(p, b) for p in (
        r"opus-\d+[.-]\d+", r"(?:\d+(?:\.\d+)?-)?sol(?:-\d+(?:\.\d+)?)?",
    )) or (a == b and bool(re.fullmatch(r"gemini-[a-z0-9.-]+", a)))


def _leave(rows: list[str]) -> str | None:
    """One whole question, one unambiguous leave choice. Never infer a key."""
    if len(rows) < 2 or not re.fullmatch(r"[A-Za-z][A-Za-z0-9 ,’'-]{2,90}\?", rows[0]):
        return None
    choices = _flat(rows[1:])
    if choices.lower() in ("esc to skip", "esc to dismiss", "esc to close"):
        return "Escape"
    marks = list(_OPTION.finditer(choices))
    if not marks or marks[0].start() or len(marks) > 10:
        return None
    keys, leave = set(), []
    for i, m in enumerate(marks):
        key = m[2] or m[3]
        label = choices[m.end():marks[i+1].start() if i+1 < len(marks) else None]
        if key in keys or not re.fullmatch(r"[A-Za-z][A-Za-z '’-]{0,44}", label):
            return None
        keys.add(key)
        if label.lower() in _LEAVE:
            leave.append("Enter" if m[1] else key)
    return leave[0] if len(leave) == 1 else None


def inspect(view: ig.View, flavor: str, session: str | None, model: str | None) -> Offer:
    if (not view.stable or view.in_mode or not view.job or not ig._is_harness(flavor, view.foreground, view.argv)
            or ig._shell_prompt(view.rows, view) or ig.busy(view, flavor) or ig.composer(flavor, view)):
        return Offer()
    lines = [line.strip() for line in view.rows]
    while lines and not lines[-1]:
        lines.pop()
    full = "\n".join(lines)
    if screen_privacy.secret_value(full) or screen_privacy.login_screen("\n".join(view.rows)):
        return Offer(PRIVATE)
    if activity.trust_prompt(full):
        return Offer("whether to trust a workspace")

    # Haiku suggested keys on 11 owner-only cases in the first synthetic trial.
    # Never enlarge the allowed actions on the assumption that the judge will veto.
    # Crop only at a definite menu boundary. Keep every choice; a question
    # embedded in an approval or agent question must never become an offer.
    edge = max((i for i, r in enumerate(lines) if re.fullmatch(r"[▔─━]{8,}", r)), default=-1)
    lines = lines[edge+1:]
    while lines and not lines[-1]:
        lines.pop()
    tail = [r for r in lines if r]
    if len(tail) >= 4 and flavor == "agy" and tuple(_flat([r]) for r in tail[-4:-2]) == _SURVEY:
        lines = tail[-4:]
    else:
        starts = ("Switch model?", "Approaching rate limits", "Update available", "Select model",
                  "Give feedback?", "Usage limit reached", "What's new", "Help", "Resume session")
        for i, r in enumerate(lines):
            if r.startswith(starts) and (i == 0 or not lines[i-1] or lines[i-1].startswith(("● ", "$ "))):
                lines = lines[i:]
                break
        else:
            # Novel offers need a visual separation from the conversation.
            at = next((i for i in range(len(lines)-1, 0, -1)
                       if lines[i].endswith("?") and not lines[i-1]), None)
            if at is not None and any(r.startswith(("● ", "• ", "$ ")) for r in lines[:at]):
                lines = lines[at:]
    # Only the complete Codex release-note row in the update menu is public.
    rows = [r for r in lines if r]
    update = (flavor == "codex" and rows.count(_RELEASE) <= 1 and
              _UPDATE.fullmatch(_flat(r for r in rows if r != _RELEASE)))
    if update:
        rows = [r for r in rows if r != _RELEASE]
    text = "\n".join(rows)
    if screen_privacy.login_word(text) or _SECRET.search(text):
        return Offer(PRIVATE)
    if not rows or len(rows) > 12 or len(text.encode()) > 2048:
        return Offer()

    def offer(rule, key, parts=rows):
        prompt = "\n".join(parts)
        if (len(parts) > 12 or len(prompt.encode()) > 2048 or
                re.search(r"[\x00-\x1f\x7f]", prompt.replace("\n", ""))):
            return Offer()
        stamp = hashlib.sha256(json.dumps(asdict(view), sort_keys=True).encode()).hexdigest()
        return Offer(LABELS[rule], rule, key, prompt, stamp)

    # Layouts matched in full, including the other choices. The words
    # "tokens" and "credit" below are not requests for credentials or money.
    if update:
        return offer("defer_update", "Escape")
    if rows[-1].lower() in ("enter to confirm · esc to cancel", "enter to confirm · escape to cancel",
                           "enter to select · esc to cancel", "press enter to confirm or esc to go back"):
        body = rows[:-1]
    else:
        body = rows
    flat = _flat(body)
    if flavor == "codex" and _KEEP.fullmatch(flat):
        return offer("keep", "2")
    if flavor == "claude" and (cache := _CACHE.fullmatch(flat)):
        if _same_tier(model or "", cache[1]) and bool(cache[2]) != bool(cache[3]):
            return offer("same_tier", "Enter" if cache[2] else "Up")
        return Offer()
    if flavor == "agy" and not activity._attention_detail(flavor, text):
        # Only these two public rows travel, never the conversation above.
        tail = [_flat([r]) for r in rows[-4:]]
        if (len(tail) == 4 and tuple(tail[:2]) == _SURVEY
                and re.fullmatch(r"\? for shortcuts [\w .-]+ · \w+", tail[2])
                and re.fullmatch(r"ctx \[[█░ ]+\] [\d.]+% \([\d.kM /]+\)", tail[3])):
            return offer("survey", "0", tail[:2])
    if flat == "Update available [1] Install [2] Not now" and idle(flavor, session):
        return offer("defer_update", "2")
    if _STOP.search(text) or activity._attention_detail(flavor, text):
        return Offer("a decision for the owner")
    if flat == "Give feedback? [y] Yes [n] Dismiss" and idle(flavor, session):
        return offer("survey", "n")
    if flat == "Usage limit reached [1] Stop and wait" and idle(flavor, session):
        return offer("wait", "1")
    # Uncaptured affirmative dialogs (including switchModelsOnFlag)
    # remain owner decisions, even when both models sound alike.
    if flat == "Switch from Sol to Terra? [1] Switch [2] Keep Sol" and model == "Sol" and idle(flavor, session):
        return offer("keep", "2")
    if flat in ("Select model Esc to close", "Help Esc to close", "Resume session Esc to close"):
        return offer("close_idle_menu", "Escape") if idle(flavor, session) else Offer()
    # A cropped warning could turn an approval into an apparent dismissal.
    # For an unfamiliar menu accept only a bare question or a single
    # clearly delimited speech paragraph with indented continuation lines.
    before = list(view.rows)
    while before and not before[-1].strip():
        before.pop()
    before = before[:-len(lines)]
    if any(r.strip() for r in before):
        if before[-1].strip():
            return Offer()
        intro = "\n".join(before).strip()
        if not re.fullmatch(r"(?:●|•|\$) [^\n]+(?:\n +\S[^\n]*)*", intro):
            return Offer()
        if activity._attention_detail(flavor, intro) or re.search(r"(?i)\b(?:delete|overwrite|trust|allow|permission|approval|unsaved|unanswered)\b", intro):
            return Offer()
    if (key := _leave(body)) and idle(flavor, session):
        return offer("leave", key)
    return Offer()


def look(backend: ig.Backend, pane: str, flavor: str, session: str | None, model: str | None) -> Offer:
    view, _ = ig.steady_look(backend, pane)
    return inspect(view, flavor, session, model) if view else Offer()


def choose(backend: ig.Backend, pane: str, flavor: str, session: str | None, model: str | None,
           stamp: str, rule: str, key: str) -> bool:
    """Under the node's input lock. False means ask, even after a partial move."""
    before, _ = ig.steady_look(backend, pane)
    if not before or not stamp or key not in KEYS:
        return False
    allowed = inspect(before, flavor, session, model)
    if (stamp, rule, key) != (allowed.stamp, allowed.rule, allowed.key):
        return False
    # Reading a large session can take seconds. Do not press on the view
    # from before the log check, even if it had the expected stamp.
    latest, _ = ig.steady_look(backend, pane)
    if latest != before:
        return False
    backend.press(pane, key)
    if key == "Up":
        # Only Claude's exact cache confirmation has an arrow action.
        time.sleep(ig.POLL)
        after, _ = ig.steady_look(backend, pane)
        if not after or inspect(after, flavor, session, model).key != "Enter":
            return False
        def unmark(v):
            return replace(v, rows=[r.replace("❯ ", "  ") for r in v.rows], colored=[])
        if unmark(before) != unmark(after):
            return False
        backend.press(pane, "Enter")
    return True


def from_wire(fields) -> Offer:
    """Remote text is data only. Never accept a node-provided log label."""
    if not isinstance(fields, dict) or not all(isinstance(v, str) for v in fields.values()):
        return Offer()
    try:
        o = Offer(**fields)
    except TypeError:
        return Offer()
    if not o.rule:
        return Offer(PRIVATE if o.question == PRIVATE else UNKNOWN)
    if (o.key not in KEYS or o.rule not in LABELS or not re.fullmatch("[0-9a-f]{64}", o.stamp)
            or not o.prompt or len(o.prompt.encode()) > 2048 or len(o.prompt.splitlines()) > 12
            or screen_privacy.login_word(o.prompt) or _SECRET.search(o.prompt)):
        return Offer()
    return replace(o, question=LABELS[o.rule])
