// Stand-ins for the phone's hardware, installed before the page's own code.
// Window flags steer them: __holdMic delays the mic grant
// until __releaseMic() or __denyMic(), __recThrow makes
// the recorder fail ("ctor" or "start"), __stopThrow makes stop() throw, __playMs sets how long audio plays,
// __sound is what a recording holds, __audio is the player's element,
// __blockPlay refuses playback like an autoplay policy, __holdStop keeps the
// recorder's stop event until __releaseStop(). __recorder is the latest
// recorder. A track counts in __micStops once, like a real one; __track is
// the latest, an EventTarget, so a test can fire "mute" on it. __audioLog
// lists, in order, what touches the audio session: mic opens, plays (silent
// or not), pauses and speechSynthesis calls.
export function stubs() {
  Object.assign(window, { __plays: [], __micStops: 0, __recStarts: 0, __pauses: 0, __audioUrls: 0, __revoked: 0, __audioLog: [] });
  const stream = () => {
    let ended = false;
    const track = new EventTarget();
    track.stop = () => { if (!ended) { ended = true; window.__micStops++; } };
    window.__track = track;
    return { getTracks: () => [track] };
  };
  if (typeof speechSynthesis !== "undefined") {
    const synth = speechSynthesis, speak = synth.speak.bind(synth), cancel = synth.cancel.bind(synth);
    synth.speak = u => { window.__audioLog.push("synth-speak"); return speak(u); };
    synth.cancel = () => { window.__audioLog.push("synth-cancel"); return cancel(); };
  }
  navigator.mediaDevices.getUserMedia = () => (window.__audioLog.push("mic"), window.__holdMic)
    ? new Promise((resolve, reject) => {
      window.__releaseMic = () => resolve(stream());
      window.__denyMic = () => reject(new DOMException("denied", "NotAllowedError"));
    })
    : Promise.resolve(stream());
  window.MediaRecorder = class {
    static isTypeSupported(type) { return type === "audio/mp4"; } // as on iOS Safari
    constructor(s, options) {
      if (window.__recThrow === "ctor") throw new DOMException("no recorder", "NotSupportedError");
      this.mimeType = options?.mimeType || ""; this.state = "inactive";
      window.__recorder = this;
    }
    start() {
      if (window.__recThrow === "start") throw new DOMException("cannot start", "InvalidStateError");
      window.__recStarts++; this.state = "recording";
    }
    stop() {
      if (window.__stopThrow) throw new DOMException("cannot stop", "InvalidStateError");
      this.state = "inactive";
      const flush = () => { this.ondataavailable?.({ data: new Blob([window.__sound || "fake-m4a"], { type: "audio/mp4" }) }); this.onstop?.(); };
      if (window.__holdStop) { window.__releaseStop = flush; return; }
      this.ondataavailable?.({ data: new Blob([window.__sound || "fake-m4a"], { type: "audio/mp4" }) });
      setTimeout(() => this.onstop?.(), 0);
    }
  };
  const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  window.__silent = new Set(); // the silent WAVs that unlock audio
  URL.createObjectURL = blob => {
    const url = create(blob);
    if (blob.type === "audio/wav") window.__silent.add(url); else window.__audioUrls++;
    return url;
  };
  URL.revokeObjectURL = url => { window.__revoked++; return revoke(url); };
  // Keep the fake audio from loading: Chrome would fire "error" on its bytes.
  Object.defineProperty(HTMLMediaElement.prototype, "src", {
    configurable: true, get() { return this.__src || ""; }, set(value) { this.__src = value; },
  });
  HTMLMediaElement.prototype.play = function () {
    window.__audio = this;
    window.__plays.push(this.src);
    window.__audioLog.push(window.__silent.has(this.src) ? "play-silent" : "play");
    if (window.__blockPlay) return Promise.reject(new DOMException("needs a tap", "NotAllowedError"));
    clearTimeout(this.__timer);
    this.__timer = setTimeout(() => this.onended?.(), window.__playMs ?? 50);
    return Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = function () { window.__pauses++; window.__audioLog.push("pause"); clearTimeout(this.__timer); };
}
