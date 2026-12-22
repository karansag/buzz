"""A stand-in for agy 1.6.1's screen, for tests on a real tmux pane.

Draws what agy showed in the #1063 scratch test: the transcript, the input
box between two rules, an optional job line in the panel, the footer and
the status line with the context in tokens. A submitted /compact adds the
"Conversation compacted" line; any other line is echoed into the
transcript. Usage: fake_agy_tui.py TOKENS [JOB]
"""

import os
import shutil
import sys
import termios
import tty

tokens = sys.argv[1] if len(sys.argv) > 1 else "512k"
job = sys.argv[2] if len(sys.argv) > 2 else None
transcript = ["● Ran (./build.sh)", "  ok"]
typed = ""


def draw():
    width = shutil.get_terminal_size().columns
    rule = "─" * width
    lines = list(transcript) + [rule, "> " + typed if typed else ">", rule]
    if job:
        lines += [f"  ● [12:41:51] {job} running", rule]
    footer = "Gemini Neon · medium" + (" · 1 task(s) · /tasks" if job else "")
    lines += ["? for shortcuts" + footer.rjust(width - 15), f"ctx [██░░░░░░░░] 51.2% ({tokens} / 1.0M)"]
    # The cursor sits in the input box, after what was typed.
    row = len(transcript) + 1
    sys.stdout.write("\x1b[2J\x1b[H" + "\r\n".join(line[:width] for line in lines)
                     + f"\x1b[{row + 1};{min(width, 3 + len(typed))}H")
    sys.stdout.flush()


fd = sys.stdin.fileno()
saved = termios.tcgetattr(fd)
tty.setraw(fd)
try:
    draw()
    while True:
        ch = os.read(fd, 1).decode(errors="replace")
        if ch in ("\r", "\n"):
            if typed.strip() == "/compact":
                transcript.append(" Conversation compacted ".center(60, "─"))
                transcript.append("  5 steps summarized · took 1s")
            elif typed:
                transcript.append("> " + typed)
            typed = ""
        elif ch == "\x7f":
            typed = typed[:-1]
        elif ch == "\x03":
            break
        elif ch.isprintable():
            typed += ch
        draw()
finally:
    termios.tcsetattr(fd, termios.TCSADRAIN, saved)
