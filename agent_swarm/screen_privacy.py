"""Privacy checks of an agent's screen, for automatic looks and saved screens.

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
    r"\w://[^\s/:]*:[^\s/]+@|\b(?=[A-Za-z0-9]{32,}\b)(?=[A-Za-z0-9]*(?-i:[A-Z]))"
    r"(?=[A-Za-z0-9]*(?-i:[a-z]))(?=[A-Za-z0-9]*\d)[A-Za-z0-9]+)")
_LOGIN = re.compile(
    r"(?im)^\W*(?:\d+[.)] +)?(?:(?:please |to continue, )?(?:log[ -]?in|sign[ -]?in|authenticate|authorize)\b|"
    r"(?:enter|paste|go to) [^\n]{0,100}(?:password|code|oauth|sign in|log in|token|authenticate|api key|/device)|"
    r"(?:select|choose) (?:a )?(?:login|sign.in|auth) method|(?:your|verification|one.time|device) code\b)|"
    r"(?:copy|open|visit) [^\n]{0,100}(?:password|oauth|sign in|log in|authenticate|api key|/device)|"
    r"https?://[^\s]*(?:oauth|/login|/sign.in|/device\b|authorize)|\bnot logged in\b|^(?:copy|open|visit) [^\n]{0,100}(?:code|token)|\b(?:code(?: is|:)|enter)\s+[A-Z0-9]{4}-[A-Z0-9]{4}\b")


_LOGIN_WORD = re.compile(r"\b(?:log|sign)[ -]?(?:in|on)\b|\blogin|authenticat|authoriz|\boauth|verification|one-time|\bcode:|"
                         r"\bapi key|password|passphrase|\btoken\b(?!s)|https?://", re.I)
# A blank row or a line across the pane: a value that wraps does not go on after it.
_GAP = re.compile(r"[\s│▔─━═╭╮╰╯-]*")


def without_secrets(colored: str) -> str:
    """The rows under the last secret value and the block of rows it stands in,
    or all rows when there is none. Only colors stay of the escapes: another
    one can hold what the screen does not show, such as the address of a link."""
    rows = [_ESCAPE.sub(lambda e: e[0] if re.fullmatch(r"\x1b\[[\d;:]*m", e[0]) else "", row)
            for row in colored.split("\n")]
    plain = [_ESCAPE.sub("", row) for row in rows]
    ends = [found.end() for found in _VALUE.finditer("\n".join(plain))]
    if not ends:
        return "\n".join(rows)
    last = "\n".join(plain)[:ends[-1]].count("\n")
    gap = next((i for i in range(last + 1, len(rows)) if _GAP.fullmatch(plain[i])), len(rows))
    return "\n".join(rows[gap:]).strip("\n")


def secret_value(text: str) -> bool:
    return bool(_VALUE.search(_ESCAPE.sub("", text)))


def login_screen(text: str) -> bool:
    return bool(_LOGIN.search(_ESCAPE.sub("", text)))


def login_word(question: str) -> bool:
    """The stricter check of a question that would leave this machine: any word
    or link that a login can have."""
    return bool(_LOGIN_WORD.search(question))
