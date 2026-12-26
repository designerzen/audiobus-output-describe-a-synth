// @ts-expect-error Worker DSP module is native JS.
import { preparePatch } from "../../public/describe-synth/patch.js";
import type { PreparedPatch } from "./types.js";

export type StarterPresetId = "cello" | "glass-bell" | "sub-bass" | "tape-pad";

export const STARTER_PRESETS: Array<{ id: StarterPresetId; label: string; description: string }> = [
  { id: "cello", label: "Warm Cello", description: "Warm bowed wooden cello" },
  { id: "glass-bell", label: "Glass Bell", description: "Crystal glass bell chime" },
  { id: "sub-bass", label: "Deep Sub", description: "Deep analog sub bass" },
  { id: "tape-pad", label: "Tape Pad", description: "Dreamy airy vinyl tape pad" },
];

/** Pure local math synthesis for instant zero-download starter instruments. */
export function createStarterPatch(id: StarterPresetId = "cello"): PreparedPatch {
  const sr = 44100;
  const duration = id === "glass-bell" ? 2.2 : 2.0;
  const length = Math.floor(sr * duration);
  const pcm = new Float32Array(length);

  if (id === "cello") {
    const f0 = 220; // A3
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.08) * (1 - 0.08 * Math.exp(-t * 3));
      const phaseVib = 0.04 * Math.sin(2 * Math.PI * 5.2 * t) * Math.min(1, t / 0.35);
      let s = 0;
      const amps = [1.0, 0.72, 0.45, 0.34, 0.22, 0.14, 0.09, 0.05];
      for (let h = 0; h < amps.length; h++) {
        const freq = f0 * (h + 1);
        s += amps[h] * Math.sin(2 * Math.PI * freq * t + phaseVib * (h + 1) + h * 0.4);
      }
      // Subtle bow rosin air on attack
      const bow = Math.exp(-t * 14) * 0.04 * Math.sin(2 * Math.PI * 1970 * t);
      pcm[i] = (s * 0.28 + bow) * env;
    }
    const patch: PreparedPatch = preparePatch(pcm, sr, "Warm bowed wooden cello", 101, "factory-starter-synth");
    patch.spec.oneShot = false;
    patch.spec.attack = 0.04;
    patch.spec.release = 0.35;
    patch.shaping = { filterType: "lowpass", filterCutoff: 4200, filterResonance: 1.2, reverbMix: 0.18, reverbSize: 1.9 };
    patch.generation = { steps: 0, backend: "Factory Starter" };
    return patch;
  }

  if (id === "glass-bell") {
    const f0 = 523.2511; // C5
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.004) * Math.exp(-t * 2.1);
      const fm = Math.sin(2 * Math.PI * (f0 * 2.756) * t) * Math.exp(-t * 5.5) * 1.4;
      const body = Math.sin(2 * Math.PI * f0 * t + fm);
      const overtone1 = 0.38 * Math.sin(2 * Math.PI * f0 * 2.0 * t) * Math.exp(-t * 3.2);
      const overtone2 = 0.22 * Math.sin(2 * Math.PI * f0 * 3.005 * t) * Math.exp(-t * 4.8);
      const shimmer = 0.14 * Math.sin(2 * Math.PI * f0 * 4.21 * t) * Math.exp(-t * 6.5);
      pcm[i] = (body * 0.55 + overtone1 + overtone2 + shimmer) * env * 0.65;
    }
    const patch: PreparedPatch = preparePatch(pcm, sr, "Crystal glass bell chime", 202, "factory-starter-synth");
    patch.spec.oneShot = true;
    patch.spec.attack = 0.004;
    patch.spec.release = 0.85;
    patch.shaping = { delayMix: 0.22, delayTime: 0.32, delayFeedback: 0.38, reverbMix: 0.28, reverbSize: 2.4 };
    patch.generation = { steps: 0, backend: "Factory Starter" };
    return patch;
  }

  if (id === "sub-bass") {
    const f0 = 130.8128; // C3
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.01);
      const sub = Math.sin(2 * Math.PI * f0 * t);
      const saw1 = Math.sin(2 * Math.PI * f0 * 2 * t) * 0.42 + Math.sin(2 * Math.PI * f0 * 3 * t) * 0.24;
      const det = Math.sin(2 * Math.PI * (f0 * 1.004) * t) * 0.45 + Math.sin(2 * Math.PI * (f0 * 0.996) * t) * 0.45;
      pcm[i] = Math.tanh((sub * 0.8 + saw1 + det * 0.5) * 1.15) * 0.58 * env;
    }
    const patch: PreparedPatch = preparePatch(pcm, sr, "Deep analog sub bass", 303, "factory-starter-synth");
    patch.spec.oneShot = false;
    patch.spec.attack = 0.006;
    patch.spec.release = 0.18;
    patch.shaping = { filterType: "lowpass", filterCutoff: 1100, filterResonance: 2.8, filterEnvAmount: 0.45, decay: 0.35, sustain: 0.72, drive: 0.22, playMode: "mono", glide: 0.05 };
    patch.generation = { steps: 0, backend: "Factory Starter" };
    return patch;
  }

  // tape-pad
  const f0 = 261.6256; // C4
  for (let i = 0; i < length; i++) {
    const t = i / sr;
    const env = Math.min(1, t / 0.18);
    const drift = 1 + 0.0022 * Math.sin(2 * Math.PI * 1.1 * t);
    const v1 = Math.sin(2 * Math.PI * f0 * drift * t);
    const v2 = 0.55 * Math.sin(2 * Math.PI * (f0 * 1.005) * t + 0.7);
    const v3 = 0.55 * Math.sin(2 * Math.PI * (f0 * 0.995) * t + 1.9);
    const fifth = 0.32 * Math.sin(2 * Math.PI * (f0 * 1.5) * drift * t);
    const oct = 0.22 * Math.sin(2 * Math.PI * (f0 * 2.002) * t);
    pcm[i] = (v1 + v2 + v3 + fifth + oct) * 0.24 * env;
  }
  const patch: PreparedPatch = preparePatch(pcm, sr, "Dreamy airy vinyl tape pad", 404, "factory-starter-synth");
  patch.spec.oneShot = false;
  patch.spec.attack = 0.22;
  patch.spec.release = 0.95;
  patch.shaping = { filterType: "lowpass", filterCutoff: 3400, filterResonance: 1.5, unison: 2, unisonDetune: 14, vibratoDepth: 6, vibratoRate: 3.6, reverbMix: 0.36, reverbSize: 2.8, delayMix: 0.16 };
  patch.generation = { steps: 0, backend: "Factory Starter" };
  return patch;
}
