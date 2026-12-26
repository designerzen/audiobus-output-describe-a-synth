import { useEffect, useRef, useState } from "react";
import OutputDescribeSynth, { EVENT_CONFIGURATION_CHANGED, EVENT_SYNTH_STATE_CHANGED } from "./output/output-describe-synth";
import { Arpeggiator, type ArpMode, type ArpRate } from "./output/arpeggiator";
import { MidiBridge } from "./output/midi-bridge";
import { midiToNoteName } from "./output/dsp-utils";
import { savePatch } from "./output/patch-storage";
import { STARTER_PRESETS, createStarterPatch, type StarterPresetId } from "./output/starter-patches";
import type { SavedPatch } from "./output/types";
import ModelSetup from "./ModelSetup";

// 18-key chromatic layout: C to F (1.5 octaves) mapped to standard DAW QWERTY layout
const CHROMATIC_KEYS: Array<{ offset: number; key: string; black: boolean; whiteSlot: number }> = [
  { offset: 0, key: "a", black: false, whiteSlot: 0 },
  { offset: 1, key: "w", black: true, whiteSlot: 0 },
  { offset: 2, key: "s", black: false, whiteSlot: 1 },
  { offset: 3, key: "e", black: true, whiteSlot: 1 },
  { offset: 4, key: "d", black: false, whiteSlot: 2 },
  { offset: 5, key: "f", black: false, whiteSlot: 3 },
  { offset: 6, key: "t", black: true, whiteSlot: 3 },
  { offset: 7, key: "g", black: false, whiteSlot: 4 },
  { offset: 8, key: "y", black: true, whiteSlot: 4 },
  { offset: 9, key: "h", black: false, whiteSlot: 5 },
  { offset: 10, key: "u", black: true, whiteSlot: 5 },
  { offset: 11, key: "j", black: false, whiteSlot: 6 },
  { offset: 12, key: "k", black: false, whiteSlot: 7 },
  { offset: 13, key: "o", black: true, whiteSlot: 7 },
  { offset: 14, key: "l", black: false, whiteSlot: 8 },
  { offset: 15, key: "p", black: true, whiteSlot: 8 },
  { offset: 16, key: ";", black: false, whiteSlot: 9 },
  { offset: 17, key: "'", black: false, whiteSlot: 10 },
];

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const outputRef = useRef<OutputDescribeSynth | null>(null);
  const [activePreset, setActivePreset] = useState<StarterPresetId | null>("cello");

  useEffect(() => {
    const context = new AudioContext();
    let active = true;
    let patch: SavedPatch | undefined;
    try { patch = JSON.parse(localStorage.getItem("describe-synth-patch") || "null") ?? undefined; } catch { /* ignore */ }
    if (!patch) {
      // Load a rich starter synth immediately so the instrument is 100% playable on first open!
      patch = savePatch(createStarterPatch("cello"));
    } else {
      setActivePreset(null);
    }
    const output = new OutputDescribeSynth({ audioContext: context, patch, assetBaseUrl: new URL("describe-synth/", document.baseURI).href });
    outputRef.current = output;
    const events = new AbortController();

    let baseOctave = 4;
    let velocity = 104;
    let sustainHeld = false;
    let phraseTimers: Array<ReturnType<typeof setTimeout>> = [];
    const pressedOffsets = new Set<number>();
    const activeMidiByOffset = new Map<number, number>();
    const keyButtons = new Map<number, HTMLButtonElement>();
    const keyLabels = new Map<number, HTMLSpanElement>();

    const arp = new Arpeggiator(
      (note, vel) => { void context.resume(); output.noteOn(note, vel); },
      note => output.noteOff(note),
    );

    const stopPhrase = () => {
      phraseTimers.forEach(clearTimeout);
      phraseTimers = [];
    };

    const noteOnOffset = (offset: number) => {
      if (!output.options.patch || ["recording", "requesting-microphone"].includes(output.state.stage)) return;
      if (pressedOffsets.has(offset)) return;
      const midi = Math.max(0, Math.min(127, (baseOctave + 1) * 12 + offset));
      pressedOffsets.add(offset);
      activeMidiByOffset.set(offset, midi);
      keyButtons.get(offset)?.setAttribute("aria-pressed", "true");
      void context.resume();
      arp.noteDown(midi, velocity);
    };
    const noteOffOffset = (offset: number) => {
      pressedOffsets.delete(offset);
      keyButtons.get(offset)?.setAttribute("aria-pressed", "false");
      const midi = activeMidiByOffset.get(offset);
      if (midi !== undefined) {
        activeMidiByOffset.delete(offset);
        arp.noteUp(midi);
      }
    };
    const releaseAll = () => {
      stopPhrase();
      arp.clear();
      pressedOffsets.clear();
      activeMidiByOffset.clear();
      keyButtons.forEach(button => button.setAttribute("aria-pressed", "false"));
      output.allNotesOff();
    };

    let rafId = 0;
    let midiBridge: MidiBridge | undefined;

    const mount = async () => {
      const panel = await output.createGui();
      if (!active || !host.current) return;

      const play = document.createElement("section");
      play.className = "demo-play";
      play.setAttribute("aria-label", "Play your instrument");
      play.innerHTML = `
        <div class="play-toolbar">
          <div class="play-group">
            <span class="play-section-label">KEYS</span>
            <button type="button" class="play-mini-btn" data-oct-down title="Octave down (Z)">−</button>
            <span class="play-readout" data-range>C4–F5</span>
            <button type="button" class="play-mini-btn" data-oct-up title="Octave up (X)">+</button>
          </div>
          <label class="play-inline">VEL <input type="range" min="25" max="127" value="104" data-vel></label>
          <button type="button" class="play-mini-btn" data-sustain aria-pressed="false" title="Toggle sustain pedal">SUSTAIN</button>
          <div class="play-group">
            <label class="play-inline">ARP
              <select data-arp-mode><option value="off">Off</option><option value="up">Up</option><option value="down">Down</option><option value="up-down">Up-Down</option><option value="random">Random</option></select>
            </label>
            <label class="play-inline" data-arp-controls hidden>
              <select data-arp-rate aria-label="Arp rate"><option value="1/4">1/4</option><option value="1/8" selected>1/8</option><option value="1/16">1/16</option></select>
            </label>
            <label class="play-inline" data-arp-controls hidden>BPM <input type="number" min="50" max="220" value="120" data-arp-bpm></label>
            <button type="button" class="play-mini-btn" data-arp-latch aria-pressed="false" hidden>LATCH</button>
          </div>
          <div class="play-group play-right">
            <span class="midi-pill" data-midi-status>MIDI</span>
            <button type="button" class="play-mini-btn" data-midi-connect>Connect MIDI</button>
            <button type="button" class="play-mini-btn play-accent" data-demo-phrase>▶ Demo Riff</button>
            <button type="button" class="play-mini-btn play-panic" data-panic title="Stop all playing voices">PANIC</button>
          </div>
        </div>
        <div class="play-deck">
          <div class="play-left-console">
            <canvas class="play-scope" width="220" height="44" aria-label="Live audio output oscilloscope"></canvas>
            <label class="play-wheel"><span>PITCH BEND</span><input type="range" min="0" max="16383" value="8192" data-pitch-bend></label>
            <label class="play-wheel"><span>MOD (CC1)</span><input type="range" min="0" max="127" value="0" data-mod-wheel></label>
          </div>
          <div class="demo-piano-wrap" data-piano-host></div>
        </div>
      `;

      const piano = document.createElement("div");
      piano.className = "demo-piano";
      piano.setAttribute("aria-label", "Chromatic instrument keyboard");
      const whiteCount = CHROMATIC_KEYS.filter(k => !k.black).length;

      CHROMATIC_KEYS.forEach(item => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = item.black ? "piano-key piano-black" : "piano-key piano-white";
        if (item.black) {
          button.style.left = `calc(${((item.whiteSlot + 1) / whiteCount) * 100}% - var(--black-half))`;
        }
        const labelSpan = document.createElement("span");
        labelSpan.className = "key-note";
        const kbd = document.createElement("kbd");
        kbd.textContent = item.key.toUpperCase();
        button.append(labelSpan, kbd);
        button.setAttribute("aria-pressed", "false");
        keyButtons.set(item.offset, button);
        keyLabels.set(item.offset, labelSpan);

        button.addEventListener("pointerdown", event => {
          event.preventDefault();
          try { button.setPointerCapture(event.pointerId); } catch { /* synthetic */ }
          noteOnOffset(item.offset);
        });
        button.addEventListener("pointerup", () => noteOffOffset(item.offset));
        button.addEventListener("lostpointercapture", () => noteOffOffset(item.offset));
        button.addEventListener("pointercancel", () => noteOffOffset(item.offset));
        button.addEventListener("keydown", event => { if ([" ", "Enter"].includes(event.key)) { event.preventDefault(); noteOnOffset(item.offset); } });
        button.addEventListener("keyup", event => { if ([" ", "Enter"].includes(event.key)) noteOffOffset(item.offset); });
        button.addEventListener("blur", () => noteOffOffset(item.offset));
        piano.append(button);
      });

      play.querySelector("[data-piano-host]")!.append(piano);

      const rangeEl = play.querySelector<HTMLElement>("[data-range]")!;
      const midiStatusEl = play.querySelector<HTMLElement>("[data-midi-status]")!;
      const midiConnectBtn = play.querySelector<HTMLButtonElement>("[data-midi-connect]")!;
      const sustainBtn = play.querySelector<HTMLButtonElement>("[data-sustain]")!;
      const arpModeEl = play.querySelector<HTMLSelectElement>("[data-arp-mode]")!;
      const arpRateEl = play.querySelector<HTMLSelectElement>("[data-arp-rate]")!;
      const arpBpmEl = play.querySelector<HTMLInputElement>("[data-arp-bpm]")!;
      const arpLatchBtn = play.querySelector<HTMLButtonElement>("[data-arp-latch]")!;
      const arpControlNodes = play.querySelectorAll<HTMLElement>("[data-arp-controls]");
      const demoPhraseBtn = play.querySelector<HTMLButtonElement>("[data-demo-phrase]")!;
      const panicBtn = play.querySelector<HTMLButtonElement>("[data-panic]")!;
      const pitchBendEl = play.querySelector<HTMLInputElement>("[data-pitch-bend]")!;
      const modWheelEl = play.querySelector<HTMLInputElement>("[data-mod-wheel]")!;
      const velEl = play.querySelector<HTMLInputElement>("[data-vel]")!;
      const scopeCanvas = play.querySelector<HTMLCanvasElement>(".play-scope")!;

      const refreshKeyLabels = () => {
        const startMidi = (baseOctave + 1) * 12;
        const endMidi = startMidi + 17;
        rangeEl.textContent = `${midiToNoteName(startMidi)}–${midiToNoteName(endMidi)}`;
        CHROMATIC_KEYS.forEach(item => {
          const name = midiToNoteName(startMidi + item.offset);
          const span = keyLabels.get(item.offset);
          if (span) span.textContent = item.black ? name.replace(/\d+$/, "") : name;
          keyButtons.get(item.offset)?.setAttribute("aria-label", `${name}, keyboard ${item.key.toUpperCase()}`);
        });
      };

      play.querySelector("[data-oct-down]")!.addEventListener("click", () => {
        releaseAll();
        baseOctave = Math.max(1, baseOctave - 1);
        refreshKeyLabels();
      }, { signal: events.signal });
      play.querySelector("[data-oct-up]")!.addEventListener("click", () => {
        releaseAll();
        baseOctave = Math.min(6, baseOctave + 1);
        refreshKeyLabels();
      }, { signal: events.signal });

      velEl.addEventListener("input", () => { velocity = Number(velEl.value); }, { signal: events.signal });
      sustainBtn.addEventListener("click", () => {
        sustainHeld = !sustainHeld;
        sustainBtn.setAttribute("aria-pressed", String(sustainHeld));
        output.sendCommand({ type: "controlChange", number: 64, value: sustainHeld ? 127 : 0, channel: 1 });
      }, { signal: events.signal });

      const syncArp = () => {
        const mode = arpModeEl.value as ArpMode;
        const on = mode !== "off";
        arpControlNodes.forEach(el => { el.hidden = !on; });
        arpLatchBtn.hidden = !on;
        arp.configure({ mode, rate: arpRateEl.value as ArpRate, bpm: Number(arpBpmEl.value) || 120 });
      };
      arpModeEl.addEventListener("change", syncArp, { signal: events.signal });
      arpRateEl.addEventListener("change", syncArp, { signal: events.signal });
      arpBpmEl.addEventListener("change", syncArp, { signal: events.signal });
      arpLatchBtn.addEventListener("click", () => {
        const next = !arp.config.latch;
        arpLatchBtn.setAttribute("aria-pressed", String(next));
        arp.configure({ latch: next });
      }, { signal: events.signal });

      pitchBendEl.addEventListener("input", () => {
        output.sendCommand({ type: "pitchBend", number: 0, value: Number(pitchBendEl.value), channel: 1 });
      }, { signal: events.signal });
      const snapBend = () => {
        pitchBendEl.value = "8192";
        output.sendCommand({ type: "pitchBend", number: 0, value: 8192, channel: 1 });
      };
      pitchBendEl.addEventListener("pointerup", snapBend, { signal: events.signal });
      pitchBendEl.addEventListener("change", snapBend, { signal: events.signal });

      modWheelEl.addEventListener("input", () => {
        output.sendCommand({ type: "controlChange", number: 1, value: Number(modWheelEl.value), channel: 1 });
      }, { signal: events.signal });

      panicBtn.addEventListener("click", () => {
        sustainHeld = false;
        sustainBtn.setAttribute("aria-pressed", "false");
        releaseAll();
      }, { signal: events.signal });

      demoPhraseBtn.addEventListener("click", () => {
        if (!output.options.patch) return;
        stopPhrase();
        void context.resume();
        const root = (baseOctave + 1) * 12;
        const eventsSeq: Array<{ at: number; dur: number; notes: number[]; vel: number }> = [
          { at: 0, dur: 480, notes: [root, root + 4, root + 7], vel: 96 },
          { at: 540, dur: 420, notes: [root + 9, root + 12], vel: 102 },
          { at: 1020, dur: 480, notes: [root + 5, root + 9, root + 12], vel: 94 },
          { at: 1560, dur: 720, notes: [root + 7, root + 11, root + 14], vel: 108 },
        ];
        for (const step of eventsSeq) {
          phraseTimers.push(setTimeout(() => { step.notes.forEach(n => output.noteOn(n, step.vel)); }, step.at));
          phraseTimers.push(setTimeout(() => { step.notes.forEach(n => output.noteOff(n)); }, step.at + step.dur));
        }
      }, { signal: events.signal });

      let activityTimer: ReturnType<typeof setTimeout> | undefined;
      midiBridge = new MidiBridge(
        command => { void context.resume(); output.sendCommand(command); },
        status => {
          if (!status.supported) {
            midiStatusEl.textContent = "MIDI N/A";
            midiConnectBtn.hidden = true;
          } else if (status.error) {
            midiStatusEl.textContent = "MIDI Err";
          } else if (status.connected) {
            midiStatusEl.textContent = `MIDI: ${status.devices[0]}`;
            midiStatusEl.dataset.connected = "true";
            midiConnectBtn.hidden = true;
          } else {
            midiStatusEl.textContent = "MIDI Ready";
            midiStatusEl.dataset.connected = "false";
            midiConnectBtn.hidden = true;
          }
        },
        () => {
          midiStatusEl.dataset.active = "true";
          clearTimeout(activityTimer);
          activityTimer = setTimeout(() => { midiStatusEl.dataset.active = "false"; }, 120);
        },
      );
      if (!MidiBridge.isSupported()) {
        midiStatusEl.textContent = "MIDI N/A";
        midiConnectBtn.hidden = true;
      }
      midiConnectBtn.addEventListener("click", () => { void midiBridge?.connect(); }, { signal: events.signal });

      const analyser = output.getAnalyser();
      const scopeCtx = scopeCanvas.getContext("2d");
      const scopeBuf = analyser ? new Uint8Array(analyser.fftSize) : undefined;
      const drawScope = () => {
        if (!active) return;
        if (analyser && scopeCtx && scopeBuf) {
          analyser.getByteTimeDomainData(scopeBuf);
          const w = scopeCanvas.width, h = scopeCanvas.height;
          scopeCtx.fillStyle = "#06080d";
          scopeCtx.fillRect(0, 0, w, h);
          scopeCtx.strokeStyle = "rgba(130, 160, 200, 0.1)";
          scopeCtx.lineWidth = 1;
          scopeCtx.beginPath(); scopeCtx.moveTo(0, h / 2); scopeCtx.lineTo(w, h / 2); scopeCtx.stroke();
          scopeCtx.strokeStyle = "#38e8b0";
          scopeCtx.lineWidth = 1.6;
          scopeCtx.beginPath();
          const slice = w / scopeBuf.length;
          for (let i = 0; i < scopeBuf.length; i++) {
            const y = ((scopeBuf[i] - 128) / 128) * (h * 0.44) + h / 2;
            if (i === 0) scopeCtx.moveTo(0, y);
            else scopeCtx.lineTo(i * slice, y);
          }
          scopeCtx.stroke();
        }
        rafId = requestAnimationFrame(drawScope);
      };
      if (analyser && typeof requestAnimationFrame === "function") {
        rafId = requestAnimationFrame(drawScope);
      }

      const updateKeyboard = () => {
        const ready = !!output.options.patch;
        const blocked = !ready || ["recording", "requesting-microphone"].includes(output.state.stage);
        keyButtons.forEach(button => { button.disabled = blocked; });
        demoPhraseBtn.disabled = blocked;
      };
      output.addEventListener(EVENT_SYNTH_STATE_CHANGED, updateKeyboard, { signal: events.signal });
      refreshKeyLabels();
      updateKeyboard();
      host.current.replaceChildren(panel, play);
    };
    void mount();

    window.addEventListener("keydown", event => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const interactive = event.target instanceof Element ? event.target.closest("input,textarea,select,button,summary,[contenteditable=true]") : null;
      if (interactive && !interactive.closest(".demo-piano")) return;
      const lower = event.key.toLowerCase();
      if (lower === "z") { host.current?.querySelector<HTMLButtonElement>("[data-oct-down]")?.click(); return; }
      if (lower === "x") { host.current?.querySelector<HTMLButtonElement>("[data-oct-up]")?.click(); return; }
      const found = CHROMATIC_KEYS.find(k => k.key === lower);
      if (found) { event.preventDefault(); noteOnOffset(found.offset); }
    }, { signal: events.signal });

    window.addEventListener("keyup", event => {
      const lower = event.key.toLowerCase();
      const found = CHROMATIC_KEYS.find(k => k.key === lower);
      if (found) noteOffOffset(found.offset);
    }, { signal: events.signal });

    window.addEventListener("blur", releaseAll, { signal: events.signal });
    output.addEventListener(EVENT_CONFIGURATION_CHANGED, () => {
      try { localStorage.setItem("describe-synth-patch", JSON.stringify(output.options.patch)); }
      catch { /* Export instrument remains available if local storage is full. */ }
    }, { signal: events.signal });

    return () => {
      active = false;
      outputRef.current = null;
      cancelAnimationFrame(rafId);
      stopPhrase();
      arp.destroy();
      midiBridge?.destroy();
      events.abort();
      output.destroy();
      void context.close();
    };
  }, []);

  const pickStarter = (id: StarterPresetId) => {
    setActivePreset(id);
    outputRef.current?.loadStarterPreset(id);
  };

  return (
    <main className="instrument-demo">
      <header className="demo-header">
        <div className="demo-brand">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /><i /></span>
          <div>
            <h1>Describe a Synth</h1>
            <span className="demo-tagline">Local WebGPU Voice-to-Instrument Workstation</span>
          </div>
        </div>
        <div className="demo-starters" aria-label="Factory starter presets">
          <span className="starter-label">PRESETS</span>
          {STARTER_PRESETS.map(p => (
            <button
              key={p.id}
              type="button"
              className="starter-pill"
              data-active={activePreset === p.id}
              onClick={() => pickStarter(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </header>
      {import.meta.env.MODE === "pages" && <ModelSetup />}
      <div className="instrument-card" ref={host} />
      <footer>
        <span>Independent AudioBus Output Plugin · QWERTY (A–&apos;), Z/X Octave, Web MIDI</span>
        <span>100% On-Device Synthesis &amp; DSP</span>
      </footer>
    </main>
  );
}
