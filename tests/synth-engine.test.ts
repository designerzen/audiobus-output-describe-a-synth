import { afterEach, describe, expect, it, vi } from "vitest";
import { mountApp } from "../src/app";
import OutputDescribeSynth from "../src/output/output-describe-synth";
import type { PatchPipeline, PreparedPatch } from "../src/output/types";

function fullAudioContext() {
  const param = (initial = 0) => ({
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelAndHoldAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });
  return {
    sampleRate: 44100,
    currentTime: 2,
    destination: {},
    resume: vi.fn(async () => {}),
    createGain: vi.fn(() => ({ gain: param(1), connect: vi.fn(), disconnect: vi.fn() })),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => ({
      numberOfChannels: channels, length, sampleRate, copyToChannel: vi.fn(),
    })),
    createBufferSource: vi.fn(() => ({
      buffer: null, loop: false, loopStart: 0, loopEnd: 0,
      playbackRate: param(1), detune: param(0),
      connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), addEventListener: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      type: "lowpass", frequency: param(1000), Q: param(1),
      connect: vi.fn(), disconnect: vi.fn(),
    })),
    createStereoPanner: vi.fn(() => ({ pan: param(0), connect: vi.fn(), disconnect: vi.fn() })),
    createWaveShaper: vi.fn(() => ({ curve: null, oversample: "none", connect: vi.fn(), disconnect: vi.fn() })),
    createDelay: vi.fn(() => ({ delayTime: param(0), connect: vi.fn(), disconnect: vi.fn() })),
    createConvolver: vi.fn(() => ({ buffer: null, connect: vi.fn(), disconnect: vi.fn() })),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: param(0), knee: param(0), ratio: param(1), attack: param(0), release: param(0),
      connect: vi.fn(), disconnect: vi.fn(),
    })),
    createAnalyser: vi.fn(() => ({
      fftSize: 1024, smoothingTimeConstant: 0.8, getByteTimeDomainData: vi.fn(),
      connect: vi.fn(), disconnect: vi.fn(),
    })),
    createOscillator: vi.fn(() => ({
      type: "sine", frequency: param(5), connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(),
    })),
  };
}

const samplePatch = (description = "warm cello"): PreparedPatch => ({
  version: 1, description, pcm: Float32Array.from({ length: 44100 }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 220 * i / 44100)),
  sampleRate: 44100, rootFrequency: 220, confidence: 0.98, mode: "sample", seed: 42, model: "test",
  spec: { prompt: description, attack: 0.02, release: 0.3, oneShot: false }, loopStart: 0.25, loopEnd: 0.75,
});

const outputs: OutputDescribeSynth[] = [];
afterEach(() => { outputs.splice(0).forEach(o => o.destroy()); });

describe("full synth engine capabilities", () => {
  it("supports per-voice resonant filter, unison stereo stacking, ADSR decay/sustain, and custom pitch bend range", async () => {
    const audio = fullAudioContext();
    const pipeline: PatchPipeline = { prepare: vi.fn(async () => samplePatch()) };
    const output = new OutputDescribeSynth({ audioContext: audio as unknown as AudioContext, pipeline });
    outputs.push(output);

    await output.describe("warm cello");
    output.setShaping({
      filterType: "lowpass",
      filterCutoff: 1600,
      filterResonance: 4,
      filterEnvAmount: 0.5,
      unison: 3,
      unisonDetune: 20,
      sustain: 0.6,
      decay: 0.4,
      pitchBendRange: 12,
    });

    output.noteOn(60, 110);
    // 3 unison voices spawned
    expect(audio.createBufferSource).toHaveBeenCalledTimes(3);
    const sources = audio.createBufferSource.mock.results.map(r => r.value);
    expect(sources[0].detune.value).toBe(-20);
    expect(sources[1].detune.value).toBe(0);
    expect(sources[2].detune.value).toBe(20);
    // Filter node created with envelope sweep
    expect(audio.createBiquadFilter).toHaveBeenCalledTimes(2); // 1 in FX delay + 1 per-voice filter
    const voiceFilter = audio.createBiquadFilter.mock.results[1].value;
    expect(voiceFilter.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(2);
    // Pitch bend ±12 semitones (±1200 cents)
    output.sendCommand({ type: "pitchBend", number: 0, value: 16383, channel: 1 });
    expect(sources[1].detune.setValueAtTime.mock.calls.at(-1)![0]).toBeCloseTo(1200, 0);
  });

  it("supports mono legato gliding and note-stack return without retriggering", async () => {
    const audio = fullAudioContext();
    const pipeline: PatchPipeline = { prepare: vi.fn(async () => samplePatch()) };
    const output = new OutputDescribeSynth({ audioContext: audio as unknown as AudioContext, pipeline });
    outputs.push(output);

    await output.describe("warm cello");
    output.setShaping({ playMode: "legato", glide: 0.1 });

    output.noteOn(60, 100);
    expect(audio.createBufferSource).toHaveBeenCalledTimes(1);
    const voiceSource = audio.createBufferSource.mock.results[0].value;

    // Legato second note glides the existing voice without creating a new buffer source
    output.noteOn(67, 100);
    expect(audio.createBufferSource).toHaveBeenCalledTimes(1);
    expect(voiceSource.playbackRate.linearRampToValueAtTime).toHaveBeenCalled();

    // Releasing the top note glides back to note 60 without stopping the voice
    output.noteOff(67);
    expect(voiceSource.stop).not.toHaveBeenCalled();

    // Releasing the last held note releases the voice
    output.noteOff(60);
    expect(voiceSource.stop).toHaveBeenCalledOnce();
  });

  it("handles MIDI CCs (Mod, Volume, Expression, Cutoff, Resonance, Reverb, Delay, Reset) and exports WAV", async () => {
    const audio = fullAudioContext();
    const pipeline: PatchPipeline = { prepare: vi.fn(async () => samplePatch()) };
    const output = new OutputDescribeSynth({ audioContext: audio as unknown as AudioContext, pipeline });
    outputs.push(output);

    await output.describe("warm cello");
    output.setShaping({ filterType: "lowpass", filterCutoff: 2000 });
    output.noteOn(60, 100);

    output.sendCommand({ type: "controlChange", number: 1, value: 127, channel: 1 }); // Mod wheel
    output.sendCommand({ type: "controlChange", number: 74, value: 100, channel: 1 }); // Brightness
    output.sendCommand({ type: "controlChange", number: 71, value: 80, channel: 1 }); // Resonance
    output.sendCommand({ type: "controlChange", number: 91, value: 64, channel: 1 }); // Reverb
    output.sendCommand({ type: "controlChange", number: 94, value: 50, channel: 1 }); // Delay
    output.sendCommand({ type: "aftertouch", number: 0, value: 90, channel: 1 });

    expect(output.options.patch?.shaping?.reverbMix).toBeCloseTo(64 / 127, 3);
    expect(output.options.patch?.shaping?.delayMix).toBeCloseTo(50 / 127, 3);

    const wav = output.exportWav();
    expect(wav).toBeInstanceOf(ArrayBuffer);
    expect(wav!.byteLength).toBeGreaterThan(44);

    output.sendCommand({ type: "controlChange", number: 121, value: 0, channel: 1 }); // Reset controllers
    output.resetShaping();
    expect(output.options.patch?.shaping).toBeUndefined();
    expect(output.getAnalyser()).toBeDefined();
  });

  it("renders streamlined faceplate, waveform, rotary knobs, tabs, and starter presets in GUI", async () => {
    const audio = fullAudioContext();
    const pipeline: PatchPipeline = { prepare: vi.fn(async () => samplePatch()) };
    const output = new OutputDescribeSynth({ audioContext: audio as unknown as AudioContext, pipeline });
    outputs.push(output);

    const gui = await output.createGui();
    // First button remains the hold-to-record button for accessibility and compatibility
    expect(gui.querySelector("button")?.classList.contains("synth-hold")).toBe(true);

    // Settings drawer toggles cleanly via gear button
    const gear = gui.querySelector<HTMLButtonElement>("[data-gear]")!;
    expect(gui.querySelector<HTMLElement>("[data-settings-drawer]")!.hidden).toBe(true);
    gear.click();
    expect(gui.querySelector<HTMLElement>("[data-settings-drawer]")!.hidden).toBe(false);

    await output.describe("warm cello");
    expect(gui.querySelector("canvas.synth-waveform")).not.toBeNull();
    expect(gui.querySelector("[data-pitch-pill]")?.textContent).toContain("A3");

    const fxTab = gui.querySelector<HTMLButtonElement>('[data-tab="fx"]')!;
    fxTab.click();
    expect(fxTab.getAttribute("aria-selected")).toBe("true");
    expect(gui.querySelector<HTMLElement>('[data-tab-panel="fx"]')!.hidden).toBe(false);
    // Rotary knob SVG dials are enhanced onto range inputs
    expect(gui.querySelectorAll(".knob-dial svg").length).toBeGreaterThanOrEqual(15);
    // Starter presets load cleanly without AI models
    output.loadStarterPreset("glass-bell");
    expect(output.options.patch?.description).toContain("glass bell");
    expect(gui.querySelector("[data-pitch-pill]")?.textContent).toContain("C5");
  });
});

describe("editing and standalone performance", () => {
  it("groups continuous edits without touching PCM and invalidates redo after branching", async () => {
    const audio = fullAudioContext();
    const output = new OutputDescribeSynth({ audioContext: audio as unknown as AudioContext,
      pipeline: { prepare: async () => samplePatch() } });
    outputs.push(output);
    await output.describe("cello");
    const initial = output.options.patch;
    audio.createBuffer.mockClear();
    const encode = vi.spyOn(globalThis, "btoa");
    try {
      output.setShaping({ drive: 0.2 });
      output.setShaping({ drive: 0.4 });
      output.setEnvelope(0.5, 0.3);
      output.undo();
      expect(output.options.patch?.spec.attack).toBe(0.02);
      expect(output.options.patch?.shaping?.drive).toBe(0.4);
      output.undo();
      expect(output.options.patch).toEqual(initial);
      expect(output.canUndo).toBe(false);
      output.redo();
      output.setShaping({ transpose: 5 });
      expect(output.canRedo).toBe(false);
      expect(() => output.setShaping({ drive: 2 })).toThrow();
      expect(output.options.patch?.shaping?.drive).toBe(0.4);
      expect(audio.createBuffer).not.toHaveBeenCalled();
      expect(encode).not.toHaveBeenCalled();
      output.setShaping({ reverse: true });
      output.undo();
      expect(audio.createBuffer).toHaveBeenCalledTimes(2);
    } finally { encode.mockRestore(); }
    output.loadStarterPreset("glass-bell");
    expect(output.canUndo || output.canRedo).toBe(false);
  });

  it("releases voices when changing voice keys or resetting a sustained channel", async () => {
    const audio = fullAudioContext();
    const output = new OutputDescribeSynth({ audioContext: audio as unknown as AudioContext,
      pipeline: { prepare: async () => samplePatch() } });
    outputs.push(output);
    await output.describe("cello");
    output.noteOn(60);
    output.setShaping({ playMode: "mono" });
    expect(audio.createBufferSource.mock.results[0].value.stop).toHaveBeenCalled();
    output.noteOn(63);
    output.sendCommand({ type: "controlChange", number: 64, value: 127 });
    output.noteOff(63);
    const source = audio.createBufferSource.mock.results[1].value;
    expect(source.stop).not.toHaveBeenCalled();
    output.sendCommand({ type: "controlChange", number: 121 });
    expect(source.stop).toHaveBeenCalled();
  });

  it("recovers corrupt storage, allows keyboard play after a preset click and flushes edits", async () => {
    const audio = { ...fullAudioContext(), close: vi.fn() };
    vi.stubGlobal("AudioContext", class { constructor() { return audio; } });
    const root = document.createElement("div");
    document.body.append(root);
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      setItem: (key: string, value: string) => store.set(key, value),
      getItem: (key: string) => store.get(key) ?? null,
    });
    localStorage.setItem("describe-synth-patch", "{}");
    const destroy = mountApp(root);
    try {
      await Promise.resolve();
      const preset = root.querySelector<HTMLButtonElement>(".starter-pill")!;
      preset.click();
      preset.focus();
      preset.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", bubbles: true }));
      const first = root.querySelector(".piano-key")!;
      expect(first.getAttribute("aria-pressed")).toBe("true");
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "A", code: "KeyA" }));
      expect(first.getAttribute("aria-pressed")).toBe("false");
      const attack = root.querySelector<HTMLInputElement>("[data-attack]")!;
      attack.value = "0.45";
      attack.dispatchEvent(new Event("input"));
      window.dispatchEvent(new Event("pagehide"));
      expect(JSON.parse(localStorage.getItem("describe-synth-patch")!).spec.attack).toBe(0.45);
    } finally {
      destroy();
      root.remove();
      vi.unstubAllGlobals();
    }
  });
});
