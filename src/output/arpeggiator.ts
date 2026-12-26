export type ArpMode = "off" | "up" | "down" | "up-down" | "random";
export type ArpRate = "1/4" | "1/8" | "1/16";

const RATE_DIVISOR: Record<ArpRate, number> = { "1/4": 1, "1/8": 2, "1/16": 4 };

export type ArpOptions = {
  mode: ArpMode;
  bpm: number;
  rate: ArpRate;
  octaves: number;
  latch: boolean;
  gate: number;
};

/** Lightweight musical arpeggiator driving noteOn / noteOff callbacks cleanly. */
export class Arpeggiator {
  private held = new Set<number>();
  private latched = new Set<number>();
  private step = 0;
  private activeNote: number | null = null;
  private stepTimer?: ReturnType<typeof setTimeout>;
  private gateTimer?: ReturnType<typeof setTimeout>;
  private options: ArpOptions = { mode: "off", bpm: 120, rate: "1/8", octaves: 1, latch: false, gate: 0.72 };

  constructor(
    private onNoteOn: (note: number, velocity: number) => void,
    private onNoteOff: (note: number) => void,
    private rng: () => number = Math.random,
  ) {}

  get config(): ArpOptions { return { ...this.options }; }
  get enabled(): boolean { return this.options.mode !== "off"; }

  configure(partial: Partial<ArpOptions>): void {
    const wasEnabled = this.enabled;
    this.options = {
      ...this.options,
      ...partial,
      bpm: Math.max(50, Math.min(220, Math.round(partial.bpm ?? this.options.bpm))),
      octaves: Math.max(1, Math.min(2, Math.round(partial.octaves ?? this.options.octaves))),
      gate: Math.max(0.2, Math.min(0.95, partial.gate ?? this.options.gate)),
    };
    if (!this.options.latch) this.latched.clear();
    if (!this.enabled) {
      this.stopClock();
      this.held.clear();
      this.latched.clear();
    } else if (!wasEnabled && this.activeNotes().length) {
      this.startClock();
    }
  }

  noteDown(note: number, velocity = 100): void {
    if (!this.enabled) {
      this.onNoteOn(note, velocity);
      return;
    }
    if (this.options.latch && this.held.size === 0) {
      // Starting a new chord while latched replaces the previous latched chord.
      this.latched.clear();
      this.step = 0;
    }
    this.held.add(note);
    if (this.options.latch) this.latched.add(note);
    if (!this.stepTimer) this.startClock();
  }

  noteUp(note: number): void {
    if (!this.enabled) {
      this.onNoteOff(note);
      return;
    }
    this.held.delete(note);
    if (!this.options.latch && this.held.size === 0) {
      this.stopClock();
    }
  }

  clear(): void {
    this.held.clear();
    this.latched.clear();
    this.stopClock();
  }

  private activeNotes(): number[] {
    const source = this.options.latch && this.latched.size ? this.latched : this.held;
    const base = Array.from(source).sort((a, b) => a - b);
    if (!base.length) return [];
    const expanded: number[] = [];
    for (let oct = 0; oct < this.options.octaves; oct++) {
      for (const n of base) {
        const shifted = n + oct * 12;
        if (shifted <= 127) expanded.push(shifted);
      }
    }
    if (this.options.mode === "down") return expanded.reverse();
    if (this.options.mode === "up-down" && expanded.length > 2) {
      return [...expanded, ...expanded.slice(1, -1).reverse()];
    }
    return expanded;
  }

  private startClock(): void {
    this.stopClock();
    this.step = 0;
    this.tick();
  }

  private tick(): void {
    const sequence = this.activeNotes();
    if (!sequence.length || !this.enabled) {
      this.stopClock();
      return;
    }
    const intervalMs = (60_000 / this.options.bpm) / RATE_DIVISOR[this.options.rate];
    const index = this.options.mode === "random"
      ? Math.floor(this.rng() * sequence.length)
      : this.step % sequence.length;
    const note = sequence[index];
    this.step = (this.step + 1) % Math.max(1, sequence.length);

    this.releaseActive();
    this.activeNote = note;
    this.onNoteOn(note, 102);

    this.gateTimer = setTimeout(() => this.releaseActive(), Math.max(25, intervalMs * this.options.gate));
    this.stepTimer = setTimeout(() => this.tick(), intervalMs);
  }

  private releaseActive(): void {
    clearTimeout(this.gateTimer);
    this.gateTimer = undefined;
    if (this.activeNote !== null) {
      const note = this.activeNote;
      this.activeNote = null;
      this.onNoteOff(note);
    }
  }

  private stopClock(): void {
    clearTimeout(this.stepTimer);
    this.stepTimer = undefined;
    this.releaseActive();
  }

  destroy(): void {
    this.clear();
  }
}
