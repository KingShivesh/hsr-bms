export function createFeedbackEngine({ AudioContext, vibrate, allowed, reducedMotion, now = () => performance.now() }) {
  let audio, last = -Infinity, closed = false;
  const seen = new Set();
  async function unlock() {
    if (closed) return;
    try { if (AudioContext) { audio ||= new AudioContext(); if (audio.state === "suspended") await audio.resume(); } } catch { /* Output is optional, never a POS dependency. */ }
  }
  async function play(type = "add", key) {
    if (closed || !allowed() || (key && seen.has(key))) return;
    if (key) { seen.add(key); if (seen.size > 100) seen.delete(seen.values().next().value); }
    if (type === "add" && now() - last < 100) return;
    last = now();
    await unlock();
    if (closed || !allowed()) return;
    try {
      if (audio?.state === "running") {
        const oscillator = audio.createOscillator(), gain = audio.createGain();
        oscillator.frequency.value = { add: 520, order: 620, payment: 780, attention: 440 }[type] || 520;
        gain.gain.setValueAtTime(0.025, audio.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.08);
        oscillator.connect(gain); gain.connect(audio.destination);
        oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
        oscillator.start(); oscillator.stop(audio.currentTime + 0.08);
      }
    } catch { /* Unsupported audio must not affect a confirmed action. */ }
    try { if (!reducedMotion()) vibrate?.(type === "payment" ? [15, 25, 15] : 10); } catch { /* iOS and some browsers do not support vibration. */ }
  }
  return { play, unlock, close() { closed = true; try { audio?.close()?.catch?.(() => {}); } catch { /* Already closed. */ } audio = null; seen.clear(); } };
}
