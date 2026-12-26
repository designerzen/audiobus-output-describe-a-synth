import type { SynthShaping } from "./types.js";

export const DEFAULT_SHAPING: SynthShaping = {
  decay: 0.25,
  sustain: 1,
  transpose: 0,
  detune: 0,
  pitchBendRange: 2,
  playMode: "poly",
  glide: 0.06,
  reverse: false,
  trimStart: 0,
  trimEnd: 1,
  crossfadeLoop: 0.035,
  unison: 1,
  unisonDetune: 12,
  unisonSpread: 0.6,
  vibratoRate: 5.5,
  vibratoDepth: 0,
  filterType: "off",
  filterCutoff: 14000,
  filterResonance: 1,
  filterEnvAmount: 0,
  velocitySensitivity: 0.85,
  drive: 0,
  delayTime: 0.28,
  delayFeedback: 0.35,
  delayMix: 0,
  reverbSize: 1.8,
  reverbMix: 0,
  volume: 0.75,
};

export function resolveShaping(partial?: Partial<SynthShaping>): SynthShaping {
  return { ...DEFAULT_SHAPING, ...(partial ?? {}) };
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function midiToNoteName(midi: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  return `${NOTE_NAMES[clamped % 12]}${Math.floor(clamped / 12) - 1}`;
}

export function frequencyToNoteInfo(frequency: number): { midi: number; name: string; cents: number } {
  if (!Number.isFinite(frequency) || frequency <= 0) return { midi: 60, name: "C4", cents: 0 };
  const exact = 69 + 12 * Math.log2(frequency / 440);
  const midi = Math.round(exact);
  const cents = Math.round((exact - midi) * 100) || 0;
  return { midi, name: midiToNoteName(midi), cents };
}

/** Encode mono Float32 PCM into a standard 16-bit RIFF/WAVE file buffer for DAW export. */
export function encodeWav(pcm: Float32Array, sampleRate = 44100): ArrayBuffer {
  const dataBytes = pcm.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeStr = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // PCM format
  view.setUint16(22, 1, true);  // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true);  // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < pcm.length; i++) {
    const sample = Number.isFinite(pcm[i]) ? Math.max(-1, Math.min(1, pcm[i])) : 0;
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  return buffer;
}

/** Soft-clipping tanh saturation curve for warm harmonic drive. */
export function createDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const k = 1 + Math.max(0, Math.min(1, amount)) * 22;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  return curve;
}

/** Synthesize a stereo algorithmic reverb impulse response completely on-device. */
export function createReverbImpulse(context: AudioContext, durationSeconds = 1.8): AudioBuffer {
  const sampleRate = context.sampleRate || 44100;
  const duration = Math.max(0.2, Math.min(4.5, durationSeconds));
  const length = Math.max(1024, Math.floor(sampleRate * duration));
  const buffer = context.createBuffer(2, length, sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = new Float32Array(length);
    let seed = channel === 0 ? 0x243f6a88 : 0x85a308d3;
    let lp = 0;
    const damp = 0.25;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = (seed / 2147483648) - 1;
      lp += damp * (white - lp);
      const t = i / length;
      const env = Math.pow(1 - t, 2.6);
      // Subtle early reflections boost in first 40ms
      const early = i < sampleRate * 0.04 ? (i % Math.floor(sampleRate * (0.009 + channel * 0.0023)) < 3 ? 0.5 : 0.15) : 1;
      data[i] = (white * 0.35 + lp * 0.65) * env * early * 0.55;
    }
    buffer.copyToChannel(data, channel);
  }
  return buffer;
}

/** Decode any browser-supported audio file (WAV, MP3, OGG, FLAC, M4A) to 44.1 kHz mono PCM. */
export async function decodeAudioFileToMonoPcm(
  blob: Blob,
  targetSampleRate = 44100,
  maxSeconds = 12,
): Promise<Float32Array> {
  const sourceContext = new AudioContext();
  try {
    const decoded = await sourceContext.decodeAudioData(await blob.arrayBuffer());
    const clampedDuration = Math.min(decoded.duration, maxSeconds);
    const frameCount = Math.max(1, Math.ceil(clampedDuration * targetSampleRate));
    const offline = new OfflineAudioContext(1, frameCount, targetSampleRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0, 0, clampedDuration);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0).slice();
  } finally {
    await sourceContext.close();
  }
}

export const INSPIRATION_PROMPTS = [
  "Warm bowed wooden cello",
  "Glass crystal bell chime",
  "Deep analog sci-fi bass",
  "Dreamy vinyl tape pad",
  "Metallic thunderous roar",
  "Crisp wooden kalimba pluck",
];

export const SURPRISE_PROMPTS = [
  "A harp strung with frozen ice crystals, delicate pluck",
  "An ancient brass horn echoing inside a deep stone cavern",
  "A purring mechanical clockwork music box with warm felt hammers",
  "Shattering stained glass slowed into a shimmering ambient pad",
  "A warm wooden bassoon blended with a soft analog synthesizer",
  "Thunder rolling over distant ocean waves, sustained texture",
  "A crisp ceramic marimba struck with rubber mallets",
  "A playful dog bark with punchy close acoustics",
  "A singing Tibetan bronze bowl with long harmonic overtones",
  "A dusty vintage electric piano with gentle tape warble",
  "A futuristic sci-fi plasma bass with growling sub harmonics",
  "A bamboo wind flute breathing softly in a quiet forest",
];
