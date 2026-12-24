"""A stand-in for Claude Code's screen, for model-switch tests in a real tmux pane.

It draws what Claude Code 2.1.341 draws for `/model`, as captured from a live
session at several pane sizes:

- The picker and the "Switch model?" confirmation replace the input box. They
  are drawn from their top, under two transcript lines, and a short pane cuts
  off the rest. Under 20 rows the picker lists one row, with "↑ 1 more" and
  "↓ 4 more" around it. Down on the last row, "▸ More models", wraps to the
  first.
- `s` applies the pick for this session only; Enter saves it as the default.
- With `--tokens`, `s` first asks "Switch model?". Escape there goes back to
  the picker. Escape in the picker closes it ("Kept model as ...").
- Escape with nothing open interrupts the turn; this prints INTERRUPTED, so a
  test can tell.

Usage: fake_claude_tui.py MODEL [--tokens] [--no-status]
"""
import os
import select
import shutil
import signal
import sys
import termios
import textwrap
import tty

ROWS = [
    ("Default (recommended)", "Opus 5.5 · Best for everyday, complex tasks"),
    ("Opus 5.5", "For complex work and everyday tasks"),
    ("Fable 5.2", "For your toughest challenges"),
    ("Sonnet 5.5", "Most efficient for simpler tasks"),
    ("Haiku 5.5", "Fastest for quick answers"),
    ("▸   More models", None),  # no number; opens a submenu, which this fake leaves out
]


class Screen:
    def __init__(self, model: str, tokens: bool, status: bool):
        self.model, self.tokens, self.status = model, tokens, status
        self.mode = "prompt"  # prompt | picker | confirm
        self.cursor = 0
        self.typed = ""
        self.transcript = ["", "● ready"]

    def size(self) -> tuple[int, int]:
        size = shutil.get_terminal_size()
        return size.columns, size.lines

    def wrap(self, text: str, width: int, indent: str = "  ") -> list[str]:
        return [indent + line for line in textwrap.wrap(text, max(10, width - len(indent)))] or [indent]

    def picker(self, width: int, height: int) -> list[str]:
        lines = ["  Select model"]
        lines += self.wrap("Your pick is the default for new sessions. For other models, use --model.", width)
        tall = height >= 20
        first = max(0, min(self.cursor - 1, len(ROWS) - 5)) if tall else self.cursor
        last = min(len(ROWS), first + (5 if tall else 1))
        lines.append(f"    ↑ {first} more" if first else "" if tall else None)
        for i in range(first, last):
            label, description = ROWS[i]
            mark = "❯" if i == self.cursor else " "
            if description is None:
                lines.append(f"  {mark} {label}")
                continue
            name = label + (" ✔" if label == self.model else "")
            lead = f"  {mark} {i + 1}.  {name:<22} "
            wrapped = textwrap.wrap(description, max(10, width - len(lead)))
            lines.append(lead + wrapped[0])
            lines += [" " * len(lead) + more for more in wrapped[1:]]
        hidden = len(ROWS) - last
        lines.append(f"    ↓ {hidden} more" if hidden else None)
        lines += ["", "", "  ◐ Medium effort (default) ←/→ to adjust", ""]
        lines += self.wrap("↑/↓ to navigate · s to use this session only · enter to save · esc to cancel", width)
        return [line for line in lines if line is not None]

    def confirm(self, width: int) -> list[str]:
        label = ROWS[self.cursor][0]
        lines = ["  Switch model?"]
        lines += self.wrap("Your next response will be slower and use more tokens", width)
        lines.append("")
        lines += self.wrap("This conversation is cached for the current model. "
                           f"Switching to {label} means the full history gets re-read.", width)
        lines += ["", f"  ❯ 1. Yes, switch to {label}", "    2. No, go back", "", "  enter to confirm · esc to cancel"]
        return lines

    def render(self) -> None:
        width, height = self.size()
        if self.mode == "prompt":
            lines = self.transcript + ["", "─" * width, f"❯\xa0{self.typed}", "─" * width]
            if self.status:
                lines.append(f"  /home/x  [{self.model} | ctx:1%]")
            shown = lines[-height:]
        else:
            dialog = self.picker(width, height) if self.mode == "picker" else self.confirm(width)
            shown = (self.transcript[-2:] + ["▔" * width] + dialog)[:height]
        out = "\x1b[2J\x1b[H" + "\r\n".join(line[:width] for line in shown)
        if self.mode == "prompt":
            # The cursor sits in the input box, after what was typed.
            row = max(i for i, line in enumerate(shown) if line.startswith("❯\xa0"))
            out += f"\x1b[{row + 1};{min(width, 3 + len(self.typed))}H"
        sys.stdout.write(out)
        sys.stdout.flush()

    def say(self, *lines: str) -> None:
        self.transcript += ["", *lines]

    def set_model(self, how: str) -> None:
        self.model = ROWS[self.cursor][0] if self.cursor else "Opus 5.5"
        self.say("❯ /model", f"  ⎿  Set model to {self.model} {how}")
        self.mode = "prompt"

    def key(self, data: bytes) -> None:
        if self.mode == "prompt":
            if data == b"\x1b":
                self.say("INTERRUPTED")
            elif data in (b"\r", b"\n"):
                text, self.typed = self.typed, ""
                if text == "/model":
                    self.mode = "picker"
                    self.cursor = next(i for i, row in enumerate(ROWS) if row[0] == self.model)
                elif text:
                    self.say(f"❯ {text}")
            elif not data.startswith(b"\x1b"):
                self.typed += data.decode(errors="replace")
        elif self.mode == "picker":
            if data in (b"\x1b[A", b"\x1bOA"):
                self.cursor = max(0, self.cursor - 1)
            elif data in (b"\x1b[B", b"\x1bOB"):
                self.cursor = (self.cursor + 1) % len(ROWS)
            elif data == b"\x1b":
                self.say("❯ /model", f"  ⎿  Kept model as {self.model}")
                self.mode = "prompt"
            elif ROWS[self.cursor][1] is None:
                pass  # the submenu
            elif data == b"s":
                if self.tokens:
                    self.mode = "confirm"
                else:
                    self.set_model("for this session only")
            elif data == b"\r":
                self.set_model("and saved as your default for new sessions")
        elif self.mode == "confirm":
            if data == b"\x1b":
                self.mode = "picker"
            elif data == b"\r":
                self.set_model("for this session only")


def main() -> None:
    args = sys.argv[1:]
    screen = Screen(args[0], "--tokens" in args, "--no-status" not in args)
    fd = sys.stdin.fileno()
    saved = termios.tcgetattr(fd)
    tty.setraw(fd)
    wake_read, wake_write = os.pipe()
    signal.signal(signal.SIGWINCH, lambda *_: os.write(wake_write, b"w"))
    try:
        while True:
            screen.render()
            ready, _, _ = select.select([fd, wake_read], [], [])
            if wake_read in ready:
                os.read(wake_read, 64)
            if fd in ready:
                data = os.read(fd, 1024)
                if not data or data == b"\x03":
                    return
                screen.key(data)
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, saved)


if __name__ == "__main__":
    main()
