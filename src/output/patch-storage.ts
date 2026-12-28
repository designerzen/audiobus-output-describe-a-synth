import type { FilterType, PlayMode, PreparedPatch, SavedPatch, SynthShaping } from "./types.js";

const FILTER_TYPES: FilterType[] = ["off", "lowpass", "bandpass", "highpass"];
const PLAY_MODES: PlayMode[] = ["poly", "mono", "legato"];

function inRange(value: unknown, min: number, max: number): boolean {
  return value === undefined || (typeof value === "number" && Number.isFinite(value) && value >= min && value <= max);
}

export function validateShaping(shaping: unknown): Partial<SynthShaping> | undefined {
  if (shaping === undefined) return undefined;
  if (!shaping || typeof shaping !== "object" || Array.isArray(shaping)) {
    throw new Error("Invalid instrument shaping settings.");
  }
  const s = shaping as Record<string, unknown>;
  if (
    !inRange(s.decay, 0.005, 5) ||
    !inRange(s.sustain, 0, 1) ||
    !inRange(s.transpose, -24, 24) ||
    !inRange(s.detune, -100, 100) ||
    !inRange(s.pitchBendRange, 1, 24) ||
    (s.playMode !== undefined && !PLAY_MODES.includes(s.playMode as PlayMode)) ||
    !inRange(s.glide, 0, 1) ||
    (s.reverse !== undefined && typeof s.reverse !== "boolean") ||
    !inRange(s.trimStart, 0, 0.95) ||
    !inRange(s.trimEnd, 0.05, 1) ||
    !inRange(s.crossfadeLoop, 0, 0.15) ||
    !inRange(s.unison, 1, 3) ||
    !inRange(s.unisonDetune, 0, 50) ||
    !inRange(s.unisonSpread, 0, 1) ||
    !inRange(s.vibratoRate, 0.1, 15) ||
    !inRange(s.vibratoDepth, 0, 100) ||
    (s.filterType !== undefined && !FILTER_TYPES.includes(s.filterType as FilterType)) ||
    !inRange(s.filterCutoff, 60, 20000) ||
    !inRange(s.filterResonance, 0.5, 18) ||
    !inRange(s.filterEnvAmount, -1, 1) ||
    !inRange(s.velocitySensitivity, 0, 1) ||
    !inRange(s.drive, 0, 1) ||
    !inRange(s.delayTime, 0.04, 1) ||
    !inRange(s.delayFeedback, 0, 0.85) ||
    !inRange(s.delayMix, 0, 1) ||
    !inRange(s.reverbSize, 0.2, 4) ||
    !inRange(s.reverbMix, 0, 1) ||
    !inRange(s.volume, 0, 1.5)
  ) {
    throw new Error("Invalid instrument shaping parameter range.");
  }
  if (typeof s.trimStart === "number" && typeof s.trimEnd === "number" && s.trimStart >= s.trimEnd) {
    throw new Error("Invalid instrument trim range.");
  }
  return s as Partial<SynthShaping>;
}

function encode(pcm: Float32Array): string {
  const bytes = new Uint8Array(pcm.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < pcm.length; i++) {
    if (!Number.isFinite(pcm[i])) throw new Error("Invalid audio samples.");
    view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), true);
  }
  let binary = "";
  for (let start = 0; start < bytes.length; start += 8192) binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
  return btoa(binary);
}

export function savePatch(patch: PreparedPatch): SavedPatch {
  const { pcm, originalPcm, ...metadata } = patch;
  return { ...metadata, pcm16: encode(pcm), ...(originalPcm ? { originalPcm16: encode(originalPcm) } : {}) };
}

function decode(encoded: string): Float32Array {
  if (typeof encoded !== "string" || encoded.length > 2_000_000) throw new Error("Invalid saved audio.");
  const binary = atob(encoded);
  if (binary.length % 2 || binary.length < 8820) throw new Error("Invalid saved audio.");
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Float32Array.from({ length: bytes.length / 2 }, (_, i) => view.getInt16(i * 2, true) / 32767);
}

export function restorePatch(value: unknown): PreparedPatch {
  const patch = value as SavedPatch;
  if (!patch || patch.version !== 1 || typeof patch.pcm16 !== "string" || patch.pcm16.length > 2_000_000 ||
    typeof patch.description !== "string" || patch.description.length > 1500 ||
    !Number.isFinite(patch.rootFrequency) || patch.rootFrequency < 20 || patch.rootFrequency > 20000 ||
    patch.sampleRate !== 44100 || !patch.spec || !Number.isFinite(patch.spec.attack) ||
    patch.spec.attack < 0 || patch.spec.attack > 2 || !Number.isFinite(patch.spec.release) ||
    patch.spec.release < 0.005 || patch.spec.release > 5 || typeof patch.spec.oneShot !== "boolean" ||
    !["sample", "pitched-texture", "source-texture"].includes(patch.mode) || !Number.isFinite(patch.confidence) ||
    (patch.pitchEmphasis !== undefined && (!Number.isFinite(patch.pitchEmphasis) || patch.pitchEmphasis < 0 || patch.pitchEmphasis > 1)) ||
    (patch.similarity !== undefined && (!Number.isFinite(patch.similarity) || Math.abs(patch.similarity) > 1)) ||
    (patch.spec.prompt !== undefined && (typeof patch.spec.prompt !== "string" || patch.spec.prompt.length > 2500)) ||
    !Number.isFinite(patch.loopStart) || !Number.isFinite(patch.loopEnd)) {
    throw new Error("This is not a valid Describe a Synth instrument file.");
  }
  const shaping = validateShaping(patch.shaping);
  const pcm = decode(patch.pcm16);
  const originalPcm = patch.originalPcm16 === undefined ? undefined : decode(patch.originalPcm16);
  const duration = pcm.length / patch.sampleRate;
  if (patch.loopStart < 0 || patch.loopStart >= patch.loopEnd || patch.loopEnd > duration) throw new Error("Invalid instrument loop region.");
  const { pcm16: _pcm16, originalPcm16: _original, ...metadata } = patch;
  return { ...metadata, ...(shaping ? { shaping } : {}), pcm, originalPcm };
}
