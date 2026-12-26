"""Whole-screen privacy checks for automatic looks.

A mention of a token, a path or a public URL in the conversation is not a
credential. The question itself gets a stricter check before transmission.
"""
import re

_ESCAPE = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|.)")
_VALUE = re.compile(
    r"(?i)(?:\b(?:sk-|hf_|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|ASIA|AIza|eyJ)[\w.-]{6,}|"
    r"\bbearer\s+\S+|-----BEGIN [\w ]*PRIVATE KEY|\bssh-(?:rsa|ed25519)\s+\S+|"
    r"\b[\w-]*(?:token(?![\x22\x27]?\s*[:=]\s*\d+(?:\s|$))|secret|password|passwd|passphrase|api[_ -]?key|authorization|cookie)"
    r"['\"]?\s*[:=]\s*['\"]?\S+|[?&](?:code|key|signature|sig|auth)=\S+|"
    r"https?://[^\s/]+:[^\s/]+@|\b(?=[A-Za-z0-9]{32,}\b)(?=[A-Za-z0-9]*(?-i:[A-Z]))"
    r"(?=[A-Za-z0-9]*(?-i:[a-z]))(?=[A-Za-z0-9]*\d)[A-Za-z0-9]+)")
_LOGIN = re.compile(
    r"(?im)^\W*(?:\d+[.)] +)?(?:(?:please |to continue, )?(?:log[ -]?in|sign[ -]?in|authenticate|authorize)\b|"
    r"(?:enter|paste|go to) [^\n]{0,100}(?:password|code|oauth|sign in|log in|token|authenticate|api key|/device)|"
    r"(?:select|choose) (?:a )?(?:login|sign.in|auth) method|(?:your|verification|one.time|device) code\b)|"
    r"(?:copy|open|visit) [^\n]{0,100}(?:password|oauth|sign in|log in|authenticate|api key|/device)|"
    r"https?://[^\s]*(?:oauth|/login|/sign.in|/device\b|authorize)|\bnot logged in\b|^(?:copy|open|visit) [^\n]{0,100}(?:code|token)|\b(?:code(?: is|:)|enter)\s+[A-Z0-9]{4}-[A-Z0-9]{4}\b")


def secret_value(text: str) -> bool:
    return bool(_VALUE.search(_ESCAPE.sub("", text)))


def login_screen(text: str) -> bool:
    return bool(_LOGIN.search(_ESCAPE.sub("", text)))
