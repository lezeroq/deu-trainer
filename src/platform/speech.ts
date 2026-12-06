// The browser's speech synthesis as the app's Speech (src/app/ports.ts): the German voice, found as app.js's
// findVoice finds it when this is made and again whenever the list of voices changes, before the app's listeners
// hear of it; `speak` as app.js speaks. Without speechSynthesis there is no voice and no listener.
import type { Speech } from "../app/ports.ts";

export function browserSpeech(): Speech {
  const synth = "speechSynthesis" in window ? window.speechSynthesis : null;
  let voice: SpeechSynthesisVoice | null = null;
  const listeners: (() => void)[] = [];
  function findVoice(voices: SpeechSynthesisVoice[]): void {
    voice = voices.find((v) => v.lang === "de-DE") || voices.find((v) => /^de\b|^de[-_]/i.test(v.lang)) || null;
  }
  if (synth) {
    findVoice(synth.getVoices());
    synth.addEventListener?.("voiceschanged", () => {
      findVoice(synth.getVoices());
      for (const fn of listeners) fn();
    });
  }
  return {
    hasVoice: () => !!voice,
    speak(text) {
      if (!voice || !text) return;
      synth!.cancel(); // a voice is found only with speechSynthesis
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 0.9;
      synth!.speak(u);
    },
    onVoicesChanged(fn) {
      listeners.push(fn);
    },
  };
}
