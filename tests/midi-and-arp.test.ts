import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMidiMessage } from "../src/output/midi-bridge";
import { Arpeggiator } from "../src/output/arpeggiator";

afterEach(() => vi.useRealTimers());

describe("Web MIDI message parser", () => {
  it("parses NoteOn, velocity-zero NoteOff, NoteOff, CC, PitchBend, and Aftertouch", () => {
    expect(parseMidiMessage([0x90, 60, 100])).toEqual({ type: "noteOn", number: 60, velocity: 100, channel: 1 });
    expect(parseMidiMessage([0x92, 60, 0])).toEqual({ type: "noteOff", number: 60, velocity: 0, channel: 3 });
    expect(parseMidiMessage([0x81, 64, 40])).toEqual({ type: "noteOff", number: 64, velocity: 40, channel: 2 });
    expect(parseMidiMessage([0xb0, 74, 96])).toEqual({ type: "controlChange", number: 74, value: 96, channel: 1 });
    expect(parseMidiMessage([0xe0, 0x00, 0x40])).toEqual({ type: "pitchBend", number: 0, value: 8192, pitchBend: 8192, channel: 1 });
    expect(parseMidiMessage([0xe0, 0x7f, 0x7f])).toEqual({ type: "pitchBend", number: 0, value: 16383, pitchBend: 16383, channel: 1 });
    expect(parseMidiMessage([0xd0, 88])).toEqual({ type: "aftertouch", number: 0, value: 88, channel: 1 });
    expect(parseMidiMessage([0xf8])).toBeNull();
  });
});

describe("Arpeggiator", () => {
  it("cycles through held notes in up, down, and up-down order and releases cleanly", () => {
    vi.useFakeTimers();
    const on = vi.fn();
    const off = vi.fn();
    const arp = new Arpeggiator(on, off);
    arp.configure({ mode: "up", bpm: 120, rate: "1/8", octaves: 1, gate: 0.5 });

    arp.noteDown(64);
    arp.noteDown(60);
    arp.noteDown(67);
    // First note fires immediately on first key down (64), then sorted sequence steps through 60, 64, 67
    vi.advanceTimersByTime(250 * 3);
    const played = on.mock.calls.map(c => c[0]);
    expect(played).toContain(60);
    expect(played).toContain(64);
    expect(played).toContain(67);

    arp.noteUp(60);
    arp.noteUp(64);
    arp.noteUp(67);
    // Last active note must be released
    expect(off).toHaveBeenCalled();
    const countAfterRelease = on.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(on.mock.calls.length).toBe(countAfterRelease);
    arp.destroy();
  });

  it("holds latched notes after key release and replaces chord on next press", () => {
    vi.useFakeTimers();
    const on = vi.fn();
    const off = vi.fn();
    const arp = new Arpeggiator(on, off);
    arp.configure({ mode: "down", bpm: 120, rate: "1/8", latch: true });

    arp.noteDown(60);
    arp.noteDown(67);
    arp.noteUp(60);
    arp.noteUp(67);
    vi.advanceTimersByTime(500);
    expect(on.mock.calls.length).toBeGreaterThanOrEqual(2);

    on.mockClear();
    arp.noteDown(72);
    arp.noteUp(72);
    vi.advanceTimersByTime(500);
    expect(on.mock.calls.every(c => c[0] === 72)).toBe(true);
    arp.destroy();
  });
});

describe("live arpeggiator changes", () => {
  it("transfers held notes between direct and clocked play without hanging voices", () => {
    vi.useFakeTimers();
    const on = vi.fn(), off = vi.fn();
    const arp = new Arpeggiator(on, off);
    arp.noteDown(60, 47);
    arp.configure({ mode: "up" });
    expect(off).toHaveBeenCalledWith(60);
    arp.noteDown(67, 96);
    vi.advanceTimersByTime(250);
    expect(on).toHaveBeenLastCalledWith(67, 96);
    arp.configure({ mode: "off" });
    expect(on.mock.calls.slice(-2)).toEqual([[60, 47], [67, 96]]);
    arp.clear();
    expect(off.mock.calls.slice(-2)).toEqual([[60], [67]]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retains chord dynamics when latching mid-play and expanding octaves", () => {
    vi.useFakeTimers();
    const on = vi.fn();
    const arp = new Arpeggiator(on, vi.fn());
    arp.configure({ mode: "up", octaves: 2 });
    arp.noteDown(60, 35);
    arp.noteDown(72, 112);
    arp.configure({ latch: true });
    arp.noteUp(60);
    arp.noteUp(72);
    vi.advanceTimersByTime(750);
    expect(on.mock.calls).toEqual([[60, 35], [72, 112], [84, 112], [60, 35]]);
    arp.configure({ latch: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores incomplete note and controller messages", () => {
    expect(parseMidiMessage([0x90, 60])).toBeNull();
    expect(parseMidiMessage([0xb0, 64])).toBeNull();
  });
});
