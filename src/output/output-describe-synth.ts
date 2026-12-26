import { recordedBlobToMonoPcm } from "../lib/audio.js";
import { HoldRecorder } from "./hold-recorder.js";
import { LocalPipeline } from "./pipeline-client.js";
import { restorePatch, savePatch } from "./patch-storage.js";
import { GUI_STYLES } from "./gui-styles.js";
import {
  DEFAULT_SHAPING,
  INSPIRATION_PROMPTS,
  SURPRISE_PROMPTS,
  createDriveCurve,
  createReverbImpulse,
  decodeAudioFileToMonoPcm,
  encodeWav,
  frequencyToNoteInfo,
  midiToFrequency,
  resolveShaping,
} from "./dsp-utils.js";
import { enhanceRotaryKnobs } from "./rotary-knob.js";
import { STARTER_PRESETS, createStarterPatch, type StarterPresetId } from "./starter-patches.js";
import { WaveformView } from "./waveform-view.js";
import { PatchBank, type BankEntry } from "./patch-bank.js";
// @ts-expect-error Native worker DSP is also bundled into the Output for instant pitch-emphasis & loop changes.
import { buildPlayablePcm, preparePatch } from "../../public/describe-synth/patch.js";
// @ts-expect-error Native shared local-backend URL validation.
import { loopbackEndpoint } from "../../public/describe-synth/candidates.js";
import type { IAudioOutput } from "./output-interface.js";
import type { FilterType, NoteCommand, PatchPipeline, PipelineUpdate, PlayMode, PreparedPatch, SavedPatch, SpeechSession, SynthShaping } from "./types.js";

export const EVENT_CONFIGURATION_CHANGED = "configurationChanged";
export const EVENT_SYNTH_STATE_CHANGED = "describeSynthStateChanged";
const EVENTS = {
  pointerDown: "pointerdown", pointerUp: "pointerup", pointerCancel: "pointercancel",
  lostCapture: "lostpointercapture", keyDown: "keydown", keyUp: "keyup",
  blur: "blur", visibility: "visibilitychange", click: "click", submit: "submit", change: "change",
} as const;

export interface DescribeSynthOptions {
  audioContext: AudioContext;
  mixer?: AudioNode;
  assetBaseUrl?: string;
  patch?: SavedPatch;
  pipeline?: PatchPipeline;
  candidateCount?: number;
  companionUrl?: string;
}

type Voice = {
  sources: AudioBufferSourceNode[];
  panners: AudioNode[];
  filter?: BiquadFilterNode;
  gain: GainNode;
  channel: number;
  note: number;
  velocity: number;
  held: boolean;
  released: boolean;
  releaseSeconds: number;
  rootFrequency: number;
  baseTranspose: number;
  baseDetune: number;
};

type FxRack = {
  shaper: WaveShaperNode;
  dryGain: GainNode;
  delaySend: GainNode;
  delayNode: DelayNode;
  delayFeedback: GainNode;
  delayFilter: BiquadFilterNode;
  delayWet: GainNode;
  reverbSend: GainNode;
  convolver: ConvolverNode;
  reverbWet: GainNode;
  panner?: StereoPannerNode;
  limiter: DynamicsCompressorNode;
  analyser?: AnalyserNode;
  lfoOsc?: OscillatorNode;
  lfoGain?: GainNode;
  reverbSize: number;
};

type ChannelMidiState = {
  volume: number;
  expression: number;
  modWheel: number;
  aftertouch: number;
  pan: number;
  cutoffOffset: number;
  resonanceOffset: number;
  portamento: boolean;
};

function defaultChannelMidi(): ChannelMidiState {
  return { volume: 1, expression: 1, modWheel: 0, aftertouch: 0, pan: 0, cutoffOffset: 0, resonanceOffset: 0, portamento: false };
}

function cancelParam(param: AudioParam, now: number): void {
  if (typeof param.cancelAndHoldAtTime === "function") {
    param.cancelAndHoldAtTime(now);
  } else {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
  }
}

function knobHtml(opts: {
  name: string; dataAttr: string; valAttr: string;
  min: number; max: number; step: number; value: number;
  defaultVal?: number; display: string; accent?: "mint" | "cyan" | "amber"; bipolar?: boolean;
}): string {
  return `<div class="knob-cell" data-knob data-default="${opts.defaultVal ?? opts.value}" data-accent="${opts.accent ?? "mint"}"${opts.bipolar ? ' data-bipolar="true"' : ""}>
    <input ${opts.dataAttr} type="range" min="${opts.min}" max="${opts.max}" step="${opts.step}" value="${opts.value}" aria-label="${opts.name}">
    <span class="knob-name">${opts.name}</span>
    <output ${opts.valAttr}>${opts.display}</output>
  </div>`;
}

/** Structural HarmonEasy IAudioOutput; the host owns the context and mixer. */
export default class OutputDescribeSynth extends EventTarget implements IAudioOutput {
  readonly uuid = `Output-DescribeSynth-${crypto.randomUUID()}`;
  readonly name = "Describe a Synth";
  readonly description = "Hold to describe any sound, then play it as a local GPU instrument";
  readonly isHidden = false;
  readonly requiresConnectionControl = false;
  readonly configurationAffectsNoteRouting = false;
  readonly output: GainNode;
  readonly options: { patch?: SavedPatch };
  private readonly context: AudioContext;
  private readonly destination: AudioNode;
  private readonly voiceBus: GainNode;
  private readonly fx?: FxRack;
  private readonly pipeline: PatchPipeline;
  private readonly recorder: HoldRecorder;
  private readonly bank = new PatchBank();
  private voices = new Map<string, Voice>();
  private tails = new Set<Voice>();
  private monoStack = new Map<number, number[]>();
  private lastMonoNote = new Map<number, number>();
  private speech?: SpeechSession;
  private sustain = new Set<number>();
  private bends = new Map<number, number>();
  private channelMidi = new Map<number, ChannelMidiState>();
  private buffer?: AudioBuffer;
  private playablePcm?: Float32Array;
  private playableLoopStart = 0;
  private playableLoopEnd = 0;
  private patch?: PreparedPatch;
  private candidates: PreparedPatch[] = [];
  private candidateCount: number;
  private durationSeconds = 3;
  private generationSteps = 8;
  private customSeed = "";
  private directSampleMode = false;
  private companionUrl: string;
  private useCompanion = false;
  private companionStatus = "";
  private activeTab: "all" | "env" | "filter" | "fx" | "bank" = "all";
  private bankEntries: BankEntry[] = [];
  private previewSource?: AudioBufferSourceNode;
  private previewGain?: GainNode;
  private previewTimer?: ReturnType<typeof setTimeout>;
  private connected = true;
  private destroyed = false;
  private request?: AbortController;
  private revision = 0;
  private gui?: HTMLElement;
  private guiEvents?: AbortController;
  private waveform?: WaveformView;
  private knobs?: { syncAll: () => void };
  private controls?: {
    hold: HTMLButtonElement; cancel: HTMLButtonElement; generate: HTMLButtonElement; surprise: HTMLButtonElement;
    directSample: HTMLInputElement;
    prompt: HTMLTextAreaElement; status: HTMLParagraphElement; patch: HTMLParagraphElement;
    progress: HTMLProgressElement; export: HTMLButtonElement; exportWav: HTMLButtonElement; saveBank: HTMLButtonElement;
    file: HTMLInputElement; moreVariations: HTMLButtonElement;
    original: HTMLButtonElement; playable: HTMLButtonElement; stop: HTMLButtonElement;
    alternatives: HTMLSelectElement; emphasis: HTMLInputElement; emphasisValue: HTMLOutputElement;
    details: HTMLElement; count: HTMLSelectElement; duration: HTMLSelectElement; steps: HTMLSelectElement;
    seedInput: HTMLInputElement; backend: HTMLSelectElement; companion: HTMLInputElement;
    checkCompanion: HTMLButtonElement; companionStatus: HTMLElement;
    playback: HTMLSelectElement; previewNote: HTMLInputElement;
    holdLabel: HTMLElement; holdHint: HTMLElement; badge: HTMLElement; settingsSummary: HTMLElement;
    empty: HTMLElement; instrument: HTMLElement; patchMeta: HTMLElement; pitchPill: HTMLElement;
    adsrPath: SVGPathElement; rackGrid: HTMLElement;
    attack: HTMLInputElement; attackVal: HTMLOutputElement;
    decay: HTMLInputElement; decayVal: HTMLOutputElement;
    sustainSlider: HTMLInputElement; sustainVal: HTMLOutputElement;
    releaseSlider: HTMLInputElement; releaseVal: HTMLOutputElement;
    transpose: HTMLInputElement; transposeVal: HTMLOutputElement;
    detune: HTMLInputElement; detuneVal: HTMLOutputElement;
    playMode: HTMLSelectElement; glide: HTMLInputElement; glideVal: HTMLOutputElement;
    unison: HTMLSelectElement; unisonDetune: HTMLInputElement; unisonDetuneVal: HTMLOutputElement;
    vibratoRate: HTMLInputElement; vibratoRateVal: HTMLOutputElement;
    vibratoDepth: HTMLInputElement; vibratoDepthVal: HTMLOutputElement;
    bendRange: HTMLSelectElement;
    filterType: HTMLSelectElement; filterCutoff: HTMLInputElement; filterCutoffVal: HTMLOutputElement;
    filterResonance: HTMLInputElement; filterResonanceVal: HTMLOutputElement;
    filterEnv: HTMLInputElement; filterEnvVal: HTMLOutputElement;
    velSens: HTMLInputElement; velSensVal: HTMLOutputElement;
    drive: HTMLInputElement; driveVal: HTMLOutputElement;
    delayTime: HTMLInputElement; delayTimeVal: HTMLOutputElement;
    delayFeedback: HTMLInputElement; delayFeedbackVal: HTMLOutputElement;
    delayMix: HTMLInputElement; delayMixVal: HTMLOutputElement;
    reverbSize: HTMLInputElement; reverbSizeVal: HTMLOutputElement;
    reverbMix: HTMLInputElement; reverbMixVal: HTMLOutputElement;
    volume: HTMLInputElement; volumeVal: HTMLOutputElement;
    bankList: HTMLElement;
    tabs: NodeListOf<HTMLButtonElement>;
    tabPanels: NodeListOf<HTMLElement>;
    resetShaping: HTMLButtonElement;
  };
  state: PipelineUpdate = { stage: "idle", message: "Hold mic to describe a sound, type a prompt, or load a starter preset." };

  constructor(options: DescribeSynthOptions) {
    super();
    if (!options?.audioContext) throw new Error("Describe a Synth requires the host's audioContext.");
    this.context = options.audioContext;
    this.destination = options.mixer ?? this.context.destination;
    this.output = this.context.createGain();
    this.output.gain.value = 0.22;
    this.output.connect(this.destination);
    this.voiceBus = this.context.createGain();
    this.voiceBus.gain.value = 1;
    this.fx = this.initFxRack();
    if (!this.fx) {
      this.voiceBus.connect(this.output);
    }
    this.options = {};
    this.candidateCount = Math.max(1, Math.min(4, Math.floor(options.candidateCount || 3)));
    this.companionUrl = options.companionUrl ?? "http://127.0.0.1:8794/";
    const assetBaseUrl = new URL(options.assetBaseUrl ?? "./assets/", import.meta.url).href;
    this.pipeline = options.pipeline ?? new LocalPipeline(assetBaseUrl);
    this.recorder = new HoldRecorder({
      state: stage => {
        if (stage === "idle") { this.speech?.cancel(); this.speech = undefined; }
        const recMsg = this.directSampleMode
          ? "Recording raw audio sample… release to build your instrument."
          : "Listening and transcribing… release to finish your description.";
        this.setState({
          stage,
          message: stage === "recording" ? recMsg : stage === "requesting-microphone" ? "Waiting for microphone permission. Keep holding to record." : "Hold to describe a sound.",
        });
      },
      segment: blob => { void this.acceptRecording(blob); },
      error: error => this.fail(error),
      partial: audio => { if (!this.directSampleMode) this.speech?.push(audio); },
    }, undefined, { context: this.context, workletUrl: new URL("capture.worklet.js", assetBaseUrl).href });
    if (options.patch) {
      try { this.installPatch(restorePatch(options.patch)); }
      catch (error) { this.fail(error); }
    }
  }

  private initFxRack(): FxRack | undefined {
    const ctx = this.context as Partial<AudioContext>;
    if (
      typeof ctx.createWaveShaper !== "function" ||
      typeof ctx.createDelay !== "function" ||
      typeof ctx.createConvolver !== "function" ||
      typeof ctx.createBiquadFilter !== "function" ||
      typeof ctx.createDynamicsCompressor !== "function"
    ) {
      return undefined;
    }
    const shaper = this.context.createWaveShaper();
    shaper.curve = createDriveCurve(0);
    shaper.oversample = "2x";

    const dryGain = this.context.createGain();
    dryGain.gain.value = 1;

    const delaySend = this.context.createGain();
    delaySend.gain.value = 0;
    const delayNode = this.context.createDelay(2);
    delayNode.delayTime.value = DEFAULT_SHAPING.delayTime;
    const delayFeedback = this.context.createGain();
    delayFeedback.gain.value = DEFAULT_SHAPING.delayFeedback;
    const delayFilter = this.context.createBiquadFilter();
    delayFilter.type = "lowpass";
    delayFilter.frequency.value = 4200;
    const delayWet = this.context.createGain();
    delayWet.gain.value = 0.85;

    const reverbSend = this.context.createGain();
    reverbSend.gain.value = 0;
    const convolver = this.context.createConvolver();
    convolver.buffer = createReverbImpulse(this.context, DEFAULT_SHAPING.reverbSize);
    const reverbWet = this.context.createGain();
    reverbWet.gain.value = 0.85;

    const panner = typeof ctx.createStereoPanner === "function" ? this.context.createStereoPanner() : undefined;
    const limiter = this.context.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;

    const analyser = typeof ctx.createAnalyser === "function" ? this.context.createAnalyser() : undefined;
    if (analyser) { analyser.fftSize = 1024; analyser.smoothingTimeConstant = 0.8; }

    this.voiceBus.connect(shaper);
    const postSum: AudioNode = panner ?? limiter;
    shaper.connect(dryGain);
    dryGain.connect(postSum);

    shaper.connect(delaySend);
    delaySend.connect(delayNode);
    delayNode.connect(delayFilter);
    delayFilter.connect(delayFeedback);
    delayFeedback.connect(delayNode);
    delayFilter.connect(delayWet);
    delayWet.connect(postSum);

    shaper.connect(reverbSend);
    reverbSend.connect(convolver);
    convolver.connect(reverbWet);
    reverbWet.connect(postSum);

    if (panner) panner.connect(limiter);
    if (analyser) {
      limiter.connect(analyser);
      analyser.connect(this.output);
    } else {
      limiter.connect(this.output);
    }

    let lfoOsc: OscillatorNode | undefined;
    let lfoGain: GainNode | undefined;
    if (typeof ctx.createOscillator === "function") {
      lfoOsc = this.context.createOscillator();
      lfoOsc.type = "sine";
      lfoOsc.frequency.value = DEFAULT_SHAPING.vibratoRate;
      lfoGain = this.context.createGain();
      lfoGain.gain.value = 0;
      lfoOsc.connect(lfoGain);
      lfoOsc.start();
    }

    return {
      shaper, dryGain, delaySend, delayNode, delayFeedback, delayFilter, delayWet,
      reverbSend, convolver, reverbWet, panner, limiter, analyser, lfoOsc, lfoGain,
      reverbSize: DEFAULT_SHAPING.reverbSize,
    };
  }

  get isConnected(): boolean { return this.connected; }
  hasAudioOutput(): boolean { return true; }
  getNoteKey(command: NoteCommand): string { return `${command.channel ?? 1}:${command.number}`; }
  getAnalyser(): AnalyserNode | undefined { return this.fx?.analyser; }
  getActiveVoiceCount(): number { return this.voices.size; }
  getPatch(): PreparedPatch | undefined { return this.patch; }
  private get busy(): boolean { return !["idle", "ready", "error", "recording", "requesting-microphone"].includes(this.state.stage); }
  private get shaping(): SynthShaping { return resolveShaping(this.patch?.shaping); }

  loadStarterPreset(id: StarterPresetId): void {
    if (this.destroyed || !this.connected) return;
    this.cancelPreparation();
    const starter = createStarterPatch(id);
    this.installPatch(starter);
    this.candidates = [starter];
    this.refreshAlternatives();
  }

  private getChannelMidi(channel: number): ChannelMidiState {
    let st = this.channelMidi.get(channel);
    if (!st) { st = defaultChannelMidi(); this.channelMidi.set(channel, st); }
    return st;
  }

  private syncFxNodes(): void {
    const s = this.shaping;
    const ch1 = this.getChannelMidi(1);
    const targetOutputGain = 0.22 * (s.volume / DEFAULT_SHAPING.volume) * ch1.volume * ch1.expression;
    if (typeof this.output.gain.setTargetAtTime === "function") {
      this.output.gain.setTargetAtTime(targetOutputGain, this.context.currentTime, 0.015);
    } else {
      this.output.gain.value = targetOutputGain;
    }
    if (!this.fx) return;
    const now = this.context.currentTime;
    this.fx.shaper.curve = createDriveCurve(s.drive);
    this.fx.delayNode.delayTime.setTargetAtTime(s.delayTime, now, 0.02);
    this.fx.delayFeedback.gain.setTargetAtTime(s.delayFeedback, now, 0.02);
    this.fx.delaySend.gain.setTargetAtTime(s.delayMix, now, 0.02);
    this.fx.reverbSend.gain.setTargetAtTime(s.reverbMix, now, 0.02);
    if (Math.abs(this.fx.reverbSize - s.reverbSize) > 0.15) {
      this.fx.reverbSize = s.reverbSize;
      this.fx.convolver.buffer = createReverbImpulse(this.context, s.reverbSize);
    }
    if (this.fx.panner) {
      this.fx.panner.pan.setTargetAtTime(ch1.pan, now, 0.015);
    }
    if (this.fx.lfoOsc && this.fx.lfoGain) {
      this.fx.lfoOsc.frequency.setTargetAtTime(s.vibratoRate, now, 0.02);
      const totalVibrato = Math.min(120, s.vibratoDepth + ch1.modWheel * 45 + ch1.aftertouch * 30);
      this.fx.lfoGain.gain.setTargetAtTime(totalVibrato, now, 0.02);
    }
  }

  private setState(state: PipelineUpdate): void {
    if (this.destroyed) return;
    this.state = state;
    this.render();
    this.dispatchEvent(new CustomEvent(EVENT_SYNTH_STATE_CHANGED, { detail: state }));
  }
  private fail(error: unknown): void {
    this.setState({ stage: "error", message: error instanceof Error ? error.message : String(error) });
  }

  private async acceptRecording(blob: Blob): Promise<void> {
    const revision = ++this.revision;
    if (this.directSampleMode) {
      this.setState({ stage: "preparing", message: "Analyzing your recorded sample…" });
      try {
        await this.importAudioBlob(blob, "Direct mic sample");
      } catch (error) { if (revision === this.revision) this.fail(error); }
      return;
    }
    this.setState({ stage: "transcribing", message: "Preparing your recorded description…" });
    try {
      const audio = await recordedBlobToMonoPcm(blob);
      if (revision !== this.revision || this.destroyed || !this.connected) return;
      if (audio.length < 4000) throw new Error("The recording was too short. Hold the button while speaking.");
      if (this.speech) {
        const speech = this.speech;
        const text = await speech.finish(audio);
        if (revision !== this.revision || this.destroyed) return;
        if (this.speech === speech) this.speech = undefined;
        if (!text.trim()) throw new Error("No speech was detected. Hold the button while describing a sound.");
        if (this.controls) this.controls.prompt.value = text;
        await this.prepare({ text }, revision);
      } else await this.prepare({ audio }, revision);
    } catch (error) { if (revision === this.revision) this.fail(error); }
  }

  async importAudioBlob(blob: Blob, label = "Imported audio sample"): Promise<void> {
    if (this.destroyed || !this.connected) return;
    this.cancelPreparation();
    this.setState({ stage: "preparing", message: `Preparing ${label}…`, progress: 0.4 });
    const pcm = await decodeAudioFileToMonoPcm(blob, 44100, 12);
    if (this.destroyed || !this.connected) return;
    if (pcm.length < 4410) throw new Error("Audio sample is too short (minimum 0.1 seconds).");
    const prepared: PreparedPatch = preparePatch(pcm, 44100, label, Math.floor(Date.now() % 0xFFFFFFFF), "direct-audio-sample");
    prepared.generation = { steps: 0, backend: "Direct sample" };
    this.installPatch(prepared);
    this.candidates = [prepared];
    this.refreshAlternatives();
    this.setState({ stage: "ready", message: `Sample "${label}" ready to play.`, progress: 1 });
  }

  exportWav(): ArrayBuffer | undefined {
    const pcm = this.playablePcm ?? this.patch?.pcm;
    if (!pcm || !this.patch) return undefined;
    return encodeWav(pcm, this.patch.sampleRate);
  }

  async checkCompanion(): Promise<{ ok: boolean; message: string; model?: string; device?: string }> {
    try {
      const generateUrl = loopbackEndpoint(this.companionUrl);
      const healthUrl = new URL("health", generateUrl).href;
      const response = await fetch(healthUrl, { method: "GET" });
      if (!response.ok) return { ok: false, message: `Companion returned HTTP ${response.status}.` };
      const data = await response.json();
      const device = data.device ? ` (${data.device})` : "";
      return { ok: true, message: `Connected: ${data.model || "AudioLDM2"}${device}`, model: data.model, device: data.device };
    } catch {
      return { ok: false, message: "Companion offline. Start companion/server.py locally." };
    }
  }

  async describe(text: string, options?: { appendCandidates?: boolean }): Promise<void> {
    if (this.destroyed || !this.connected) return;
    this.cancelPreparation();
    const trimmed = text.trim().slice(0, 1500);
    if (!trimmed) return;
    const revision = ++this.revision;
    await this.context.resume();
    if (revision === this.revision && !this.destroyed) {
      await this.prepare({ text: trimmed }, revision, options?.appendCandidates);
    }
  }

  private async prepare(input: { text?: string; audio?: Float32Array }, revision: number, appendCandidates = false): Promise<void> {
    const controller = new AbortController();
    this.request?.abort();
    this.request = controller;
    let alternatives: PreparedPatch[] = [], rankingWarning = "";
    this.setState({ stage: input.audio ? "transcribing" : "generating", message: "Preparing your instrument locally…", progress: 0 });
    try {
      const parsedSeed = this.customSeed.trim() ? Number(this.customSeed.trim()) : NaN;
      const seeds = Number.isInteger(parsedSeed) && parsedSeed >= 0 && parsedSeed <= 0xFFFFFFFF
        ? Array.from({ length: this.candidateCount }, (_, i) => (parsedSeed + i) >>> 0)
        : undefined;
      const request = {
        ...input,
        candidateCount: this.candidateCount,
        ...(seeds ? { seeds } : {}),
        ...(this.durationSeconds !== 3 ? { durationSeconds: this.durationSeconds } : {}),
        ...(this.generationSteps !== 8 ? { steps: this.generationSteps } : {}),
        ...(this.useCompanion ? { backendUrl: this.companionUrl } : {}),
      };
      const patch = await this.pipeline.prepare(request, controller.signal, update => {
        if (revision !== this.revision || controller.signal.aborted || this.destroyed) return;
        if (update.transcript && this.controls) this.controls.prompt.value = update.transcript;
        if (update.candidates) { alternatives = update.candidates; rankingWarning = update.message === "Alternatives ready." ? "" : update.message; }
        this.setState(update);
      });
      if (revision !== this.revision || controller.signal.aborted || this.destroyed || !this.connected) return;
      const existing = appendCandidates ? this.candidates : [];
      const merged = [...existing, ...(alternatives.length ? alternatives : [patch])];
      this.installPatch(patch);
      this.candidates = merged;
      this.refreshAlternatives();
      if (rankingWarning) this.setState({ stage: "ready", message: `Instrument ready.${rankingWarning}`, progress: 1 });
    } catch (error) {
      if (revision === this.revision && !controller.signal.aborted) this.fail(error);
    } finally { if (this.request === controller) this.request = undefined; }
  }

  private rebuildBuffer(checked: PreparedPatch): void {
    const s = resolveShaping(checked.shaping);
    const built: { pcm: Float32Array<ArrayBuffer>; loopStart: number; loopEnd: number } = buildPlayablePcm(
      checked.pcm,
      checked.sampleRate,
      checked.rootFrequency,
      {
        pitchEmphasis: checked.pitchEmphasis ?? 0,
        trimStart: s.trimStart,
        trimEnd: s.trimEnd,
        reverse: s.reverse,
        loop: !checked.spec.oneShot,
        loopStart: checked.loopStart,
        loopEnd: checked.loopEnd,
        crossfadeLoop: s.crossfadeLoop,
      },
    );
    const buffer = this.context.createBuffer(1, built.pcm.length, checked.sampleRate);
    buffer.copyToChannel(built.pcm, 0);
    this.buffer = buffer;
    this.playablePcm = built.pcm;
    this.playableLoopStart = built.loopStart;
    this.playableLoopEnd = built.loopEnd;
  }

  private installPatch(patch: PreparedPatch, options?: { silentState?: boolean }): void {
    const saved = savePatch(patch);
    const checked = restorePatch(saved);
    this.rebuildBuffer(checked);
    this.patch = checked;
    this.syncFxNodes();
    this.stopPreview();
    this.options.patch = saved;
    if (this.controls) this.controls.prompt.value = checked.description;
    if (!options?.silentState) {
      this.setState({ stage: "ready", message: "Instrument ready. Play notes.", progress: 1 });
    } else {
      this.render();
    }
    this.dispatchEvent(new Event(EVENT_CONFIGURATION_CHANGED));
  }

  private refreshAlternatives(): void {
    if (!this.controls) return;
    const select = this.controls.alternatives;
    select.replaceChildren();
    this.candidates.forEach((candidate, index) => {
      const option = document.createElement("option"); option.value = String(index);
      const score = candidate.similarity !== undefined ? ` · CLAP ${candidate.similarity.toFixed(2)}` : "";
      option.textContent = `Var ${index + 1}${index === 0 && candidate.similarity !== undefined ? " ★" : ""}${score}`;
      option.selected = candidate.seed === this.patch?.seed;
      select.append(option);
    });
    this.render();
  }

  setPitchEmphasis(amount: number): void {
    if (!this.patch) return;
    if (!Number.isFinite(amount) || amount < 0 || amount > 1) throw new Error("Pitch emphasis must be between zero and one.");
    this.installPatch({ ...this.patch, pitchEmphasis: amount }, { silentState: true });
  }

  setShaping(partial: Partial<SynthShaping>): void {
    if (!this.patch) return;
    const prev = resolveShaping(this.patch.shaping);
    const nextShaping: Partial<SynthShaping> = { ...(this.patch.shaping ?? {}), ...partial };
    const next = resolveShaping(nextShaping);
    const needsBufferRebuild =
      prev.trimStart !== next.trimStart ||
      prev.trimEnd !== next.trimEnd ||
      prev.reverse !== next.reverse ||
      prev.crossfadeLoop !== next.crossfadeLoop;
    const updated: PreparedPatch = { ...this.patch, shaping: nextShaping };
    const saved = savePatch(updated);
    const checked = restorePatch(saved);
    this.patch = checked;
    this.options.patch = saved;
    if (needsBufferRebuild) this.rebuildBuffer(checked);
    this.syncFxNodes();
    const now = this.context.currentTime;
    for (const voice of this.voices.values()) {
      const chMidi = this.getChannelMidi(voice.channel);
      const bendCents = this.bends.get(voice.channel) ?? 0;
      const transposeCents = (next.transpose - voice.baseTranspose) * 100 + (next.detune - voice.baseDetune);
      voice.sources.forEach((src, i) => {
        const uniOffset = this.unisonDetuneOffset(i, voice.sources.length, next.unisonDetune);
        src.detune.setValueAtTime(bendCents + transposeCents + uniOffset, now);
      });
      if (voice.filter && next.filterType !== "off") {
        voice.filter.type = next.filterType;
        const modCutoff = this.computeCutoff(next.filterCutoff, chMidi.cutoffOffset, chMidi.aftertouch, voice.velocity, next.velocitySensitivity);
        voice.filter.frequency.setTargetAtTime(modCutoff, now, 0.02);
        voice.filter.Q.setTargetAtTime(Math.min(18, next.filterResonance + chMidi.resonanceOffset * 12), now, 0.02);
      }
    }
    this.render();
    this.dispatchEvent(new Event(EVENT_CONFIGURATION_CHANGED));
  }

  resetShaping(): void {
    if (!this.patch) return;
    const { shaping: _old, ...rest } = this.patch;
    this.installPatch({ ...rest, pitchEmphasis: 0 }, { silentState: true });
  }

  setEnvelope(attack: number, release: number): void {
    if (!this.patch) return;
    const clampedAttack = Math.max(0, Math.min(2, attack));
    const clampedRelease = Math.max(0.005, Math.min(5, release));
    const updated: PreparedPatch = {
      ...this.patch,
      spec: { ...this.patch.spec, attack: clampedAttack, release: clampedRelease },
    };
    const saved = savePatch(updated);
    this.patch = restorePatch(saved);
    this.options.patch = saved;
    this.render();
    this.dispatchEvent(new Event(EVENT_CONFIGURATION_CHANGED));
  }

  private setLoopPoints(loopStart: number, loopEnd: number): void {
    if (!this.patch) return;
    const duration = this.patch.pcm.length / this.patch.sampleRate;
    const ls = Math.max(0, Math.min(duration - 0.03, loopStart));
    const le = Math.max(ls + 0.02, Math.min(duration, loopEnd));
    this.installPatch({ ...this.patch, loopStart: ls, loopEnd: le }, { silentState: true });
  }

  stopPreview(): void {
    clearTimeout(this.previewTimer); this.previewTimer = undefined;
    const source = this.previewSource, gain = this.previewGain;
    if (source) {
      try {
        if (gain) {
          cancelParam(gain.gain, this.context.currentTime);
          gain.gain.linearRampToValueAtTime(0, this.context.currentTime + 0.015);
          source.stop(this.context.currentTime + 0.02);
        } else { source.stop(); source.disconnect(); }
      } catch { source.disconnect(); gain?.disconnect(); }
    }
    this.previewSource = undefined; this.previewGain = undefined;
    this.render();
  }

  async preview(kind: "original" | "playable", note = 60): Promise<void> {
    if (!this.patch || !this.connected || this.destroyed) return;
    const patch = this.patch, revision = this.revision;
    await this.context.resume();
    if (patch !== this.patch || revision !== this.revision || !this.connected || this.destroyed) return;
    this.stopPreview();
    const source = this.context.createBufferSource();
    if (kind === "original") {
      const pcm = patch.originalPcm ?? patch.pcm;
      const buffer = this.context.createBuffer(1, pcm.length, patch.sampleRate);
      let peak = 0; for (const sample of pcm) peak = Math.max(peak, Math.abs(sample));
      buffer.copyToChannel(Float32Array.from(pcm, value => value * (peak ? 0.65 / peak : 0)), 0);
      source.buffer = buffer; source.playbackRate.value = 1;
    } else {
      const s = this.shaping;
      source.buffer = this.buffer!;
      const midi = Math.max(0, Math.min(127, note)) + s.transpose;
      source.playbackRate.value = midiToFrequency(midi) / patch.rootFrequency;
      if (s.detune) source.detune.value = s.detune;
      source.loop = !patch.spec.oneShot;
      source.loopStart = this.playableLoopStart;
      source.loopEnd = this.playableLoopEnd;
    }
    const gain = kind === "playable" ? this.context.createGain() : undefined;
    if (gain) {
      gain.gain.setValueAtTime(0, this.context.currentTime);
      gain.gain.linearRampToValueAtTime(1, this.context.currentTime + patch.spec.attack);
      gain.gain.setValueAtTime(1, this.context.currentTime + 4);
      gain.gain.linearRampToValueAtTime(0, this.context.currentTime + 4 + patch.spec.release);
      source.connect(gain); gain.connect(this.voiceBus);
    } else source.connect(this.output);
    this.previewSource = source; this.previewGain = gain;
    source.addEventListener("ended", () => { source.disconnect(); gain?.disconnect(); if (this.previewSource === source) { this.previewSource = undefined; this.previewGain = undefined; this.render(); } }, { once: true });
    source.start();
    this.render();
    this.previewTimer = setTimeout(() => { if (this.previewSource === source) this.stopPreview(); }, kind === "playable" ? (4 + patch.spec.release) * 1000 : 4000);
  }

  cancelPreparation(): void {
    ++this.revision;
    this.speech?.cancel(); this.speech = undefined;
    this.recorder.cancel();
    this.request?.abort();
    this.request = undefined;
    this.setState({ stage: this.patch ? "ready" : "idle", message: this.patch ? "Preparation cancelled. Your current instrument is ready." : "Cancelled. Hold to describe a sound." });
  }

  noteOn(number: number, velocity = 127): void { this.sendCommand({ type: "noteOn", number, velocity, channel: 1 }); }
  noteOff(number: number): void { this.sendCommand({ type: "noteOff", number, channel: 1 }); }

  private unisonDetuneOffset(index: number, count: number, detuneCents: number): number {
    if (count <= 1) return 0;
    const norm = (index / (count - 1)) * 2 - 1;
    return norm * detuneCents;
  }

  private computeCutoff(baseCutoff: number, cc74Offset: number, aftertouch: number, velocity: number, velSens: number): number {
    const velBoost = 1 + (velocity - 0.7) * velSens * 0.6;
    const ccFactor = 2 ** (cc74Offset * 3 + aftertouch * 1.2);
    return Math.max(60, Math.min(20000, baseCutoff * velBoost * ccFactor));
  }

  sendCommand(command: NoteCommand): void {
    if (!this.connected || this.destroyed) return;
    const channel = command.channel ?? 1;
    const chMidi = this.getChannelMidi(channel);
    const s = this.shaping;

    if (command.type === "controlChange") {
      const value = Math.max(0, Math.min(127, command.value ?? command.velocity ?? 0));
      const norm = value / 127;
      if (command.number === 1) { chMidi.modWheel = norm; this.syncFxNodes(); }
      else if (command.number === 7) { chMidi.volume = norm; this.syncFxNodes(); }
      else if (command.number === 10) { chMidi.pan = norm * 2 - 1; this.syncFxNodes(); }
      else if (command.number === 11) { chMidi.expression = norm; this.syncFxNodes(); }
      else if (command.number === 64) {
        if (value >= 64) this.sustain.add(channel);
        else {
          this.sustain.delete(channel);
          for (const voice of this.voices.values()) if (voice.channel === channel && !voice.held) this.release(voice);
        }
      } else if (command.number === 65) { chMidi.portamento = value >= 64; }
      else if (command.number === 71) {
        chMidi.resonanceOffset = norm;
        const now = this.context.currentTime;
        for (const v of this.voices.values()) {
          if (v.channel === channel && v.filter) {
            v.filter.Q.setTargetAtTime(Math.min(18, s.filterResonance + norm * 12), now, 0.02);
          }
        }
      } else if (command.number === 72 && this.patch) {
        this.setEnvelope(this.patch.spec.attack, 0.01 + norm * 3.5);
      } else if (command.number === 73 && this.patch) {
        this.setEnvelope(norm * 1.5, this.patch.spec.release);
      } else if (command.number === 74) {
        chMidi.cutoffOffset = norm * 2 - 1;
        const now = this.context.currentTime;
        for (const v of this.voices.values()) {
          if (v.channel === channel && v.filter) {
            const cut = this.computeCutoff(s.filterCutoff, chMidi.cutoffOffset, chMidi.aftertouch, v.velocity, s.velocitySensitivity);
            v.filter.frequency.setTargetAtTime(cut, now, 0.02);
          }
        }
      } else if (command.number === 91 && this.patch) { this.setShaping({ reverbMix: norm }); }
      else if (command.number === 94 && this.patch) { this.setShaping({ delayMix: norm }); }
      else if (command.number === 120 || command.number === 123) {
        this.sustain.delete(channel);
        this.monoStack.delete(channel);
        for (const voice of this.voices.values()) if (voice.channel === channel) this.release(voice, 0.01);
      } else if (command.number === 121) {
        this.channelMidi.set(channel, defaultChannelMidi());
        this.bends.set(channel, 0);
        this.sustain.delete(channel);
        this.syncFxNodes();
      }
      return;
    }

    if (command.type === "aftertouch") {
      const value = Math.max(0, Math.min(127, command.value ?? 0)) / 127;
      chMidi.aftertouch = value;
      this.syncFxNodes();
      const now = this.context.currentTime;
      for (const v of this.voices.values()) {
        if (v.channel === channel && v.filter) {
          const cut = this.computeCutoff(s.filterCutoff, chMidi.cutoffOffset, value, v.velocity, s.velocitySensitivity);
          v.filter.frequency.setTargetAtTime(cut, now, 0.02);
        }
      }
      return;
    }

    if (command.type === "pitchBend") {
      const cents = ((command.value ?? command.pitchBend ?? 8192) - 8192) / 8192 * (s.pitchBendRange * 100);
      this.bends.set(channel, cents);
      for (const voice of this.voices.values()) {
        if (voice.channel === channel) {
          voice.sources.forEach((src, i) => {
            const uni = this.unisonDetuneOffset(i, voice.sources.length, s.unisonDetune);
            src.detune.setValueAtTime(cents + uni + s.detune, this.context.currentTime);
          });
        }
      }
      return;
    }

    if (!Number.isInteger(command.number) || command.number < 0 || command.number > 127) return;
    const isMono = s.playMode === "mono" || s.playMode === "legato";
    const key = isMono ? `${channel}:mono` : this.getNoteKey(command);

    if (command.type === "noteOff" || (command.type === "noteOn" && (command.velocity ?? 127) <= 0)) {
      if (isMono) {
        const stack = this.monoStack.get(channel) ?? [];
        const idx = stack.lastIndexOf(command.number);
        if (idx >= 0) stack.splice(idx, 1);
        const voice = this.voices.get(key);
        if (stack.length > 0 && voice && !voice.released) {
          const prevNote = stack[stack.length - 1];
          voice.note = prevNote;
          this.glideVoiceToNote(voice, prevNote, s);
          return;
        }
        if (voice) { voice.held = false; if (!this.sustain.has(channel)) this.release(voice); }
        return;
      }
      const voice = this.voices.get(key);
      if (voice) { voice.held = false; if (!this.sustain.has(channel)) this.release(voice); }
      return;
    }

    if (command.type !== "noteOn" || !this.buffer || !this.patch) return;

    const velRaw = Math.max(0, Math.min(127, command.velocity ?? 127)) / 127;
    const effectiveVel = (1 - s.velocitySensitivity) + s.velocitySensitivity * velRaw;

    if (isMono) {
      const stack = this.monoStack.get(channel) ?? [];
      const existingIdx = stack.indexOf(command.number);
      if (existingIdx >= 0) stack.splice(existingIdx, 1);
      stack.push(command.number);
      this.monoStack.set(channel, stack);
      const activeMono = this.voices.get(key);
      if (s.playMode === "legato" && activeMono && !activeMono.released && stack.length > 1) {
        activeMono.note = command.number;
        activeMono.held = true;
        this.glideVoiceToNote(activeMono, command.number, s);
        this.lastMonoNote.set(channel, command.number);
        return;
      }
    }

    const previous = this.voices.get(key);
    if (previous) this.release(previous, 0.005);
    if (this.voices.size >= 16) this.release(this.voices.values().next().value!, 0.005);

    const now = this.context.currentTime;
    const targetRate = midiToFrequency(command.number + s.transpose) / this.patch.rootFrequency;
    const prevNote = this.lastMonoNote.get(channel);
    const shouldGlide = (isMono || chMidi.portamento) && prevNote !== undefined && prevNote !== command.number && s.glide > 0.001;
    const startRate = shouldGlide ? midiToFrequency(prevNote + s.transpose) / this.patch.rootFrequency : targetRate;
    this.lastMonoNote.set(channel, command.number);

    const unisonCount = Math.max(1, Math.min(3, Math.round(s.unison)));
    const gain = this.context.createGain();
    const peakGain = effectiveVel / Math.sqrt(unisonCount);

    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + this.patch.spec.attack);
    if (s.sustain < 0.999 && !this.patch.spec.oneShot) {
      gain.gain.linearRampToValueAtTime(peakGain * s.sustain, now + this.patch.spec.attack + s.decay);
    }

    let filter: BiquadFilterNode | undefined;
    if (s.filterType !== "off" && typeof (this.context as Partial<AudioContext>).createBiquadFilter === "function") {
      filter = this.context.createBiquadFilter();
      filter.type = s.filterType;
      const baseCut = this.computeCutoff(s.filterCutoff, chMidi.cutoffOffset, chMidi.aftertouch, velRaw, s.velocitySensitivity);
      const q = Math.min(18, s.filterResonance + chMidi.resonanceOffset * 12);
      filter.Q.setValueAtTime(q, now);
      if (Math.abs(s.filterEnvAmount) > 0.01) {
        const peakCut = Math.max(60, Math.min(20000, baseCut * (2 ** (s.filterEnvAmount * 4))));
        filter.frequency.setValueAtTime(baseCut, now);
        filter.frequency.linearRampToValueAtTime(peakCut, now + Math.max(0.005, this.patch.spec.attack));
        filter.frequency.linearRampToValueAtTime(baseCut, now + Math.max(0.005, this.patch.spec.attack) + s.decay);
      } else {
        filter.frequency.setValueAtTime(baseCut, now);
      }
      filter.connect(gain);
    }

    gain.connect(this.voiceBus);

    const sources: AudioBufferSourceNode[] = [];
    const panners: AudioNode[] = [];
    const bendCents = this.bends.get(channel) ?? 0;
    const canPan = unisonCount > 1 && typeof (this.context as Partial<AudioContext>).createStereoPanner === "function";

    for (let i = 0; i < unisonCount; i++) {
      const source = this.context.createBufferSource();
      source.buffer = this.buffer;
      source.loop = !this.patch.spec.oneShot;
      source.loopStart = this.playableLoopStart;
      source.loopEnd = this.playableLoopEnd;
      if (shouldGlide) {
        source.playbackRate.setValueAtTime(startRate, now);
        source.playbackRate.linearRampToValueAtTime(targetRate, now + s.glide);
      } else {
        source.playbackRate.value = targetRate;
      }
      const uniDetune = this.unisonDetuneOffset(i, unisonCount, s.unisonDetune);
      source.detune.value = bendCents + s.detune + uniDetune;
      if (this.fx?.lfoGain) {
        this.fx.lfoGain.connect(source.detune);
      }
      const targetNode: AudioNode = filter ?? gain;
      if (canPan) {
        const panner = this.context.createStereoPanner();
        const panNorm = (i / (unisonCount - 1)) * 2 - 1;
        panner.pan.value = panNorm * s.unisonSpread;
        source.connect(panner);
        panner.connect(targetNode);
        panners.push(panner);
      } else {
        source.connect(targetNode);
      }
      sources.push(source);
    }

    const voice: Voice = {
      sources, panners, filter, gain, channel, note: command.number, velocity: velRaw,
      held: true, released: false, releaseSeconds: this.patch.spec.release,
      rootFrequency: this.patch.rootFrequency, baseTranspose: s.transpose, baseDetune: s.detune,
    };
    this.voices.set(key, voice);
    this.tails.add(voice);

    sources[0].addEventListener("ended", () => {
      for (const src of sources) {
        try { this.fx?.lfoGain?.disconnect(src.detune); } catch { /* already disconnected */ }
        src.disconnect();
      }
      for (const p of panners) p.disconnect();
      filter?.disconnect();
      gain.disconnect();
      this.tails.delete(voice);
      if (this.voices.get(key) === voice) this.voices.delete(key);
    }, { once: true });

    for (const src of sources) src.start();
  }

  private glideVoiceToNote(voice: Voice, note: number, s: SynthShaping): void {
    const now = this.context.currentTime;
    const rate = midiToFrequency(note + s.transpose) / voice.rootFrequency;
    for (const src of voice.sources) {
      cancelParam(src.playbackRate, now);
      if (s.glide > 0.001) src.playbackRate.linearRampToValueAtTime(rate, now + s.glide);
      else src.playbackRate.setValueAtTime(rate, now);
    }
  }

  private release(voice: Voice, duration = voice.releaseSeconds): void {
    if (voice.released) return;
    voice.released = true;
    const key = `${voice.channel}:${voice.note}`;
    const monoKey = `${voice.channel}:mono`;
    if (this.voices.get(key) === voice) this.voices.delete(key);
    if (this.voices.get(monoKey) === voice) this.voices.delete(monoKey);
    const now = this.context.currentTime;
    cancelParam(voice.gain.gain, now);
    voice.gain.gain.linearRampToValueAtTime(0, now + duration);
    for (const src of voice.sources) src.stop(now + duration + 0.01);
  }

  allNotesOff(): void {
    this.sustain.clear();
    this.bends.clear();
    this.monoStack.clear();
    for (const voice of this.tails) {
      voice.released = false;
      this.release(voice, 0.005);
    }
  }
  async connect(): Promise<void> {
    if (this.destroyed) return;
    await this.context.resume();
    if (this.destroyed) return;
    if (!this.connected) { this.output.connect(this.destination); this.connected = true; }
    this.render();
  }
  async disconnect(): Promise<void> {
    this.stopPreview();
    this.cancelPreparation();
    this.allNotesOff();
    this.output.disconnect();
    this.connected = false;
    this.render();
  }

  private async refreshBank(): Promise<void> {
    this.bankEntries = await this.bank.list();
    this.renderBank();
  }

  private renderBank(): void {
    const list = this.controls?.bankList;
    if (!list) return;
    list.replaceChildren();
    if (!this.bankEntries.length) {
      const empty = document.createElement("small");
      empty.textContent = "No saved patches yet. Click “Save” in the transport bar to store any instrument locally.";
      list.append(empty);
      return;
    }
    for (const entry of this.bankEntries) {
      const row = document.createElement("div");
      row.className = "synth-bank-item";
      const info = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = entry.name;
      const meta = document.createElement("small");
      const infoNote = frequencyToNoteInfo(entry.patch.rootFrequency);
      meta.textContent = `${entry.patch.mode === "sample" ? infoNote.name : "Texture"} · ${entry.patch.spec.oneShot ? "One-shot" : "Sustained"}`;
      info.append(title, meta);
      const btns = document.createElement("div");
      btns.className = "synth-bank-btns";
      const loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.textContent = "Load";
      loadBtn.addEventListener("click", () => {
        try {
          const restored = restorePatch(entry.patch);
          this.cancelPreparation();
          this.installPatch(restored);
          this.candidates = [restored];
          this.refreshAlternatives();
        } catch (error) { this.fail(error); }
      });
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.textContent = "×";
      delBtn.setAttribute("aria-label", `Remove ${entry.name}`);
      delBtn.addEventListener("click", () => {
        void this.bank.remove(entry.id).then(() => this.refreshBank());
      });
      btns.append(loadBtn, delBtn);
      row.append(info, btns);
      list.append(row);
    }
  }

  private updateAdsrSvg(): void {
    if (!this.controls || !this.patch) return;
    const s = this.shaping;
    const a = Math.min(1, this.patch.spec.attack / 1.5);
    const d = Math.min(1, s.decay / 2.5);
    const r = Math.min(1, this.patch.spec.release / 3.0);
    const x1 = 6 + a * 58;
    const x2 = x1 + d * 68;
    const ySus = 30 - s.sustain * 24;
    const x3 = Math.max(x2 + 24, 178 - r * 54);
    const x4 = Math.min(234, x3 + 8 + r * 52);
    this.controls.adsrPath.setAttribute("d", `M 6 30 L ${x1.toFixed(1)} 5 L ${x2.toFixed(1)} ${ySus.toFixed(1)} L ${x3.toFixed(1)} ${ySus.toFixed(1)} L ${x4.toFixed(1)} 30`);
  }

  async createGui(): Promise<HTMLElement> {
    if (this.gui) return this.gui;
    const panel = document.createElement("section");
    panel.className = "describe-synth-panel nodrag nopan nowheel";
    panel.setAttribute("aria-label", "Describe a Synth");
    const chipsHtml = INSPIRATION_PROMPTS.map(p => `<button type="button" class="synth-chip" data-chip="${p.replace(/"/g, "&quot;")}">${p}</button>`).join("");
    const starterHtml = STARTER_PRESETS.map(p => `<button type="button" class="synth-starter-btn" data-starter="${p.id}">${p.label}</button>`).join("");

    // NOTE: .synth-hold remains the FIRST <button> element in DOM order for keyboard accessibility and plugin tests.
    panel.innerHTML = `<style>${GUI_STYLES}</style>
    <div class="synth-topline">
      <div class="synth-brand-row"><span class="synth-eyebrow">Describe-A-Synth</span><span class="synth-subtag">WebGPU · DSP</span></div>
      <span class="synth-badge" data-badge>Ready</span>
    </div>

    <div class="synth-top-deck">
      <div class="synth-voice">
        <button type="button" class="synth-hold" aria-pressed="false" aria-label="Hold to describe a sound">
          <span class="synth-mic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 11v1a6 6 0 0 0 12 0v-1M12 18v3M9 21h6"/></svg></span>
          <span><strong data-hold-label>Hold to describe</strong><small data-hold-hint>Voice → local AI synth</small></span>
          <span class="synth-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
        </button>
        <div class="synth-mic-mode">
          <label><input type="checkbox" data-direct-sample> Direct mic sample (instant)</label>
          <span>Space/Enter</span>
        </div>
      </div>

      <div class="synth-prompt-deck">
        <form class="synth-form">
          <textarea maxlength="1500" aria-label="Describe an instrument or sound" placeholder="Describe any instrument or sound… e.g. warm wooden cello, crystal bell, deep sci-fi bass"></textarea>
          <div class="synth-form-btns">
            <button class="synth-generate" type="submit">Generate ↗</button>
            <button type="button" class="synth-surprise" data-surprise>Surprise</button>
          </div>
        </form>
        <div class="synth-chips" aria-label="Quick sound ideas">${chipsHtml}</div>
      </div>
    </div>

    <div class="synth-meta-strip">
      <div class="synth-status-wrap">
        <div class="synth-status-row"><p role="status" aria-live="polite" data-status></p><button type="button" class="synth-cancel" data-cancel hidden>Cancel</button></div>
        <progress max="1" aria-label="Sound preparation progress" hidden></progress>
      </div>
      <details class="synth-settings">
        <summary><span>Engine &amp; Generation Settings</span><span class="synth-settings-hint" data-settings-summary></span></summary>
        <div class="synth-settings-body">
          <div class="synth-field-grid-3">
            <label>Variations<select data-count><option value="1">1 · quickest</option><option value="2">2 · compare</option><option value="3">3 · balanced</option><option value="4">4 · widest</option></select></label>
            <label>Duration<select data-duration><option value="1.5">1.5 s · percussive</option><option value="3">3 s · standard</option><option value="5">5 s · sustained</option><option value="8">8 s · evolving</option></select></label>
            <label>Quality (steps)<select data-steps><option value="8">8 · fast default</option><option value="12">12 · refined</option><option value="16">16 · high detail</option></select></label>
          </div>
          <div class="synth-field-grid">
            <label>Generator<select data-backend><option value="browser">On-device browser GPU</option><option value="companion">Local CUDA companion · AudioLDM2</option></select></label>
            <label>Optional seed<input data-seed type="text" inputmode="numeric" placeholder="Random (or enter integer)"></label>
          </div>
          <label data-companion-label hidden>Companion address
            <div class="synth-companion-row"><input data-companion type="url" value="http://127.0.0.1:8794/"><button type="button" data-check-companion>Check</button></div>
            <small data-companion-status>Experimental AudioLDM2 checkpoint · noncommercial CC-BY-NC-SA-4.0 license.</small>
          </label>
        </div>
      </details>
    </div>

    <div class="synth-oled">
      <div class="synth-empty" data-empty>
        <strong>Instant Factory Starters — or describe any sound above</strong>
        <p>Load a zero-download starter synth right now to test the engine, knobs, FX, and keyboard — or hold mic / import any WAV/MP3.</p>
        <div class="synth-starter-row">${starterHtml}</div>
      </div>

      <div class="synth-instrument" data-instrument hidden>
        <div class="synth-oled-hud">
          <div><p class="synth-patch-name" data-patch></p><p class="synth-patch-meta" data-patch-meta></p></div>
          <div class="synth-hud-right">
            <span class="synth-trim-pill" data-trim-info></span>
            <span class="synth-pitch-pill" data-pitch-pill>C4 · 261.6 Hz</span>
          </div>
        </div>
        <div class="synth-waveform-box" data-waveform-host>
          <div class="synth-waveform-legend">
            <span>Drag <strong>IN / OUT</strong> to slice · Drag <em>L1 / L2</em> in Sustain mode for crossfade loop</span>
            <span>Drag knobs up/down · Double-click to reset</span>
          </div>
        </div>
      </div>
    </div>

    <div class="synth-instrument" data-instrument-controls hidden>
      <div class="synth-transport">
        <div class="synth-var-group">
          <select data-alternatives aria-label="Sound alternatives"></select>
          <button type="button" data-more-variations title="Generate additional variations">+ More</button>
        </div>
        <select class="synth-mode-select" data-playback aria-label="Playback mode">
          <option value="natural">1-Shot · natural ending</option>
          <option value="sustain">Sustain · crossfade loop</option>
          <option value="reverse">Reverse · 1-shot</option>
          <option value="reverse-sustain">Reverse · sustained loop</option>
        </select>
        <div class="synth-actions">
          <button type="button" class="synth-primary" data-playable>▶ Playable</button>
          <button type="button" data-original>Original</button>
          <button type="button" data-stop disabled>■ Stop</button>
          <button type="button" data-save-bank>Save</button>
        </div>
      </div>

      <div class="synth-rack">
        <div class="synth-tabs" role="tablist" aria-label="Synth modules">
          <button type="button" class="synth-tab" role="tab" data-tab="all" aria-selected="true">All Modules</button>
          <button type="button" class="synth-tab" role="tab" data-tab="env" aria-selected="false">Env &amp; Pitch</button>
          <button type="button" class="synth-tab" role="tab" data-tab="filter" aria-selected="false">Filter</button>
          <button type="button" class="synth-tab" role="tab" data-tab="fx" aria-selected="false">FX Rack</button>
          <button type="button" class="synth-tab" role="tab" data-tab="bank" aria-selected="false">Bank</button>
          <button type="button" class="synth-tab-reset" data-reset-shaping title="Reset all shaping controls">Reset</button>
        </div>

        <div class="synth-rack-grid" data-rack-grid data-all="true">
          <div class="synth-tab-panel" data-tab-panel="env">
            <div class="synth-mod-head mod-mint"><span><i></i>Envelope &amp; Pitch</span><span>ADSR · Glide</span></div>
            <svg class="synth-adsr-preview" viewBox="0 0 240 36" preserveAspectRatio="none" aria-hidden="true"><path data-adsr-path d="M 6 30 L 12 5 L 40 5 L 160 5 L 200 30" fill="none" stroke="#38e8b0" stroke-width="2" stroke-linejoin="round"/></svg>
            <div class="synth-knob-row">
              ${knobHtml({ name: "Attack", dataAttr: "data-attack", valAttr: "data-attack-val", min: 0, max: 1.5, step: 0.005, value: 0.008, display: "8ms", accent: "mint" })}
              ${knobHtml({ name: "Decay", dataAttr: "data-decay", valAttr: "data-decay-val", min: 0.01, max: 2.5, step: 0.01, value: 0.25, display: "250ms", accent: "mint" })}
              ${knobHtml({ name: "Sustain", dataAttr: "data-sustain", valAttr: "data-sustain-val", min: 0, max: 1, step: 0.02, value: 1, display: "100%", accent: "mint" })}
              ${knobHtml({ name: "Release", dataAttr: "data-release", valAttr: "data-release-val", min: 0.01, max: 3.5, step: 0.01, value: 0.3, display: "300ms", accent: "mint" })}
            </div>
            <div class="synth-knob-row">
              ${knobHtml({ name: "Resonator", dataAttr: "data-emphasis", valAttr: "data-emphasis-value", min: 0, max: 1, step: 0.05, value: 0, display: "0%", accent: "amber" })}
              ${knobHtml({ name: "Transp", dataAttr: "data-transpose", valAttr: "data-transpose-val", min: -24, max: 24, step: 1, value: 0, display: "0st", accent: "mint", bipolar: true })}
              ${knobHtml({ name: "Fine", dataAttr: "data-detune", valAttr: "data-detune-val", min: -100, max: 100, step: 1, value: 0, display: "0ct", accent: "mint", bipolar: true })}
              ${knobHtml({ name: "Glide", dataAttr: "data-glide", valAttr: "data-glide-val", min: 0, max: 0.5, step: 0.005, value: 0.06, display: "60ms", accent: "mint" })}
            </div>
            <div class="synth-inline-selects">
              <select data-play-mode aria-label="Play mode"><option value="poly">Poly · 16v</option><option value="mono">Mono</option><option value="legato">Legato</option></select>
              <select data-unison aria-label="Unison voices"><option value="1">1× Voice</option><option value="2">2× Unison</option><option value="3">3× Chorus</option></select>
            </div>
          </div>

          <div class="synth-tab-panel" data-tab-panel="filter">
            <div class="synth-mod-head mod-cyan"><span><i></i>Filter &amp; Modulation</span><span>SVF · LFO</span></div>
            <div class="synth-inline-selects">
              <select data-filter-type aria-label="Filter type"><option value="off">Filter: Off</option><option value="lowpass">Low-pass</option><option value="bandpass">Band-pass</option><option value="highpass">High-pass</option></select>
              <select data-bend-range aria-label="Pitch bend range"><option value="2">Bend ±2 st</option><option value="7">Bend ±7 st</option><option value="12">Bend ±12 st</option></select>
            </div>
            <div class="synth-knob-row">
              ${knobHtml({ name: "Cutoff", dataAttr: "data-filter-cutoff", valAttr: "data-filter-cutoff-val", min: 0, max: 1, step: 0.005, value: 0.93, display: "14k", accent: "cyan" })}
              ${knobHtml({ name: "Res Q", dataAttr: "data-filter-res", valAttr: "data-filter-res-val", min: 0.5, max: 16, step: 0.25, value: 1, display: "1.0", accent: "cyan" })}
              ${knobHtml({ name: "Env Mod", dataAttr: "data-filter-env", valAttr: "data-filter-env-val", min: -1, max: 1, step: 0.05, value: 0, display: "0%", accent: "cyan", bipolar: true })}
              ${knobHtml({ name: "Velocity", dataAttr: "data-vel-sens", valAttr: "data-vel-sens-val", min: 0, max: 1, step: 0.05, value: 0.85, display: "85%", accent: "cyan" })}
            </div>
            <div class="synth-knob-row-3">
              ${knobHtml({ name: "Vib Depth", dataAttr: "data-vibrato-depth", valAttr: "data-vibrato-depth-val", min: 0, max: 60, step: 1, value: 0, display: "0ct", accent: "cyan" })}
              ${knobHtml({ name: "Vib Rate", dataAttr: "data-vibrato-rate", valAttr: "data-vibrato-rate-val", min: 0.5, max: 12, step: 0.1, value: 5.5, display: "5.5Hz", accent: "cyan" })}
              ${knobHtml({ name: "Uni Det", dataAttr: "data-unison-detune", valAttr: "data-unison-detune-val", min: 0, max: 50, step: 1, value: 12, display: "12ct", accent: "cyan" })}
            </div>
          </div>

          <div class="synth-tab-panel" data-tab-panel="fx">
            <div class="synth-mod-head mod-amber"><span><i></i>Master FX &amp; Output</span><span>Drive · Echo · Space</span></div>
            <div class="synth-knob-row">
              ${knobHtml({ name: "Drive", dataAttr: "data-drive", valAttr: "data-drive-val", min: 0, max: 1, step: 0.02, value: 0, display: "0%", accent: "amber" })}
              ${knobHtml({ name: "Delay", dataAttr: "data-delay-mix", valAttr: "data-delay-mix-val", min: 0, max: 0.85, step: 0.02, value: 0, display: "0%", accent: "amber" })}
              ${knobHtml({ name: "Dly Time", dataAttr: "data-delay-time", valAttr: "data-delay-time-val", min: 0.05, max: 0.95, step: 0.01, value: 0.28, display: "280ms", accent: "amber" })}
              ${knobHtml({ name: "Feedback", dataAttr: "data-delay-fb", valAttr: "data-delay-fb-val", min: 0, max: 0.82, step: 0.02, value: 0.35, display: "35%", accent: "amber" })}
            </div>
            <div class="synth-knob-row-3">
              ${knobHtml({ name: "Reverb", dataAttr: "data-reverb-mix", valAttr: "data-reverb-mix-val", min: 0, max: 0.9, step: 0.02, value: 0, display: "0%", accent: "amber" })}
              ${knobHtml({ name: "Room", dataAttr: "data-reverb-size", valAttr: "data-reverb-size-val", min: 0.4, max: 3.8, step: 0.1, value: 1.8, display: "1.8s", accent: "amber" })}
              ${knobHtml({ name: "Level", dataAttr: "data-volume", valAttr: "data-volume-val", min: 0.1, max: 1.4, step: 0.02, value: 0.75, display: "75%", accent: "mint" })}
            </div>
          </div>

          <div class="synth-tab-panel" data-tab-panel="bank" hidden>
            <div class="synth-mod-head mod-mint"><span><i></i>Saved Patch Bank &amp; Factory Starters</span><span>Local IndexedDB</span></div>
            <div class="synth-starter-row">${starterHtml}</div>
            <div class="synth-bank-list" data-bank-list></div>
          </div>
        </div>
      </div>
    </div>

    <div class="synth-library">
      <label class="synth-import">Import JSON / Audio<input class="synth-file" type="file" accept="application/json,.json,audio/*,.wav,.mp3,.ogg,.flac,.m4a,.webm"></label>
      <button type="button" data-export>Export JSON</button>
      <button type="button" data-export-wav>Export WAV</button>
      <span class="synth-privacy">100% On-Device · Zero Cloud</span>
      <details class="synth-details-disclosure"><summary>Diagnostics &amp; Preview Note</summary><div class="synth-details-body">
        <label class="synth-preview-note">Preview MIDI note<input data-preview-note type="number" min="0" max="127" value="60"></label>
        <p data-details></p>
      </div></details>
    </div>`;

    const hold = panel.querySelector<HTMLButtonElement>(".synth-hold")!;
    const prompt = panel.querySelector("textarea")!;
    const waveformHost = panel.querySelector<HTMLElement>("[data-waveform-host]")!;
    this.waveform = new WaveformView(update => {
      if (update.trimStart !== undefined || update.trimEnd !== undefined) {
        this.setShaping({
          ...(update.trimStart !== undefined ? { trimStart: update.trimStart } : {}),
          ...(update.trimEnd !== undefined ? { trimEnd: update.trimEnd } : {}),
        });
      } else if (update.loopStart !== undefined && update.loopEnd !== undefined) {
        this.setLoopPoints(update.loopStart, update.loopEnd);
      }
    });
    waveformHost.prepend(this.waveform.element);

    const events = this.guiEvents = new AbortController();
    this.knobs = enhanceRotaryKnobs(panel, events.signal);

    this.controls = {
      hold, prompt, cancel: panel.querySelector("[data-cancel]")!, export: panel.querySelector("[data-export]")!,
      exportWav: panel.querySelector("[data-export-wav]")!, saveBank: panel.querySelector("[data-save-bank]")!,
      directSample: panel.querySelector("[data-direct-sample]")!, surprise: panel.querySelector("[data-surprise]")!,
      moreVariations: panel.querySelector("[data-more-variations]")!,
      generate: panel.querySelector("button[type=submit]")!, status: panel.querySelector("[data-status]")!,
      patch: panel.querySelector("[data-patch]")!, progress: panel.querySelector("progress")!, file: panel.querySelector("input[type=file]")!,
      original: panel.querySelector("[data-original]")!, playable: panel.querySelector("[data-playable]")!, stop: panel.querySelector("[data-stop]")!,
      alternatives: panel.querySelector("[data-alternatives]")!, emphasis: panel.querySelector("[data-emphasis]")!, emphasisValue: panel.querySelector("[data-emphasis-value]")!,
      details: panel.querySelector("[data-details]")!, count: panel.querySelector("[data-count]")!,
      duration: panel.querySelector("[data-duration]")!, steps: panel.querySelector("[data-steps]")!,
      seedInput: panel.querySelector("[data-seed]")!, backend: panel.querySelector("[data-backend]")!,
      companion: panel.querySelector("[data-companion]")!, checkCompanion: panel.querySelector("[data-check-companion]")!,
      companionStatus: panel.querySelector("[data-companion-status]")!, playback: panel.querySelector("[data-playback]")!,
      previewNote: panel.querySelector("[data-preview-note]")!, holdLabel: panel.querySelector("[data-hold-label]")!,
      holdHint: panel.querySelector("[data-hold-hint]")!, badge: panel.querySelector("[data-badge]")!,
      settingsSummary: panel.querySelector("[data-settings-summary]")!, empty: panel.querySelector("[data-empty]")!,
      instrument: panel.querySelector("[data-instrument]")!, patchMeta: panel.querySelector("[data-patch-meta]")!,
      pitchPill: panel.querySelector("[data-pitch-pill]")!, adsrPath: panel.querySelector("[data-adsr-path]")!,
      rackGrid: panel.querySelector("[data-rack-grid]")!,
      attack: panel.querySelector("[data-attack]")!, attackVal: panel.querySelector("[data-attack-val]")!,
      decay: panel.querySelector("[data-decay]")!, decayVal: panel.querySelector("[data-decay-val]")!,
      sustainSlider: panel.querySelector("[data-sustain]")!, sustainVal: panel.querySelector("[data-sustain-val]")!,
      releaseSlider: panel.querySelector("[data-release]")!, releaseVal: panel.querySelector("[data-release-val]")!,
      transpose: panel.querySelector("[data-transpose]")!, transposeVal: panel.querySelector("[data-transpose-val]")!,
      detune: panel.querySelector("[data-detune]")!, detuneVal: panel.querySelector("[data-detune-val]")!,
      playMode: panel.querySelector("[data-play-mode]")!, glide: panel.querySelector("[data-glide]")!, glideVal: panel.querySelector("[data-glide-val]")!,
      unison: panel.querySelector("[data-unison]")!, unisonDetune: panel.querySelector("[data-unison-detune]")!, unisonDetuneVal: panel.querySelector("[data-unison-detune-val]")!,
      vibratoRate: panel.querySelector("[data-vibrato-rate]")!, vibratoRateVal: panel.querySelector("[data-vibrato-rate-val]")!,
      vibratoDepth: panel.querySelector("[data-vibrato-depth]")!, vibratoDepthVal: panel.querySelector("[data-vibrato-depth-val]")!,
      bendRange: panel.querySelector("[data-bend-range]")!,
      filterType: panel.querySelector("[data-filter-type]")!, filterCutoff: panel.querySelector("[data-filter-cutoff]")!, filterCutoffVal: panel.querySelector("[data-filter-cutoff-val]")!,
      filterResonance: panel.querySelector("[data-filter-res]")!, filterResonanceVal: panel.querySelector("[data-filter-res-val]")!,
      filterEnv: panel.querySelector("[data-filter-env]")!, filterEnvVal: panel.querySelector("[data-filter-env-val]")!,
      velSens: panel.querySelector("[data-vel-sens]")!, velSensVal: panel.querySelector("[data-vel-sens-val]")!,
      drive: panel.querySelector("[data-drive]")!, driveVal: panel.querySelector("[data-drive-val]")!,
      delayTime: panel.querySelector("[data-delay-time]")!, delayTimeVal: panel.querySelector("[data-delay-time-val]")!,
      delayFeedback: panel.querySelector("[data-delay-fb]")!, delayFeedbackVal: panel.querySelector("[data-delay-fb-val]")!,
      delayMix: panel.querySelector("[data-delay-mix]")!, delayMixVal: panel.querySelector("[data-delay-mix-val]")!,
      reverbSize: panel.querySelector("[data-reverb-size]")!, reverbSizeVal: panel.querySelector("[data-reverb-size-val]")!,
      reverbMix: panel.querySelector("[data-reverb-mix]")!, reverbMixVal: panel.querySelector("[data-reverb-mix-val]")!,
      volume: panel.querySelector("[data-volume]")!, volumeVal: panel.querySelector("[data-volume-val]")!,
      bankList: panel.querySelector("[data-bank-list]")!,
      tabs: panel.querySelectorAll("[data-tab]"),
      tabPanels: panel.querySelectorAll("[data-tab-panel]"),
      resetShaping: panel.querySelector("[data-reset-shaping]")!,
    };
    const c = this.controls;
    c.count.value = String(this.candidateCount);
    c.duration.value = String(this.durationSeconds);
    c.steps.value = String(this.generationSteps);
    c.backend.value = this.useCompanion ? "companion" : "browser";
    c.companion.value = this.companionUrl;
    panel.querySelector<HTMLElement>("[data-companion-label]")!.hidden = !this.useCompanion;
    prompt.value = this.patch?.description ?? "";

    const listen = (target: EventTarget, type: string, listener: EventListener) => target.addEventListener(type, listener, { signal: events.signal });
    let pointer: number | undefined, key: string | undefined;
    const press = () => {
      if (this.busy || ["recording", "requesting-microphone"].includes(this.state.stage) || !this.connected || this.destroyed) return;
      void this.context.resume().catch(error => this.fail(error));
      this.stopPreview();
      this.speech?.cancel();
      if (!this.directSampleMode) {
        this.speech = this.pipeline.startSpeech?.(text => {
          if (this.controls) this.controls.prompt.value = text;
          if (this.state.stage === "recording") this.setState({ stage: "recording", message: text ? `Listening… ${text}` : "Listening and transcribing…" });
        });
      }
      void this.recorder.press();
    };
    const release = () => { pointer = undefined; key = undefined; this.recorder.release(); };
    const cancelHold = () => { pointer = undefined; key = undefined; this.recorder.cancel(); };

    listen(hold, EVENTS.pointerDown, event => {
      const e = event as PointerEvent;
      if (e.button !== 0 || pointer !== undefined || key !== undefined) return;
      e.preventDefault(); e.stopPropagation(); pointer = e.pointerId;
      try { hold.setPointerCapture(e.pointerId); } catch { /* Synthetic input has no native capture. */ }
      press();
    });
    listen(window, EVENTS.pointerUp, event => { if ((event as PointerEvent).pointerId === pointer) release(); });
    listen(hold, EVENTS.lostCapture, () => { if (pointer !== undefined) release(); });
    listen(hold, EVENTS.pointerCancel, () => { if (pointer !== undefined) cancelHold(); });
    listen(hold, EVENTS.keyDown, event => {
      const e = event as KeyboardEvent;
      if (![" ", "Enter"].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat && key === undefined && pointer === undefined) { key = e.key; press(); }
    });
    listen(window, EVENTS.keyUp, event => { if ((event as KeyboardEvent).key === key) release(); });
    listen(hold, EVENTS.blur, () => { if (key !== undefined) release(); });
    listen(window, EVENTS.blur, () => { if (key !== undefined || pointer !== undefined) release(); });
    listen(document, EVENTS.visibility, () => { if (document.hidden && (key !== undefined || pointer !== undefined)) release(); });

    listen(c.directSample, EVENTS.change, () => { this.directSampleMode = c.directSample.checked; this.render(); });
    listen(panel.querySelector("form")!, EVENTS.submit, event => { event.preventDefault(); void this.describe(prompt.value).catch(error => this.fail(error)); });
    listen(prompt, "input", () => this.render());
    listen(c.surprise, EVENTS.click, () => {
      const pick = SURPRISE_PROMPTS[Math.floor(Math.random() * SURPRISE_PROMPTS.length)];
      prompt.value = pick;
      this.render();
      prompt.focus();
    });
    panel.querySelectorAll<HTMLButtonElement>("[data-chip]").forEach(chip => {
      listen(chip, EVENTS.click, () => {
        prompt.value = chip.dataset.chip ?? "";
        this.render();
        prompt.focus();
      });
    });
    panel.querySelectorAll<HTMLButtonElement>("[data-starter]").forEach(btn => {
      listen(btn, EVENTS.click, () => {
        const id = btn.dataset.starter as StarterPresetId;
        this.loadStarterPreset(id);
      });
    });

    listen(c.cancel, EVENTS.click, () => this.cancelPreparation());
    listen(c.original, EVENTS.click, () => { void this.preview("original").catch(error => this.fail(error)); });
    listen(c.playable, EVENTS.click, () => { void this.preview("playable", Number(c.previewNote.value)).catch(error => this.fail(error)); });
    listen(c.stop, EVENTS.click, () => this.stopPreview());
    listen(c.moreVariations, EVENTS.click, () => {
      if (this.patch) void this.describe(this.patch.description, { appendCandidates: true }).catch(error => this.fail(error));
    });
    listen(c.count, EVENTS.change, () => { this.candidateCount = Number(c.count.value); this.render(); });
    listen(c.duration, EVENTS.change, () => { this.durationSeconds = Number(c.duration.value); this.render(); });
    listen(c.steps, EVENTS.change, () => { this.generationSteps = Number(c.steps.value); this.render(); });
    listen(c.seedInput, EVENTS.change, () => { this.customSeed = c.seedInput.value.trim(); });
    listen(c.backend, EVENTS.change, () => {
      this.useCompanion = c.backend.value === "companion";
      panel.querySelector<HTMLElement>("[data-companion-label]")!.hidden = !this.useCompanion;
      this.render();
    });
    listen(c.companion, EVENTS.change, () => {
      try { loopbackEndpoint(c.companion.value); this.companionUrl = c.companion.value; }
      catch (error) { c.companion.value = this.companionUrl; this.fail(error); }
    });
    listen(c.checkCompanion, EVENTS.click, () => {
      this.companionStatus = "Checking local companion…";
      this.render();
      void this.checkCompanion().then(res => {
        this.companionStatus = res.message;
        this.render();
      });
    });
    listen(c.alternatives, EVENTS.change, () => {
      const candidate = this.candidates[Number(c.alternatives.value)];
      if (candidate) this.installPatch({ ...candidate, pitchEmphasis: this.patch?.pitchEmphasis ?? 0, shaping: this.patch?.shaping });
    });
    listen(c.emphasis, EVENTS.change, () => this.setPitchEmphasis(Number(c.emphasis.value)));
    listen(c.emphasis, "input", () => { c.emphasisValue.textContent = `${Math.round(Number(c.emphasis.value) * 100)}%`; });
    listen(c.playback, EVENTS.change, () => {
      if (!this.patch) return;
      const mode = c.playback.value;
      const oneShot = mode === "natural" || mode === "reverse";
      const reverse = mode === "reverse" || mode === "reverse-sustain";
      this.installPatch({
        ...this.patch,
        spec: { ...this.patch.spec, oneShot },
        shaping: { ...(this.patch.shaping ?? {}), reverse },
      }, { silentState: true });
    });

    // Tabs
    c.tabs.forEach(tab => {
      listen(tab, EVENTS.click, () => {
        this.activeTab = (tab.dataset.tab as "all" | "env" | "filter" | "fx" | "bank") ?? "all";
        if (this.activeTab === "bank") void this.refreshBank();
        this.render();
      });
    });
    listen(c.resetShaping, EVENTS.click, () => this.resetShaping());

    // Envelope & Pitch bindings
    listen(c.attack, "input", () => { if (this.patch) this.setEnvelope(Number(c.attack.value), this.patch.spec.release); });
    listen(c.decay, "input", () => this.setShaping({ decay: Number(c.decay.value) }));
    listen(c.sustainSlider, "input", () => this.setShaping({ sustain: Number(c.sustainSlider.value) }));
    listen(c.releaseSlider, "input", () => { if (this.patch) this.setEnvelope(this.patch.spec.attack, Number(c.releaseSlider.value)); });
    listen(c.transpose, "input", () => this.setShaping({ transpose: Number(c.transpose.value) }));
    listen(c.detune, "input", () => this.setShaping({ detune: Number(c.detune.value) }));
    listen(c.playMode, EVENTS.change, () => this.setShaping({ playMode: c.playMode.value as PlayMode }));
    listen(c.glide, "input", () => this.setShaping({ glide: Number(c.glide.value) }));
    listen(c.unison, EVENTS.change, () => this.setShaping({ unison: Number(c.unison.value) }));
    listen(c.unisonDetune, "input", () => this.setShaping({ unisonDetune: Number(c.unisonDetune.value) }));
    listen(c.vibratoDepth, "input", () => this.setShaping({ vibratoDepth: Number(c.vibratoDepth.value) }));
    listen(c.vibratoRate, "input", () => this.setShaping({ vibratoRate: Number(c.vibratoRate.value) }));
    listen(c.bendRange, EVENTS.change, () => this.setShaping({ pitchBendRange: Number(c.bendRange.value) }));

    // Filter bindings
    const sliderToHz = (v: number) => Math.round(60 * ((20000 / 60) ** Math.max(0, Math.min(1, v))));
    listen(c.filterType, EVENTS.change, () => this.setShaping({ filterType: c.filterType.value as FilterType }));
    listen(c.filterCutoff, "input", () => this.setShaping({ filterCutoff: sliderToHz(Number(c.filterCutoff.value)) }));
    listen(c.filterResonance, "input", () => this.setShaping({ filterResonance: Number(c.filterResonance.value) }));
    listen(c.filterEnv, "input", () => this.setShaping({ filterEnvAmount: Number(c.filterEnv.value) }));
    listen(c.velSens, "input", () => this.setShaping({ velocitySensitivity: Number(c.velSens.value) }));

    // FX bindings
    listen(c.drive, "input", () => this.setShaping({ drive: Number(c.drive.value) }));
    listen(c.volume, "input", () => this.setShaping({ volume: Number(c.volume.value) }));
    listen(c.delayMix, "input", () => this.setShaping({ delayMix: Number(c.delayMix.value) }));
    listen(c.delayTime, "input", () => this.setShaping({ delayTime: Number(c.delayTime.value) }));
    listen(c.delayFeedback, "input", () => this.setShaping({ delayFeedback: Number(c.delayFeedback.value) }));
    listen(c.reverbMix, "input", () => this.setShaping({ reverbMix: Number(c.reverbMix.value) }));
    listen(c.reverbSize, EVENTS.change, () => this.setShaping({ reverbSize: Number(c.reverbSize.value) }));
    listen(c.reverbSize, "input", () => { c.reverbSizeVal.textContent = `${Number(c.reverbSize.value).toFixed(1)}s`; });

    // Bank & Export / Import
    listen(c.saveBank, EVENTS.click, () => {
      if (!this.options.patch || !this.patch) return;
      void this.bank.save(this.patch.description, this.options.patch).then(() => {
        this.activeTab = "bank";
        return this.refreshBank();
      }).then(() => {
        this.setState({ stage: "ready", message: `Saved "${this.patch?.description.slice(0, 48)}" to your local bank.` });
      });
    });
    listen(c.export, EVENTS.click, () => {
      if (!this.options.patch) return;
      const slug = (this.patch?.description || "describe-synth").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "describe-synth";
      const url = URL.createObjectURL(new Blob([JSON.stringify(this.options.patch)], { type: "application/json" }));
      const link = document.createElement("a"); link.href = url; link.download = `${slug}.instrument.json`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    listen(c.exportWav, EVENTS.click, () => {
      const wav = this.exportWav();
      if (!wav) return;
      const slug = (this.patch?.description || "describe-synth").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "describe-synth";
      const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
      const link = document.createElement("a"); link.href = url; link.download = `${slug}.wav`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    listen(c.file, EVENTS.change, () => { void (async () => {
      const file = this.controls?.file.files?.[0];
      if (!file) return;
      try {
        const isJson = file.type === "application/json" || file.name.toLowerCase().endsWith(".json");
        if (isJson) {
          if (file.size > 4_200_000) throw new Error("Instrument files must be smaller than 4.2 MB.");
          const patch = restorePatch(JSON.parse(await file.text()));
          if (this.destroyed) return;
          this.cancelPreparation(); this.installPatch(patch);
          this.candidates = [patch]; this.refreshAlternatives();
        } else {
          if (file.size > 25_000_000) throw new Error("Audio files must be smaller than 25 MB.");
          const baseName = file.name.replace(/\.[^.]+$/, "") || "Imported audio";
          await this.importAudioBlob(file, baseName);
        }
      } catch (error) { this.fail(error); }
      if (this.controls) this.controls.file.value = "";
    })(); });

    this.gui = panel;
    if (this.patch && !this.candidates.length) this.candidates = [this.patch];
    this.refreshAlternatives();
    void this.refreshBank();
    this.render();
    return panel;
  }

  private render(): void {
    if (!this.controls) return;
    const c = this.controls;
    const s = this.shaping;
    const recording = ["recording", "requesting-microphone"].includes(this.state.stage);
    if (this.gui) this.gui.dataset.stage = this.state.stage;
    const labels: Record<string, string> = { idle: "Ready", recording: this.directSampleMode ? "Sampling" : "Listening", "requesting-microphone": "Mic access", transcribing: "Transcribing", interpreting: "Interpreting", generating: "Generating", matching: "Matching", preparing: "Preparing", ready: "Active", error: "Error" };
    c.badge.textContent = !this.connected ? "Offline" : labels[this.state.stage] ?? "Working";
    c.hold.disabled = this.busy || !this.connected || this.destroyed;
    c.hold.setAttribute("aria-pressed", String(recording));
    const awaitingMicrophone = this.state.stage === "requesting-microphone";
    c.holdLabel.textContent = awaitingMicrophone
      ? "Keep holding…"
      : recording
        ? (this.directSampleMode ? "Sampling… release" : "Listening… release")
        : (this.directSampleMode ? "Hold to sample mic" : "Hold to describe");
    c.holdHint.textContent = awaitingMicrophone
      ? "Allow mic permission"
      : recording
        ? "Speak or make sound"
        : (this.directSampleMode ? "Instant local sampler" : "Voice → local AI synth");
    c.hold.setAttribute("aria-label", c.holdLabel.textContent);
    c.status.textContent = this.state.message;
    c.progress.hidden = !this.busy;
    if (this.state.progress === undefined) c.progress.removeAttribute("value"); else c.progress.value = this.state.progress;
    c.generate.disabled = this.busy || recording || !this.connected || !c.prompt.value.trim();
    c.surprise.disabled = this.busy || recording;
    c.directSample.disabled = this.busy || recording;
    c.prompt.disabled = this.busy || recording;
    c.cancel.disabled = !this.busy && !recording;
    c.cancel.hidden = !this.busy && !recording;
    c.export.disabled = !this.patch;
    c.exportWav.disabled = !this.patch;
    c.saveBank.disabled = !this.patch;
    c.moreVariations.disabled = !this.patch || this.busy || recording || !this.connected;
    c.file.disabled = this.busy || recording;
    for (const control of [c.count, c.duration, c.steps, c.seedInput, c.backend, c.companion]) control.disabled = this.busy || recording;
    for (const control of [c.alternatives, c.emphasis, c.playback]) control.disabled = !this.patch || this.busy || recording;
    c.original.disabled = !this.patch || !this.connected || recording;
    c.playable.disabled = !this.patch || !this.connected || recording;
    c.stop.disabled = !this.previewSource;
    c.empty.hidden = !!this.patch;
    c.instrument.hidden = !this.patch;
    const controlsWrap = this.gui?.querySelector<HTMLElement>("[data-instrument-controls]");
    if (controlsWrap) controlsWrap.hidden = !this.patch;
    c.settingsSummary.textContent = `${this.candidateCount} var · ${this.durationSeconds}s · ${this.useCompanion ? "CUDA" : `${this.generationSteps} steps`}`;
    if (this.companionStatus) c.companionStatus.textContent = this.companionStatus;

    // Tabs visibility ("all" shows env, filter, fx simultaneously in a 3-column hardware rack!)
    const showAll = this.activeTab === "all";
    c.rackGrid.dataset.all = String(showAll);
    c.tabs.forEach(tab => tab.setAttribute("aria-selected", String(tab.dataset.tab === this.activeTab)));
    c.tabPanels.forEach(p => {
      const name = p.dataset.tabPanel;
      p.hidden = showAll ? name === "bank" : name !== this.activeTab;
    });

    if (this.patch) {
      const noteInfo = frequencyToNoteInfo(this.patch.rootFrequency);
      const centsStr = noteInfo.cents ? ` ${noteInfo.cents > 0 ? "+" : ""}${noteInfo.cents}ct` : "";
      c.pitchPill.textContent = this.patch.mode === "sample"
        ? `${noteInfo.name}${centsStr} · ${this.patch.rootFrequency.toFixed(1)} Hz`
        : `TEXTURE · REF ${noteInfo.name}`;
      c.emphasis.value = String(this.patch.pitchEmphasis ?? 0);
      c.emphasisValue.textContent = `${Math.round((this.patch.pitchEmphasis ?? 0) * 100)}%`;
      c.playback.value = s.reverse
        ? (this.patch.spec.oneShot ? "reverse" : "reverse-sustain")
        : (this.patch.spec.oneShot ? "natural" : "sustain");

      c.attack.value = String(this.patch.spec.attack);
      c.attackVal.textContent = this.patch.spec.attack < 0.1 ? `${Math.round(this.patch.spec.attack * 1000)}ms` : `${this.patch.spec.attack.toFixed(2)}s`;
      c.decay.value = String(s.decay);
      c.decayVal.textContent = s.decay < 0.1 ? `${Math.round(s.decay * 1000)}ms` : `${s.decay.toFixed(2)}s`;
      c.sustainSlider.value = String(s.sustain);
      c.sustainVal.textContent = `${Math.round(s.sustain * 100)}%`;
      c.releaseSlider.value = String(this.patch.spec.release);
      c.releaseVal.textContent = this.patch.spec.release < 0.1 ? `${Math.round(this.patch.spec.release * 1000)}ms` : `${this.patch.spec.release.toFixed(2)}s`;
      c.transpose.value = String(s.transpose);
      c.transposeVal.textContent = `${s.transpose > 0 ? "+" : ""}${s.transpose}st`;
      c.detune.value = String(s.detune);
      c.detuneVal.textContent = `${s.detune > 0 ? "+" : ""}${s.detune}ct`;
      c.playMode.value = s.playMode;
      c.glide.value = String(s.glide);
      c.glideVal.textContent = `${Math.round(s.glide * 1000)}ms`;
      c.unison.value = String(s.unison);
      c.unisonDetune.value = String(s.unisonDetune);
      c.unisonDetuneVal.textContent = `${s.unisonDetune}ct`;
      c.vibratoDepth.value = String(s.vibratoDepth);
      c.vibratoDepthVal.textContent = `${s.vibratoDepth}ct`;
      c.vibratoRate.value = String(s.vibratoRate);
      c.vibratoRateVal.textContent = `${s.vibratoRate.toFixed(1)}Hz`;
      c.bendRange.value = String(s.pitchBendRange);

      c.filterType.value = s.filterType;
      const hzToSlider = (hz: number) => Math.log(Math.max(60, Math.min(20000, hz)) / 60) / Math.log(20000 / 60);
      c.filterCutoff.value = String(hzToSlider(s.filterCutoff));
      c.filterCutoffVal.textContent = s.filterCutoff >= 1000 ? `${(s.filterCutoff / 1000).toFixed(1)}k` : `${Math.round(s.filterCutoff)}Hz`;
      c.filterResonance.value = String(s.filterResonance);
      c.filterResonanceVal.textContent = s.filterResonance.toFixed(1);
      c.filterEnv.value = String(s.filterEnvAmount);
      c.filterEnvVal.textContent = `${s.filterEnvAmount > 0 ? "+" : ""}${Math.round(s.filterEnvAmount * 100)}%`;
      c.velSens.value = String(s.velocitySensitivity);
      c.velSensVal.textContent = `${Math.round(s.velocitySensitivity * 100)}%`;

      c.drive.value = String(s.drive);
      c.driveVal.textContent = `${Math.round(s.drive * 100)}%`;
      c.volume.value = String(s.volume);
      c.volumeVal.textContent = `${Math.round(s.volume * 100)}%`;
      c.delayMix.value = String(s.delayMix);
      c.delayMixVal.textContent = `${Math.round(s.delayMix * 100)}%`;
      c.delayTime.value = String(s.delayTime);
      c.delayTimeVal.textContent = `${Math.round(s.delayTime * 1000)}ms`;
      c.delayFeedback.value = String(s.delayFeedback);
      c.delayFeedbackVal.textContent = `${Math.round(s.delayFeedback * 100)}%`;
      c.reverbMix.value = String(s.reverbMix);
      c.reverbMixVal.textContent = `${Math.round(s.reverbMix * 100)}%`;
      c.reverbSize.value = String(s.reverbSize);
      c.reverbSizeVal.textContent = `${s.reverbSize.toFixed(1)}s`;

      this.updateAdsrSvg();

      const dur = this.patch.pcm.length / this.patch.sampleRate;
      const trimInfo = this.gui?.querySelector("[data-trim-info]");
      if (trimInfo) {
        const activeDur = dur * (s.trimEnd - s.trimStart);
        trimInfo.textContent = `${activeDur.toFixed(2)}s / ${dur.toFixed(2)}s`;
      }
      this.waveform?.setState({
        pcm: this.patch.pcm,
        sampleRate: this.patch.sampleRate,
        trimStart: s.trimStart,
        trimEnd: s.trimEnd,
        loopStart: this.patch.loopStart,
        loopEnd: this.patch.loopEnd,
        showLoop: !this.patch.spec.oneShot,
        reverse: s.reverse,
      });

      c.details.textContent = `Description: ${this.patch.description}\nPrompt: ${this.patch.spec.prompt}\nModel: ${this.patch.model}\nSeed: ${this.patch.seed}${this.patch.generation ? ` · ${this.patch.generation.backend} (${this.patch.generation.steps} steps)` : ""}\n${this.patch.similarity === undefined ? "Unranked" : `CLAP similarity: ${this.patch.similarity.toFixed(3)}`}`;
      c.patch.textContent = this.patch.description;
      c.patchMeta.textContent = `${this.patch.spec.oneShot ? "1-SHOT" : "LOOP"}${s.reverse ? " · REV" : ""} · ${s.playMode.toUpperCase()}${s.unison > 1 ? ` · ${s.unison}× UNI` : ""}${this.patch.generation ? ` · ${this.patch.generation.backend}` : ""}`;
    } else {
      c.details.textContent = "Description, generation prompt, seed, and CLAP ranking appear here.";
      c.patch.textContent = "";
      c.patchMeta.textContent = "";
    }
    this.knobs?.syncAll();
  }

  async destroyGui(): Promise<void> {
    this.stopPreview();
    this.cancelPreparation();
    this.waveform?.destroy();
    this.waveform = undefined;
    this.knobs = undefined;
    this.guiEvents?.abort();
    this.gui?.remove();
    this.gui = undefined; this.controls = undefined;
  }
  destroy(): void {
    if (this.destroyed) return;
    try { this.fx?.lfoOsc?.stop(); } catch { /* ignore */ }
    void this.disconnect();
    void this.destroyGui();
    this.destroyed = true;
    this.buffer = undefined; this.playablePcm = undefined; this.patch = undefined;
  }
}
