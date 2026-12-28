import type { NoteCommand } from "./types.js";

/** Pure MIDI 1.0 message parser converting raw bytes into OutputDescribeSynth NoteCommands. */
export function parseMidiMessage(data: Uint8Array | number[]): NoteCommand | null {
  if (!data || data.length < 2) return null;
  const status = data[0];
  if (status < 0x80 || status >= 0xf0) return null;
  const type = status & 0xf0;
  if (type !== 0xd0 && data.length < 3) return null;
  const channel = (status & 0x0f) + 1;
  const d1 = data[1] & 0x7f;
  const d2 = data.length > 2 ? data[2] & 0x7f : 0;

  if (type === 0x90) {
    return d2 === 0
      ? { type: "noteOff", number: d1, velocity: 0, channel }
      : { type: "noteOn", number: d1, velocity: d2, channel };
  }
  if (type === 0x80) {
    return { type: "noteOff", number: d1, velocity: d2, channel };
  }
  if (type === 0xb0) {
    return { type: "controlChange", number: d1, value: d2, channel };
  }
  if (type === 0xe0) {
    const bend = (d2 << 7) | d1;
    return { type: "pitchBend", number: 0, value: bend, pitchBend: bend, channel };
  }
  if (type === 0xd0) {
    return { type: "aftertouch", number: 0, value: d1, channel };
  }
  return null;
}

export type MidiStatus = {
  supported: boolean;
  connected: boolean;
  devices: string[];
  error?: string;
};

/** Optional Web MIDI hardware controller bridge for live studio playability. */
export class MidiBridge {
  private access?: MIDIAccess;
  private boundInputs = new Set<MIDIInput>();
  private disposed = false;

  constructor(
    private onCommand: (command: NoteCommand) => void,
    private onStatus?: (status: MidiStatus) => void,
    private onActivity?: () => void,
    private onDisconnect?: () => void,
  ) {}

  static isSupported(): boolean {
    return typeof navigator !== "undefined" && typeof navigator.requestMIDIAccess === "function";
  }

  async connect(): Promise<MidiStatus> {
    if (!MidiBridge.isSupported()) {
      const status: MidiStatus = { supported: false, connected: false, devices: [] };
      this.onStatus?.(status);
      return status;
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      if (this.disposed) return { supported: true, connected: false, devices: [] };
      this.access.onstatechange = () => this.syncInputs();
      return this.syncInputs();
    } catch (error) {
      const status: MidiStatus = {
        supported: true,
        connected: false,
        devices: [],
        error: error instanceof Error ? error.message : String(error),
      };
      this.onStatus?.(status);
      return status;
    }
  }

  private syncInputs(): MidiStatus {
    if (!this.access || this.disposed) return { supported: MidiBridge.isSupported(), connected: false, devices: [] };
    const current = new Set<MIDIInput>();
    const devices: string[] = [];
    this.access.inputs.forEach(input => {
      if (input.state === "connected") {
        current.add(input);
        devices.push(input.name || "MIDI Controller");
        if (!this.boundInputs.has(input)) {
          input.onmidimessage = event => {
            if (!event.data) return;
            const command = parseMidiMessage(event.data);
            if (command) {
              this.onActivity?.();
              this.onCommand(command);
            }
          };
          this.boundInputs.add(input);
        }
      }
    });
    for (const old of this.boundInputs) {
      if (!current.has(old)) {
        old.onmidimessage = null;
        this.boundInputs.delete(old);
        this.onDisconnect?.();
      }
    }
    const status: MidiStatus = { supported: true, connected: devices.length > 0, devices };
    this.onStatus?.(status);
    return status;
  }

  destroy(): void {
    this.disposed = true;
    for (const input of this.boundInputs) input.onmidimessage = null;
    this.boundInputs.clear();
    if (this.access) this.access.onstatechange = null;
    this.access = undefined;
  }
}
