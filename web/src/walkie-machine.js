// Walkie-talkie mode's state machine, kept free of the browser so it can be
// tested on its own. The panel (walkie.js) passes in the real effects: the
// mic, the hub's Whisper route, the outbox and the shared audio player.
//
// One talk button. A press opens the mic. Released after HOLD_MS or more,
// it was press-and-hold: the recording stops and goes. Released sooner, it
// was a tap: recording goes on until the next tap. A press the system takes
// away (pointercancel, as iOS does on some long presses) also switches to
// tap, so speech is never cut off or sent early.
//
// The words go through the outbox like a typed message. Once the hub has
// it, every message the agent sends after it is read aloud, until the mode
// is left. A press while a reply is playing stops it first (barge-in).

export const HOLD_MS = 350;

// Phases: idle | starting | listening | transcribing | sending | waiting |
// speaking | blocked (the reply needs a tap to play) | off (mode left).
//
// deps:
//   agent, owner          the agent's handle; the player's conversation key
//   open(onFail, signal)  -> Promise<{stop() -> Promise<Blob|null>, cancel()}>;
//                            onFail(message) when the recording ends unasked;
//                            signal aborts when the press is called off first
//   transcribe(blob, signal) -> Promise<{text} | {error} | {aborted}>
//   send(text)            -> client id of the outbox message
//   speak(messages)       read these agent messages aloud, in order
//   readFull(message)     read this message in full, in place of its summary
//   resume()              play a reply the browser held back for a tap
//   stopAll()             silence the player if it is busy (barge-in)
//   stopOwn()             silence and drop this conversation's audio (exit)
//   now()                 ms clock
export function createWalkie(deps) {
  // summary: the message last read as a summary, until it is read in full,
  // another one is read, or the owner talks again.
  // reply: the message being read, or the newest one when none is; more: how
  // many wait to be read after it.
  let s = { phase: "idle", mode: null, since: 0, transcript: "", reply: null, note: "", summary: null, more: 0 };
  let opening = null;   // AbortController of a mic still being opened
  let rec = null;       // the open recording
  let stopping = null;  // a recording being stopped: still cancelable
  let upload = null;    // AbortController of the transcription
  let attempt = 0;      // bumped by discard and exit: late results are dropped
  let pressedAt = 0;
  // The last message sent: {clientId, sent, failed, ownId, floor, answered}.
  // floor is the newest message id when it was queued, the fallback when the
  // hub's answer carries no id.
  let pending = null;
  let heard = 0;        // newest agent message id already handled
  const spoken = new Map(); // messages handed to the player, by id
  let reading = null;   // the one the player is on
  let newest = null;    // the newest reply to the last message sent
  let latest = [];      // the thread's messages, as last seen
  const listeners = new Set();
  const set = next => { s = { ...s, ...next }; listeners.forEach(l => l(s)); };
  const off = () => s.phase === "off";
  // Where the mode settles when nothing is under way.
  const rest = () => (pending && !pending.sent && !pending.failed ? "sending"
    : pending?.sent && !pending.answered ? "waiting" : "idle");
  // What the panel shows. The player reads replies in the order of their ids.
  const shown = () => ({ reply: reading ?? newest,
    more: reading ? [...spoken.keys()].filter(id => id > reading.id).length : 0 });
  const talking = () => ["starting", "listening", "transcribing"].includes(s.phase);

  function begin() {
    const mine = ++attempt;
    pressedAt = deps.now();
    reading = null;
    set({ phase: "starting", mode: null, note: "", summary: null, ...shown() });
    // The recording ended by itself (an error, or the recorder stopped):
    // its audio is gone and nothing is sent. It can happen before the
    // recording reaches us below, so the message is kept for that case.
    let broke = null;
    const onFail = message => {
      broke = message;
      if (mine !== attempt || s.phase !== "listening") return;
      attempt++;
      rec = null;
      set({ phase: rest(), mode: null, note: message });
    };
    const controller = new AbortController();
    opening = controller;
    const opened = () => { if (opening === controller) opening = null; };
    deps.open(onFail, controller.signal).then(r => {
      opened();
      if (mine !== attempt) { r.cancel(); return; }
      if (broke) { r.cancel(); set({ phase: rest(), mode: null, note: broke }); return; }
      rec = r;
      set({ phase: "listening", since: deps.now() });
    }, error => {
      opened();
      if (mine !== attempt) return;
      set({ phase: rest(), mode: null, note: error?.message || "Could not open the microphone." });
    });
  }

  async function finish() {
    const r = rec;
    if (!r) return;
    rec = null;
    stopping = r;
    const mine = attempt;
    set({ phase: "transcribing" });
    const blob = await r.stop();
    if (stopping === r) stopping = null;
    if (mine !== attempt) return;
    if (!blob) { set({ phase: rest(), mode: null, note: "Nothing was recorded." }); return; }
    const controller = new AbortController();
    upload = controller;
    const result = await deps.transcribe(blob, controller.signal);
    if (upload === controller) upload = null;
    if (mine !== attempt || result.aborted) return;
    if (result.error) { set({ phase: rest(), mode: null, note: result.error }); return; }
    const text = (result.text || "").trim();
    if (!text) { set({ phase: rest(), mode: null, note: "No speech heard. Nothing sent." }); return; }
    const floor = Math.max(0, ...latest.filter(m => typeof m.id === "number").map(m => m.id));
    pending = { clientId: deps.send(text), sent: false, failed: false, ownId: null, floor, answered: false };
    heard = Math.max(heard, floor);
    newest = null;
    set({ phase: "sending", mode: null, transcript: text, note: "", ...shown() });
  }

  const api = {
    state: () => s,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },

    // The talk button went down (or a key pressed it).
    press() {
      if (off() || s.phase === "starting" || s.phase === "transcribing") return;
      if (s.phase === "listening") { if (s.mode === "tap") finish(); return; }
      if (s.phase === "blocked") { deps.resume(); return; }
      // Barge-in: never record over the reply. Nothing else touches audio
      // here: on iOS, playing a sound (even the silent unlock) or using
      // speechSynthesis as the mic opens cut walkie recordings to under a
      // second (#1056), so audio is unlocked when the mode is entered.
      deps.stopAll();
      begin();
    },

    // The talk button came up: a hold ends here, a tap goes on.
    release() {
      if (s.mode || !(s.phase === "starting" || s.phase === "listening")) return;
      // Still waiting for the mic (a permission prompt): keep listening.
      if (s.phase === "starting") { set({ mode: "tap" }); return; }
      if (deps.now() - pressedAt >= HOLD_MS) { set({ mode: "hold" }); finish(); }
      else set({ mode: "tap" });
    },

    // The system took the press away: keep recording until a tap.
    cancelHold() {
      if (!s.mode && (s.phase === "starting" || s.phase === "listening")) set({ mode: "tap" });
    },

    // A keyboard press (Enter or Space): always tap-to-start, tap-to-send.
    tap() {
      if (s.phase === "listening") { finish(); return; }
      api.press();
      if (s.phase === "starting") set({ mode: "tap" });
    },

    // The recording reached its time limit.
    limit() { if (s.phase === "listening") finish(); },

    // Throw the recording away.
    discard() {
      if (s.phase !== "starting" && s.phase !== "listening") return;
      attempt++;
      opening?.abort();
      opening = null;
      rec?.cancel();
      rec = null;
      set({ phase: rest(), mode: null, note: "Recording discarded. Nothing sent." });
    },

    // What the outbox reported for a message.
    settled({ clientId, ok, status, kind, reason, messageId }) {
      if (off() || !pending || clientId !== pending.clientId) return;
      if (ok && status === "cancelled") {
        pending = null;
        set({ phase: rest(), note: "Cancelled. Nothing was sent." });
      } else if (ok) {
        pending.sent = true;
        // Typed into the pane (or maybe): only then can the agent answer it.
        pending.typed = status === "delivered" || status === "unknown";
        pending.ownId = typeof messageId === "number" ? messageId : null;
        set({ note: status === "delivered" ? ""
          : status === "held" ? `Waiting: ${reason || "held"}. The hub delivers it when the agent is ready.`
          : `Outcome unknown: ${reason || status}. The agent may have it.`,
          phase: s.phase === "sending" ? "waiting" : s.phase });
        // The outbox refreshes before it reports, so a reply may already be here.
        api.messages(latest);
      } else if (kind === "transient") {
        set({ note: `Not sent yet: ${reason}. The outbox will try again.` });
      } else {
        pending.failed = true;
        set({ note: `Not sent: ${reason}. It waits in the outbox.`, phase: s.phase === "sending" ? "idle" : s.phase });
      }
    },

    // The thread's messages changed.
    messages(list) {
      latest = list;
      if (off() || !pending) return;
      // The hub's row for our message settles it too, whichever tab sent it:
      // another tab may win the outbox's send lock, or retry it after this
      // tab saw it fail, and only that tab hears back. The hub retries a
      // message in its own row, so the row's status is the final word.
      if (!pending.sent) {
        const row = list.find(m => typeof m.id === "number" && m.sender === "owner"
          && m.client_id === pending.clientId && ["delivered", "unknown", "held"].includes(m.status));
        if (!row) return;
        pending.sent = true;
        pending.failed = false;
        pending.ownId = row.id;
        pending.typed = row.status !== "held" && row.status !== "pending";
        set({ note: row.status === "unknown" ? "Outcome unknown: the agent may have it."
          : row.status === "held" ? "Waiting: the hub delivers it when the agent is ready." : "",
          phase: s.phase === "sending" || (s.phase === "idle" && !pending.answered) ? "waiting" : s.phase });
      }
      if (!pending.sent) return;
      // A held message has not reached the agent: nothing it says yet is the
      // reply. A cancelled one never will. Once typed, only what the agent
      // wrote after that is the reply.
      const own = pending.ownId == null ? null : list.find(m => m.id === pending.ownId);
      if (own?.status === "cancelled" || own?.status === "failed") {
        const note = own.status === "cancelled" ? "Cancelled. Nothing was sent."
          : `Not delivered: ${own.delivery_error || "failed"}.`;
        pending = null;
        set({ phase: rest(), note });
        return;
      }
      if (own) pending.typed = own.status !== "held" && own.status !== "pending";
      if (!pending.typed) return;
      const since = typeof own?.typed_at === "number" ? own.typed_at : null;
      const floor = Math.max(pending.ownId ?? pending.floor, heard);
      const fresh = list.filter(m => typeof m.id === "number" && m.id > floor && m.sender === deps.agent && m.content
          && (since === null || (typeof m.ts === "number" && m.ts >= since)))
        .sort((x, y) => x.id - y.id);
      if (!fresh.length) return;
      heard = fresh[fresh.length - 1].id;
      pending.answered = true;
      newest = fresh[fresh.length - 1];
      // The owner is talking again: show the reply, never read over them.
      if (talking()) { set(shown()); return; }
      fresh.forEach(m => spoken.set(m.id, m));
      // A reply still waiting for a tap stays that way: these queue behind it.
      set({ phase: s.phase === "blocked" ? "blocked" : "speaking", note: "", ...shown() });
      deps.speak(fresh);
    },

    // Hear the message behind the last summary in full.
    readFull() {
      if (off() || talking() || !s.summary) return;
      deps.readFull(s.summary);
    },

    // The shared player changed: {id, phase, owner, brief}.
    speech(p) {
      if (off() || talking()) return;
      const ours = p.owner === deps.owner && spoken.has(p.id);
      reading = ours && p.phase !== "idle" ? spoken.get(p.id) : null;
      const view = shown();
      // The offer to read in full goes with the message on screen.
      const summary = reading ? (p.brief ? reading : null) : s.summary === view.reply ? s.summary : null;
      if (summary !== s.summary || view.reply !== s.reply || view.more !== s.more) set({ summary, ...view });
      if (ours && p.phase === "blocked") set({ phase: "blocked" });
      else if (ours && (p.phase === "loading" || p.phase === "playing")) set({ phase: "speaking" });
      else if (s.phase === "speaking" || s.phase === "blocked") set({ phase: rest() });
    },

    // Leave the mode: drop the recording and the transcription, stop the
    // reply. A message already in the outbox still goes.
    exit() {
      if (off()) return;
      attempt++;
      opening?.abort();
      opening = null;
      rec?.cancel();
      rec = null;
      stopping?.cancel(); // a stop still waiting on the recorder
      stopping = null;
      upload?.abort();
      upload = null;
      deps.stopOwn();
      set({ phase: "off" });
    },
  };
  return api;
}
