import OutputDescribeSynth, { EVENT_CONFIGURATION_CHANGED, EVENT_SYNTH_STATE_CHANGED } from "./output/output-describe-synth.js";
import { Arpeggiator, type ArpMode, type ArpRate } from "./output/arpeggiator.js";
import { MidiBridge } from "./output/midi-bridge.js";
import { midiToNoteName } from "./output/dsp-utils.js";
import { savePatch } from "./output/patch-storage.js";
import { STARTER_PRESETS, createStarterPatch, type StarterPresetId } from "./output/starter-patches.js";
import type { SavedPatch } from "./output/types.js";
import { createModelSetup } from "./model-setup.js";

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

/** Pure zero-framework native DOM standalone workstation shell. */
export function mountApp(root: HTMLElement): () => void {
  const main = document.createElement("main");
  main.className = "instrument-demo";

  const header = document.createElement("header");
  header.className = "demo-header";
  header.innerHTML = `
    <div class="demo-brand">
      <span class="brand-dot" aria-hidden="true"></span>
      <h1>Describe a Synth</h1>
    </div>
    <div class="demo-starters" aria-label="Starter presets"></div>
  `;

  const startersWrap = header.querySelector<HTMLElement>(".demo-starters")!;
  const starterButtons = new Map<StarterPresetId, HTMLButtonElement>();
  let activePreset: StarterPresetId | null = "cello";

  const updateStarterHighlight = () => {
    starterButtons.forEach((btn, id) => {
      btn.setAttribute("aria-pressed", String(activePreset === id));
      btn.dataset.active = String(activePreset === id);
    });
  };

  for (const preset of STARTER_PRESETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "starter-pill";
    btn.textContent = preset.label;
    starterButtons.set(preset.id, btn);
    startersWrap.append(btn);
  }

  const card = document.createElement("div");
  card.className = "instrument-card";

  const modelSetup = import.meta.env.MODE === "pages" ? createModelSetup() : undefined;
  main.append(header);
  if (modelSetup) main.append(modelSetup.element);
  main.append(card);
  root.replaceChildren(main);

  const context = new AudioContext();
  let active = true;
  let patch: SavedPatch | undefined;
  try { patch = JSON.parse(localStorage.getItem("describe-synth-patch") || "null") ?? undefined; } catch { /* ignore */ }
  if (!patch) {
    patch = savePatch(createStarterPatch("cello"));
  } else {
    activePreset = null;
  }
  updateStarterHighlight();

  const output = new OutputDescribeSynth({
    audioContext: context,
    patch,
    assetBaseUrl: new URL("describe-synth/", document.baseURI).href,
  });
  if (!output.options.patch) {
    activePreset = "cello";
    output.loadStarterPreset(activePreset);
    updateStarterHighlight();
  }
  const events = new AbortController();

  starterButtons.forEach((btn, id) => {
    btn.addEventListener("click", () => {
      releaseAll();
      activePreset = id;
      updateStarterHighlight();
      output.loadStarterPreset(id);
    }, { signal: events.signal });
  });

  let baseOctave = 4;
  let sustainHeld = false;
  let phraseTimers: Array<ReturnType<typeof setTimeout>> = [];
  const keyButtons = new Map<number, HTMLButtonElement>();
  const keyLabels = new Map<number, HTMLSpanElement>();
  const channels = new Map<number, Arpeggiator>();
  const channelArp = (channel: number) => {
    let instance = channels.get(channel);
    if (!instance) {
      instance = new Arpeggiator(
        (number, velocity) => output.sendCommand({ type: "noteOn", number, velocity, channel }),
        number => output.sendCommand({ type: "noteOff", number, channel }),
      );
      const primary = channels.get(1);
      if (primary) instance.configure(primary.config);
      channels.set(channel, instance);
    }
    return instance;
  };
  const arp = channelArp(1);
  const held = new Map<string, { note: number; channel: number }>();
  const pointers = new Set<number>();
  const highlight = (note: number) => {
    const pressed = Array.from(held.values()).some(key => key.note === note);
    keyButtons.get(note - (baseOctave + 1) * 12)?.setAttribute("aria-pressed", String(pressed));
  };
  const releaseKey = (id: string) => {
    const key = held.get(id);
    if (!key) return;
    held.delete(id);
    if (!Array.from(held.values()).some(other => other.note === key.note && other.channel === key.channel)) {
      channelArp(key.channel).noteUp(key.note);
    }
    highlight(key.note);
  };
  const pressKey = (id: string, note: number, velocity = 108, channel = 1) => {
    if (!output.options.patch || ["recording", "requesting-microphone"].includes(output.state.stage)) return;
    if (held.get(id)?.note === note) return;
    releaseKey(id);
    const duplicate = Array.from(held.values()).some(other => other.note === note && other.channel === channel);
    held.set(id, { note, channel });
    highlight(note);
    if (context.state !== "running") void context.resume();
    if (!duplicate) channelArp(channel).noteDown(note, velocity);
  };
  const playOffset = (id: string, offset: number) => pressKey(id, (baseOctave + 1) * 12 + offset);
  const stopPhrase = () => {
    const wasPlaying = phraseTimers.length > 0;
    phraseTimers.forEach(clearTimeout);
    phraseTimers = [];
    for (const id of held.keys()) if (id.startsWith("demo:")) releaseKey(id);
    if (wasPlaying && arp.config.latch && !Array.from(held.values()).some(key => key.channel === 1)) arp.clear();
    const button = card.querySelector<HTMLButtonElement>("[data-demo-phrase]");
    if (button) button.textContent = "▶ Demo";
  };

  const releaseAll = () => {
    stopPhrase();
    pointers.clear();
    channels.forEach(instance => instance.clear());
    held.clear();
    sustainHeld = false;
    card.querySelector("[data-sustain]")?.setAttribute("aria-pressed", "false");
    output.stopPreview();
    keyButtons.forEach(button => button.setAttribute("aria-pressed", "false"));
    output.allNotesOff();
  };

  let midiBridge: MidiBridge | undefined;

  const mount = async () => {
    const panel = await output.createGui();
    if (!active) return;

    const play = document.createElement("section");
    play.className = "demo-play";
    play.setAttribute("aria-label", "Keyboard");
    play.innerHTML = `
      <div class="play-toolbar">
        <div class="play-group">
          <button type="button" class="play-btn" data-oct-down title="Octave down (Z)">−</button>
          <span class="play-range" data-range>C4–F5</span>
          <button type="button" class="play-btn" data-oct-up title="Octave up (X)">+</button>
        </div>
        <button type="button" class="play-btn" data-sustain aria-pressed="false">Sustain</button>
        <div class="play-group">
          <select class="play-select" data-arp-mode aria-label="Arpeggiator">
            <option value="off">Arp Off</option>
            <option value="up">Arp Up</option>
            <option value="down">Arp Down</option>
            <option value="up-down">Arp Up-Down</option>
            <option value="random">Arp Random</option>
          </select>
          <select class="play-select" data-arp-rate data-arp-controls aria-label="Arp rate" hidden>
            <option value="1/4">1/4</option>
            <option value="1/8" selected>1/8</option>
            <option value="1/16">1/16</option>
          </select>
          <input class="play-bpm" type="number" min="50" max="220" value="120" data-arp-bpm data-arp-controls aria-label="BPM" hidden>
          <select class="play-select" data-arp-octaves data-arp-controls aria-label="Arp octaves" hidden>
            <option value="1">1 oct</option><option value="2">2 oct</option>
          </select>
          <select class="play-select" data-arp-gate data-arp-controls aria-label="Arp gate length" hidden>
            <option value="0.35">Short</option><option value="0.72" selected>Normal</option><option value="0.95">Long</option>
          </select>
          <button type="button" class="play-btn" data-arp-latch aria-pressed="false" hidden>Latch</button>
        </div>
        <div class="play-group play-right">
          <button type="button" class="play-btn" data-midi-connect>MIDI</button>
          <button type="button" class="play-btn" data-demo-phrase>▶ Demo</button>
          <button type="button" class="play-btn" data-panic title="Stop all notes">Panic</button>
        </div>
      </div>
      <div class="demo-piano-wrap" data-piano-host></div>
    `;

    const piano = document.createElement("div");
    piano.className = "demo-piano";
    piano.setAttribute("aria-label", "Chromatic keyboard");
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

      button.dataset.offset = String(item.offset);
      button.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;
        event.preventDefault();
        pointers.add(event.pointerId);
        piano.setPointerCapture(event.pointerId);
        playOffset("pointer:" + event.pointerId, item.offset);
      });
      const focusId = "focus:" + item.offset;
      button.addEventListener("keydown", event => {
        if ([" ", "Enter"].includes(event.key)) {
          event.preventDefault();
          if (!event.repeat) playOffset(focusId, item.offset);
        }
      });
      button.addEventListener("keyup", event => { if ([" ", "Enter"].includes(event.key)) releaseKey(focusId); });
      button.addEventListener("blur", () => releaseKey(focusId));
      piano.append(button);
    });

    piano.addEventListener("pointermove", event => {
      if (!pointers.has(event.pointerId)) return;
      const key = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-offset]");
      const id = "pointer:" + event.pointerId;
      if (key && piano.contains(key)) playOffset(id, Number(key.dataset.offset));
      else releaseKey(id);
    });
    const finishPointer = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      releaseKey("pointer:" + event.pointerId);
    };
    piano.addEventListener("pointerup", finishPointer);
    piano.addEventListener("pointercancel", finishPointer);
    piano.addEventListener("lostpointercapture", finishPointer);
    play.querySelector("[data-piano-host]")!.append(piano);

    const rangeEl = play.querySelector<HTMLElement>("[data-range]")!;
    const midiConnectBtn = play.querySelector<HTMLButtonElement>("[data-midi-connect]")!;
    const sustainBtn = play.querySelector<HTMLButtonElement>("[data-sustain]")!;
    const arpModeEl = play.querySelector<HTMLSelectElement>("[data-arp-mode]")!;
    const arpRateEl = play.querySelector<HTMLSelectElement>("[data-arp-rate]")!;
    const arpBpmEl = play.querySelector<HTMLInputElement>("[data-arp-bpm]")!;
    const arpLatchBtn = play.querySelector<HTMLButtonElement>("[data-arp-latch]")!;
    const arpControlNodes = play.querySelectorAll<HTMLElement>("[data-arp-controls]");
    const demoPhraseBtn = play.querySelector<HTMLButtonElement>("[data-demo-phrase]")!;
    const panicBtn = play.querySelector<HTMLButtonElement>("[data-panic]")!;

    const refreshKeyLabels = () => {
      const startMidi = (baseOctave + 1) * 12;
      const endMidi = startMidi + 17;
      rangeEl.textContent = `${midiToNoteName(startMidi)}–${midiToNoteName(endMidi)}`;
      CHROMATIC_KEYS.forEach(item => {
        const name = midiToNoteName(startMidi + item.offset);
        const span = keyLabels.get(item.offset);
        if (span) span.textContent = item.black ? "" : name;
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

    sustainBtn.addEventListener("click", () => {
      sustainHeld = !sustainHeld;
      sustainBtn.setAttribute("aria-pressed", String(sustainHeld));
      output.sendCommand({ type: "controlChange", number: 64, value: sustainHeld ? 127 : 0, channel: 1 });
    }, { signal: events.signal });

    const octaves = play.querySelector<HTMLSelectElement>("[data-arp-octaves]")!;
    const gate = play.querySelector<HTMLSelectElement>("[data-arp-gate]")!;
    const syncArp = () => {
      const mode = arpModeEl.value as ArpMode;
      const on = mode !== "off";
      arpControlNodes.forEach(el => { el.hidden = !on; });
      arpLatchBtn.hidden = !on;
      channels.forEach(instance => instance.configure({
        mode, rate: arpRateEl.value as ArpRate, bpm: Number(arpBpmEl.value) || 120,
        octaves: Number(octaves.value), gate: Number(gate.value),
      }));
      arpBpmEl.value = String(arp.config.bpm);
    };
    octaves.addEventListener("change", syncArp);
    gate.addEventListener("change", syncArp);
    arpModeEl.addEventListener("change", syncArp, { signal: events.signal });
    arpRateEl.addEventListener("change", syncArp, { signal: events.signal });
    arpBpmEl.addEventListener("change", syncArp, { signal: events.signal });
    arpLatchBtn.addEventListener("click", () => {
      const next = !arp.config.latch;
      arpLatchBtn.setAttribute("aria-pressed", String(next));
      channels.forEach(instance => instance.configure({ latch: next }));
    }, { signal: events.signal });

    panicBtn.addEventListener("click", releaseAll, { signal: events.signal });

    demoPhraseBtn.addEventListener("click", () => {
      if (!output.options.patch) return;
      if (phraseTimers.length) { stopPhrase(); return; }
      demoPhraseBtn.textContent = "■ Stop";
      void context.resume();
      const root = (baseOctave + 1) * 12;
      const eventsSeq: Array<{ at: number; dur: number; notes: number[]; vel: number }> = [
        { at: 0, dur: 460, notes: [root, root + 4, root + 7], vel: 96 },
        { at: 520, dur: 400, notes: [root + 9, root + 12], vel: 102 },
        { at: 980, dur: 460, notes: [root + 5, root + 9, root + 12], vel: 94 },
        { at: 1500, dur: 700, notes: [root + 7, root + 11, root + 14], vel: 108 },
      ];
      for (const step of eventsSeq) {
        phraseTimers.push(setTimeout(() => { step.notes.forEach(n => pressKey("demo:" + n, n, step.vel)); }, step.at));
        phraseTimers.push(setTimeout(() => { step.notes.forEach(n => releaseKey("demo:" + n)); }, step.at + step.dur));
      }
      const last = eventsSeq[eventsSeq.length - 1];
      phraseTimers.push(setTimeout(stopPhrase, last.at + last.dur));
    }, { signal: events.signal });

    midiBridge = new MidiBridge(
      command => {
        const channel = command.channel ?? 1;
        const id = "midi:" + channel + ":" + command.number;
        if (command.type === "noteOn") pressKey(id, command.number, command.velocity, channel);
        else if (command.type === "noteOff") releaseKey(id);
        else {
          if (command.type === "controlChange" && [120, 123].includes(command.number)) {
            channels.get(channel)?.clear();
            for (const [source, key] of held) if (key.channel === channel) releaseKey(source);
          }
          output.sendCommand(command);
        }
      },
      status => {
        if (!status.supported) { midiConnectBtn.hidden = true; return; }
        midiConnectBtn.title = status.error ?? status.devices.join(", ");
        midiConnectBtn.textContent = status.error ? "Retry MIDI" : status.connected ? `MIDI: ${status.devices[0]}` : "MIDI Ready";
        midiConnectBtn.setAttribute("aria-pressed", String(status.connected));
      },
      undefined, releaseAll,
    );
    if (!MidiBridge.isSupported()) midiConnectBtn.hidden = true;
    midiConnectBtn.addEventListener("click", () => { void context.resume(); void midiBridge?.connect(); }, { signal: events.signal });

    const updateKeyboard = () => {
      const ready = !!output.options.patch;
      const blocked = !ready || ["recording", "requesting-microphone"].includes(output.state.stage);
      if (blocked) releaseAll();
      keyButtons.forEach(button => { button.disabled = blocked; });
      demoPhraseBtn.disabled = blocked;
    };
    output.addEventListener(EVENT_SYNTH_STATE_CHANGED, updateKeyboard, { signal: events.signal });
    refreshKeyLabels();
    updateKeyboard();
    card.replaceChildren(panel, play);
  };
  void mount();

  window.addEventListener("keydown", event => {
    if (event.key === "Escape") { releaseAll(); return; }
    if ((event.ctrlKey || event.metaKey) && !event.altKey &&
        !(event.target instanceof Element && event.target.closest("input,textarea,[contenteditable=true]"))) {
      const key = event.key.toLowerCase();
      if (key === "z" || key === "y") {
        event.preventDefault();
        if (key === "y" || event.shiftKey) output.redo();
        else output.undo();
        return;
      }
    }
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const interactive = event.target instanceof Element ? event.target.closest("input:not([type=range]),textarea,select,[contenteditable=true]") : null;
    if (interactive && !interactive.closest(".demo-piano")) return;
    const lower = event.key.toLowerCase();
    if (lower === "z") { card.querySelector<HTMLButtonElement>("[data-oct-down]")?.click(); return; }
    if (lower === "x") { card.querySelector<HTMLButtonElement>("[data-oct-up]")?.click(); return; }
    const found = CHROMATIC_KEYS.find(k => k.key === lower);
    if (found) { event.preventDefault(); playOffset("key:" + (event.code || lower), found.offset); }
  }, { signal: events.signal });

  window.addEventListener("keyup", event => {
    releaseKey("key:" + (event.code || event.key.toLowerCase()));
  }, { signal: events.signal });

  window.addEventListener("blur", releaseAll, { signal: events.signal });
  let pendingSave: ReturnType<typeof setTimeout> | undefined;
  const flushPatch = () => {
    if (pendingSave === undefined) return;
    clearTimeout(pendingSave);
    pendingSave = undefined;
    try { localStorage.setItem("describe-synth-patch", JSON.stringify(output.options.patch)); }
    catch { /* Storage may be unavailable or full. */ }
  };
  window.addEventListener("pagehide", flushPatch, { signal: events.signal });
  output.addEventListener(EVENT_CONFIGURATION_CHANGED, () => {
    if (output.options.patch?.model !== "factory-starter-synth") {
      activePreset = null;
      updateStarterHighlight();
    }
    clearTimeout(pendingSave);
    pendingSave = setTimeout(flushPatch, 350);
  }, { signal: events.signal });

  return () => {
    active = false;
    stopPhrase();
    flushPatch();
    channels.forEach(instance => instance.destroy());
    midiBridge?.destroy();
    modelSetup?.destroy();
    events.abort();
    output.destroy();
    void context.close();
  };
}
