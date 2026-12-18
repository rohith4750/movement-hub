/**
 * Web Audio API synthesizer + optional Web Speech API announcement for the
 * Movement Hub clinic waiting-room TV.
 * No external MP3 files required — works reliably offline on Smart TVs.
 */

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function enableAudioOnFirstInteraction() {
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
}

export function playClinicChime() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Warm, calm clinic triad chime: C5 -> E5 -> G5 -> C6 (soft hospital chime)
    const tones = [
      { freq: 523.25, time: 0.0, duration: 0.55, peak: 0.22 },
      { freq: 659.25, time: 0.2, duration: 0.6, peak: 0.24 },
      { freq: 783.99, time: 0.4, duration: 0.75, peak: 0.26 },
      { freq: 1046.5, time: 0.62, duration: 1.0, peak: 0.14 },
    ];

    tones.forEach(({ freq, time, duration, peak }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + time);

      gain.gain.setValueAtTime(0.0001, now + time);
      gain.gain.linearRampToValueAtTime(peak, now + time + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + time + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + time);
      osc.stop(now + time + duration);
    });
  } catch (err) {
    console.warn("[TV Audio] Chime play error:", err);
  }
}

export function announcePatientCall(patientName: string, therapistName: string, roomOrBay: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    // Clean "D." initial so TTS reads smoothly rather than pausing weirdly
    const spokenPatient = patientName.replace(/\b([A-Za-z])\.$/, "$1");
    const text = `${spokenPatient}, please proceed to ${therapistName} in ${roomOrBay}.`;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-IN";
    utter.rate = 0.92;
    utter.pitch = 1.0;
    utter.volume = 0.95;

    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang === "en-IN") ||
      voices.find((v) => v.lang.startsWith("en-") && /female|google|samantha|natural/i.test(v.name)) ||
      voices.find((v) => v.lang.startsWith("en"));
    if (preferred) utter.voice = preferred;

    // Slight delay so speech starts just after the chime peaks
    setTimeout(() => {
      try {
        window.speechSynthesis.speak(utter);
      } catch {
        // ignore speech failure on restricted TV browsers
      }
    }, 850);
  } catch {
    // speech synthesis optional on TV browsers
  }
}
