export type WaveformState = {
  pcm?: Float32Array;
  sampleRate: number;
  trimStart: number;
  trimEnd: number;
  loopStart: number;
  loopEnd: number;
  showLoop: boolean;
  reverse: boolean;
};

type DragHandle = "trimStart" | "trimEnd" | "loopStart" | "loopEnd";

/** Minimalist matte-black OLED waveform renderer with interactive trim & loop handles. */
export class WaveformView {
  readonly element: HTMLCanvasElement;
  private state: WaveformState = {
    sampleRate: 44100, trimStart: 0, trimEnd: 1, loopStart: 0.25, loopEnd: 0.75, showLoop: false, reverse: false,
  };
  private resize?: ResizeObserver;
  private drag?: DragHandle;
  private activePointer?: number;
  private events = new AbortController();

  constructor(private onChange: (update: Partial<Pick<WaveformState, "trimStart" | "trimEnd" | "loopStart" | "loopEnd">>) => void) {
    this.element = document.createElement("canvas");
    this.element.className = "synth-waveform";
    this.element.setAttribute("role", "img");
    this.element.setAttribute("aria-label", "Instrument waveform with draggable trim and loop handles");
    this.element.width = 880;
    this.element.height = 140;
    this.bindEvents();
    if (typeof ResizeObserver !== "undefined") {
      this.resize = new ResizeObserver(() => this.draw());
      this.resize.observe(this.element);
    }
  }

  setState(next: WaveformState): void {
    if ((Object.keys(next) as (keyof WaveformState)[]).every(key => this.state[key] === next[key])) return;
    this.state = next;
    this.draw();
  }

  private normalizedDuration(): number {
    return this.state.pcm ? Math.max(0.01, this.state.pcm.length / this.state.sampleRate) : 1;
  }

  private xToNorm(clientX: number): number {
    const rect = this.element.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }

  private pickHandle(normX: number): DragHandle | undefined {
    const dur = this.normalizedDuration();
    const candidates: Array<{ handle: DragHandle; pos: number }> = [
      { handle: "trimStart", pos: this.state.trimStart },
      { handle: "trimEnd", pos: this.state.trimEnd },
    ];
    if (this.state.showLoop) {
      candidates.push(
        { handle: "loopStart", pos: this.state.loopStart / dur },
        { handle: "loopEnd", pos: this.state.loopEnd / dur },
      );
    }
    let closest: DragHandle | undefined;
    let bestDist = 0.04;
    for (const item of candidates) {
      const dist = Math.abs(item.pos - normX);
      if (dist < bestDist) { bestDist = dist; closest = item.handle; }
    }
    return closest;
  }

  private bindEvents(): void {
    const signal = this.events.signal;
    this.element.addEventListener("pointerdown", event => {
      if (!this.state.pcm || event.button !== 0) return;
      const norm = this.xToNorm(event.clientX);
      const handle = this.pickHandle(norm);
      if (!handle) return;
      event.preventDefault();
      this.drag = handle;
      this.activePointer = event.pointerId;
      try { this.element.setPointerCapture(event.pointerId); } catch { /* synthetic */ }
    }, { signal });

    this.element.addEventListener("pointermove", event => {
      if (!this.state.pcm) return;
      const norm = this.xToNorm(event.clientX);
      if (!this.drag) {
        this.element.style.cursor = this.pickHandle(norm) ? "ew-resize" : "default";
        return;
      }
      if (event.pointerId !== this.activePointer) return;
      const dur = this.normalizedDuration();
      if (this.drag === "trimStart") {
        this.state = { ...this.state, trimStart: Math.max(0, Math.min(this.state.trimEnd - 0.05, norm)) };
      } else if (this.drag === "trimEnd") {
        this.state = { ...this.state, trimEnd: Math.min(1, Math.max(this.state.trimStart + 0.05, norm)) };
      } else if (this.drag === "loopStart") {
        const sec = Math.max(this.state.trimStart * dur, Math.min(this.state.loopEnd - 0.03, norm * dur));
        this.state = { ...this.state, loopStart: sec };
      } else if (this.drag === "loopEnd") {
        const sec = Math.min(this.state.trimEnd * dur, Math.max(this.state.loopStart + 0.03, norm * dur));
        this.state = { ...this.state, loopEnd: sec };
      }
      this.draw();
    }, { signal });

    const finish = (event: PointerEvent) => {
      if (!this.drag || (this.activePointer !== undefined && event.pointerId !== this.activePointer)) return;
      const finished = this.drag;
      this.drag = undefined;
      this.activePointer = undefined;
      if (finished === "trimStart" || finished === "trimEnd") {
        this.onChange({ trimStart: this.state.trimStart, trimEnd: this.state.trimEnd });
      } else {
        this.onChange({ loopStart: this.state.loopStart, loopEnd: this.state.loopEnd });
      }
    };
    this.element.addEventListener("pointerup", finish, { signal });
    this.element.addEventListener("pointercancel", finish, { signal });
  }

  draw(): void {
    const ctx = this.element.getContext?.("2d");
    if (!ctx) return;
    const width = this.element.clientWidth || 880;
    const height = this.element.clientHeight || 140;
    const scale = Math.min(3, globalThis.devicePixelRatio || 1);
    if (this.element.width !== Math.round(width * scale)) this.element.width = Math.round(width * scale);
    if (this.element.height !== Math.round(height * scale)) this.element.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // Matte obsidian OLED
    ctx.fillStyle = "#0b0b0d";
    ctx.fillRect(0, 0, width, height);

    // Clean single center hairline
    ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(height / 2) + 0.5);
    ctx.lineTo(width, Math.round(height / 2) + 0.5);
    ctx.stroke();

    const pcm = this.state.pcm;
    if (!pcm || !pcm.length) return;
    const dur = this.normalizedDuration();

    // Subtle loop zone
    if (this.state.showLoop) {
      const lx1 = Math.max(0, Math.min(width, (this.state.loopStart / dur) * width));
      const lx2 = Math.max(lx1, Math.min(width, (this.state.loopEnd / dur) * width));
      ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
      ctx.fillRect(lx1, 0, lx2 - lx1, height);
    }

    // Crisp warm-ivory waveform
    const step = Math.max(1, pcm.length / width);
    const mid = height / 2;
    const amp = height * 0.42;
    const tx1 = this.state.trimStart * width;
    const tx2 = this.state.trimEnd * width;

    for (let x = 0; x < width; x++) {
      const srcX = this.state.reverse ? width - 1 - x : x;
      const start = Math.floor(srcX * step);
      const end = Math.min(pcm.length, Math.max(start + 1, Math.floor((srcX + 1) * step)));
      let min = 1, max = -1;
      for (let i = start; i < end; i++) {
        const v = pcm[i];
        if (v < min) min = v;
        if (v > max) max = v;
      }
      const inTrim = x >= tx1 && x <= tx2;
      ctx.fillStyle = inTrim ? "#ebe9e2" : "#2e2e34";
      const y1 = mid - max * amp;
      const y2 = mid - min * amp;
      ctx.fillRect(x, y1, 1.25, Math.max(1.5, y2 - y1));
    }

    // Trimmed-out shade
    ctx.fillStyle = "rgba(9, 9, 11, 0.65)";
    if (tx1 > 0) ctx.fillRect(0, 0, tx1, height);
    if (tx2 < width) ctx.fillRect(tx2, 0, width - tx2, height);

    const drawMarker = (x: number, color: string, label: string, top: boolean) => {
      const cx = Math.max(1, Math.min(width - 1, x));
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, height);
      ctx.stroke();
      ctx.fillStyle = color;
      const tagW = 22, tagH = 13;
      const bx = Math.min(width - tagW, Math.max(0, cx - 1));
      const by = top ? 0 : height - tagH;
      ctx.fillRect(bx, by, tagW, tagH);
      ctx.fillStyle = "#0b0b0d";
      ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(label, bx + 4, by + 9.5);
    };

    drawMarker(tx1, "#ff5c28", "IN", true);
    drawMarker(tx2, "#ff5c28", "OUT", true);
    if (this.state.showLoop) {
      drawMarker((this.state.loopStart / dur) * width, "#a2a8b4", "L1", false);
      drawMarker((this.state.loopEnd / dur) * width, "#a2a8b4", "L2", false);
    }
  }

  destroy(): void {
    this.resize?.disconnect();
    this.events.abort();
  }
}
