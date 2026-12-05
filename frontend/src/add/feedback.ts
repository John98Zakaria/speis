let audio: AudioContext | null = null;

export function primeAudio() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
  } catch {
    audio = null;
  }
}

/** A short beep and a buzz, so the user can keep looking at the packages. */
export function scanFeedback() {
  navigator.vibrate?.(60);
  if (audio?.state !== "running") return;
  const start = audio.currentTime;
  const tone = audio.createOscillator();
  const gain = audio.createGain();
  tone.frequency.value = 1320;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.2, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
  tone.connect(gain).connect(audio.destination);
  tone.start(start);
  tone.stop(start + 0.13);
}
