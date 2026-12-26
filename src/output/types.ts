export type FilterType = "off" | "lowpass" | "bandpass" | "highpass";
export type PlayMode = "poly" | "mono" | "legato";

export type SynthShaping = {
  decay: number;
  sustain: number;
  transpose: number;
  detune: number;
  pitchBendRange: number;
  playMode: PlayMode;
  glide: number;
  reverse: boolean;
  trimStart: number;
  trimEnd: number;
  crossfadeLoop: number;
  unison: number;
  unisonDetune: number;
  unisonSpread: number;
  vibratoRate: number;
  vibratoDepth: number;
  filterType: FilterType;
  filterCutoff: number;
  filterResonance: number;
  filterEnvAmount: number;
  velocitySensitivity: number;
  drive: number;
  delayTime: number;
  delayFeedback: number;
  delayMix: number;
  reverbSize: number;
  reverbMix: number;
  volume: number;
};

export type SoundSpec = {
  prompt: string;
  attack: number;
  release: number;
  oneShot: boolean;
  semanticPrompt?: string;
  suggestedCutoff?: number;
  suggestedReverb?: number;
};

export type PreparedPatch = {
  version: 1;
  description: string;
  sampleRate: number;
  pcm: Float32Array;
  rootFrequency: number;
  confidence: number;
  mode: "sample" | "pitched-texture" | "source-texture";
  originalPcm?: Float32Array;
  pitchEmphasis?: number;
  similarity?: number;
  ranking?: string;
  generation?: { steps: number; backend: string; offload?: string; durationSeconds?: number };
  shaping?: Partial<SynthShaping>;
  loopStart: number;
  loopEnd: number;
  spec: SoundSpec;
  seed: number;
  model: string;
};

export type SavedPatch = Omit<PreparedPatch, "pcm" | "originalPcm"> & { pcm16: string; originalPcm16?: string };
export type PipelineRequest = {
  audio?: Float32Array;
  text?: string;
  candidateCount?: number;
  seeds?: number[];
  backendUrl?: string;
  durationSeconds?: number;
  steps?: number;
};
export type PipelineUpdate = { stage: string; message: string; progress?: number; transcript?: string; candidates?: PreparedPatch[] };
export interface SpeechSession {
  push(audio: Float32Array): void;
  finish(audio: Float32Array): Promise<string>;
  cancel(): void;
}
export interface PatchPipeline {
  startSpeech?(update: (text: string) => void): SpeechSession;
  prepare(request: PipelineRequest, signal: AbortSignal, update: (value: PipelineUpdate) => void): Promise<PreparedPatch>;
}

export type NoteCommand = {
  type: string;
  number: number;
  velocity?: number;
  channel?: number;
  value?: number;
  pitchBend?: number;
};
