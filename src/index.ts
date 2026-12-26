import OutputDescribeSynth from "./output/output-describe-synth.js";
import type { DescribeSynthOptions } from "./output/output-describe-synth.js";

export { default, EVENT_CONFIGURATION_CHANGED, EVENT_SYNTH_STATE_CHANGED } from "./output/output-describe-synth.js";
export type { DescribeSynthOptions } from "./output/output-describe-synth.js";
export type { IAudioOutput } from "./output/output-interface.js";
export type { FilterType, NoteCommand, PatchPipeline, PipelineRequest, PipelineUpdate, PlayMode, PreparedPatch, SavedPatch, SoundSpec, SpeechSession, SynthShaping } from "./output/types.js";
export { DEFAULT_SHAPING, encodeWav, frequencyToNoteInfo, midiToFrequency, midiToNoteName, resolveShaping } from "./output/dsp-utils.js";
export { MidiBridge, parseMidiMessage } from "./output/midi-bridge.js";
export type { MidiStatus } from "./output/midi-bridge.js";
export { Arpeggiator } from "./output/arpeggiator.js";
export type { ArpMode, ArpOptions, ArpRate } from "./output/arpeggiator.js";
export { createStarterPatch, STARTER_PRESETS } from "./output/starter-patches.js";
export type { StarterPresetId } from "./output/starter-patches.js";

/** OutputFactory-compatible metadata; installation and registration belong to the host. */
export const describeSynthPlugin = {
  id: "describe-synth",
  name: "Describe a Synth",
  description: "Hold to describe any sound and create a playable instrument locally",
  type: "engine" as const,
  subtype: "instrument" as const,
  category: "Synthesis",
  isAvailable: () => typeof AudioContext !== "undefined" && typeof Worker !== "undefined",
  create(options?: Record<string, unknown>): OutputDescribeSynth {
    if (!options?.audioContext) throw new Error("Describe a Synth requires the host's audioContext.");
    return new OutputDescribeSynth(options as unknown as DescribeSynthOptions);
  },
};
