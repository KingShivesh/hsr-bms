import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FeedbackContext } from "./feedbackContext.js";
import { createFeedbackEngine } from "./feedbackEngine.js";
import "./counter-feedback.css";

export default function FeedbackProvider({ children }) {
  const key = `hsr:counter-feedback:${localStorage.getItem("role")}:${localStorage.getItem("username")}`;
  const [enabled, setEnabled] = useState(() => { try { return localStorage.getItem(key) === "on"; } catch { return false; } });
  const enabledRef = useRef(enabled), engine = useRef(null);
  const available = !!(window.AudioContext || window.webkitAudioContext || navigator.vibrate);
  useEffect(() => {
    const changed = event => { if (event.key !== null && event.key !== key) return; const next = event.key === key && event.newValue === "on"; enabledRef.current = next; setEnabled(next); };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [key]);
  useEffect(() => {
    const output = createFeedbackEngine({ AudioContext: window.AudioContext || window.webkitAudioContext,
      vibrate: navigator.vibrate?.bind(navigator), allowed: () => enabledRef.current && !document.hidden,
      reducedMotion: () => matchMedia("(prefers-reduced-motion: reduce)").matches });
    engine.current = output;
    const unlock = () => { if (enabledRef.current && !document.hidden) output.unlock(); };
    window.addEventListener("pointerdown", unlock); window.addEventListener("keydown", unlock);
    return () => { window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock); output.close(); if (engine.current === output) engine.current = null; };
  }, []);
  const toggle = useCallback(() => {
    const next = !enabledRef.current; enabledRef.current = next; setEnabled(next);
    try { localStorage.setItem(key, next ? "on" : "off"); } catch { /* The setting still works for this visit. */ }
    if (next) engine.current?.unlock();
  }, [key]);
  const play = useCallback((type, id) => { void engine.current?.play(type, id); }, []);
  const value = useMemo(() => ({ enabled, available, toggle, play }), [enabled, available, toggle, play]);
  return <FeedbackContext.Provider value={value}>{children}</FeedbackContext.Provider>;
}
