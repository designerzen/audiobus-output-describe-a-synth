import { describe, expect, it } from "vitest";
// @ts-expect-error Worker DSP module is native JS.
import { applyCrossfadeLoop, buildPlayablePcm, interpret, preparePatch } from "../public/describe-synth/patch.js";
import { encodeWav, frequencyToNoteInfo, midiToFrequency, midiToNoteName } from "../src/output/dsp-utils";
import { restorePatch, savePatch } from "../src/output/patch-storage";

describe("advanced DSP, WAV export, and shaping persistence", () => {
  it("smooths loop boundaries with equal-power crossfade without altering the initial attack", () => {
    const sr = 44100;
    const pcm = Float32Array.from({ length: sr }, (_, i) => i < sr * 0.5 ? 0.5 : -0.5);
    const looped = applyCrossfadeLoop(pcm, sr, 0.3, 0.7, 0.04);
    // Attack before loopStart is untouched
    expect(looped[100]).toBe(0.5);
    // Sample just before loopEnd seamlessly approaches the value right before loopStart (+0.5)
    const endIdx = Math.round(0.7 * sr) - 1;
    expect(looped[endIdx]).toBeGreaterThan(0.45);
  });

  it("trims, reverses, and clamps loop points cleanly in buildPlayablePcm", () => {
    const sr = 44100;
    const ramp = Float32Array.from({ length: sr }, (_, i) => (i / sr) * 0.6);
    const trimmed = buildPlayablePcm(ramp, sr, 220, { trimStart: 0.25, trimEnd: 0.75, reverse: true, loop: true, loopStart: 0.3, loopEnd: 0.7 });
    expect(trimmed.pcm.length).toBe(Math.round(sr * 0.5));
    // Reversed ramp should have higher values near the beginning (after edge fade) than near the end
    expect(trimmed.pcm[400]).toBeGreaterThan(trimmed.pcm[trimmed.pcm.length - 400]);
    expect(trimmed.loopStart).toBeGreaterThanOrEqual(0);
    expect(trimmed.loopEnd).toBeGreaterThan(trimmed.loopStart);
    expect(trimmed.loopEnd).toBeLessThanOrEqual(trimmed.pcm.length / sr);
  });

  it("encodes a valid 16-bit mono RIFF/WAVE buffer and sanitizes non-finite samples", () => {
    const pcm = Float32Array.from([0, 0.5, -0.5, 1.5, -1.5, Number.NaN]);
    const wav = encodeWav(pcm, 44100);
    const view = new DataView(wav);
    const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
    expect(magic).toBe("RIFF");
    expect(wave).toBe("WAVE");
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // Mono
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(pcm.length * 2);
    expect(view.getInt16(44 + 6, true)).toBe(32767);
    expect(view.getInt16(44 + 8, true)).toBe(-32767);
    expect(view.getInt16(44 + 10, true)).toBe(0);
  });

  it("converts MIDI notes and frequencies accurately", () => {
    expect(midiToFrequency(69)).toBeCloseTo(440, 6);
    expect(midiToNoteName(60)).toBe("C4");
    expect(midiToNoteName(69)).toBe("A4");
    expect(frequencyToNoteInfo(440)).toEqual({ midi: 69, name: "A4", cents: 0 });
    expect(frequencyToNoteInfo(261.625565)).toEqual({ midi: 60, name: "C4", cents: 0 });
  });

  it("interprets expanded acoustic, spatial, and percussive descriptions", () => {
    const cave = interpret("An ethereal cathedral choir pad");
    expect(cave.oneShot).toBe(false);
    expect(cave.release).toBe(0.9);
    expect(cave.suggestedReverb).toBeGreaterThan(0);

    const zap = interpret("Could you create a snappy pew");
    expect(zap.oneShot).toBe(true);
    expect(zap.attack).toBe(0.004);
    expect(zap.prompt).toContain("sci-fi laser zap");
  });

  it("persists and strictly validates synth shaping metadata in saved patches", () => {
    const tone = Float32Array.from({ length: 44100 }, (_, i) => 0.4 * Math.sin(2 * Math.PI * 220 * i / 44100));
    const base = preparePatch(tone, 44100, "warm synth", 7);
    const shaped = {
      ...base,
      shaping: {
        filterType: "lowpass" as const,
        filterCutoff: 1800,
        filterResonance: 4.5,
        unison: 3,
        playMode: "legato" as const,
        reverbMix: 0.35,
        trimStart: 0.1,
        trimEnd: 0.9,
      },
    };
    const restored = restorePatch(savePatch(shaped));
    expect(restored.shaping).toMatchObject(shaped.shaping);

    const saved = savePatch(shaped);
    expect(() => restorePatch({ ...saved, shaping: { filterCutoff: 99999 } })).toThrow();
    expect(() => restorePatch({ ...saved, shaping: { trimStart: 0.8, trimEnd: 0.2 } })).toThrow();
    expect(() => restorePatch({ ...saved, shaping: { filterType: "invalid" } })).toThrow();
  });
});
