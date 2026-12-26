// Pure DSP shared by the worker, the Output plugin, and the acoustic regression tests.
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export function frequencyToNoteInfo(frequency) {
  if (!Number.isFinite(frequency) || frequency <= 0) return { midi: 60, name: "C4", cents: 0 };
  const exactMidi = 69 + 12 * Math.log2(frequency / 440);
  const midi = Math.round(exactMidi);
  const cents = Math.round((exactMidi - midi) * 100) || 0;
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return { midi, name: `${note}${octave}`, cents };
}

export function interpret(description) {
  const text = description.trim().slice(0, 1500);
  if (!text) throw new Error("No speech was detected. Hold the button and describe an instrument or sound.");
  const event = /\b(hit|impact|crash|shatter|breaking|knock|pluck|plucked|drum|drums|percussion|percussive|bang|click|snap|bark|barks|barking|woof|woofs|meow|roar|roars|growl|dinosaur|dog|cat|thunder|splash|clap|snare|kick|hi-?hat|cymbal|tom|rimshot|gunshot|whip|slap|stomp|chirp|tweet|croak|drip|drop|pop|zap|laser|pew|whoosh|thud|punch|boom|bell|chime|gong|ding|ping|struck|footstep|sneeze|cough)\b/i.test(text);
  const sustained = /\b(sustain\w*|continuous\w*|pad|drone|loop\w*|ambient|atmosphere|atmospheric|bowed|organ|choir|hum|humming|wind|rain|ocean|waves|engine|purr|purring|held|long\s+note|evolving)\b/i.test(text);
  const oneShot = event && !sustained;
  // Describe the sound itself; do not turn animal/event requests into instrument prompts.
  let acoustic = text.replace(/^(?:(?:please|could you|can you)\s+)?(?:make (?:it|this) sound like|sound like|give me|create|generate|i(?:'d| would)? (?:want|like)(?: something like)?)\s+/i, "");
  acoustic = acoustic
    .replace(/\bwoofs?\b/gi, "dog bark")
    .replace(/\bdinosaur\b/gi, "dinosaur creature with a deep, rough, chesty roar")
    .replace(/\bpew\b/gi, "sci-fi laser zap")
    .replace(/\bwhoosh\b/gi, "airy wind whoosh sweep");
  const subject = acoustic.slice(0, 300);

  const slowAttack = /\b(slow|soft|gentle|pad|swell|ambient|evolving|bowed|dreamy)\b/i.test(text);
  const fastAttack = /\b(punchy|snappy|sharp|percussive|staccato|click|plucked|pluck|tight)\b/i.test(text);
  const shortRelease = /\b(short|tight|staccato|dry|muted|dampened|clipped)\b/i.test(text);
  const longRelease = /\b(long|lush|ringing|resonant|cathedral|echoing|ethereal|shimmer|reverb|cave|cavern|hall|cosmic|space)\b/i.test(text);

  const dark = /\b(warm|muffled|dark|underwater|lo-?fi|sub|deep|mellow|velvet)\b/i.test(text);
  const spacious = /\b(cathedral|hall|cavern|cave|ethereal|dreamy|ambient|distant|space|cosmic|shimmer)\b/i.test(text);
  const dry = /\b(dry|close|tight|intimate)\b/i.test(text);

  const spec = {
    prompt: `${subject}. Isolated ${oneShot ? "single sound event with its natural attack and decay" : "sound"}, ${spacious && !dry ? "spacious natural resonance" : "dry close recording"}.`,
    semanticPrompt: subject,
    attack: slowAttack ? 0.15 : fastAttack ? 0.004 : 0.008,
    release: shortRelease ? 0.08 : longRelease ? 0.9 : 0.3,
    oneShot,
  };
  if (dark) spec.suggestedCutoff = 3200;
  if (spacious && !dry) spec.suggestedReverb = 0.28;
  return spec;
}

/** A tuned source-driven damped waveguide resonator; never substitutes an oscillator for the source. */
export function applyPitchEmphasis(source, sampleRate, frequency, amount = 0) {
  if (!Number.isFinite(amount) || amount < 0 || amount > 1) throw new Error("Pitch emphasis must be between zero and one.");
  if (!amount) return new Float32Array(source);
  const delay = Math.max(2, sampleRate / frequency);
  const resonated = new Float32Array(source.length);
  let dryPeak = 0, wetPeak = 0, lp = 0;
  const damp = 0.72, feedback = 0.91;
  for (let i = 0; i < source.length; i++) {
    const position = i - delay, index = Math.floor(position), fraction = position - index;
    const delayed = index < 0 ? 0 : (resonated[index] || 0) * (1 - fraction) + (resonated[index + 1] || 0) * fraction;
    lp += damp * (delayed - lp);
    resonated[i] = source[i] + feedback * lp;
    dryPeak = Math.max(dryPeak, Math.abs(source[i]));
    wetPeak = Math.max(wetPeak, Math.abs(resonated[i]));
  }
  const scale = wetPeak ? dryPeak / wetPeak : 0;
  return Float32Array.from(source, (value, i) => (1 - amount) * value + amount * resonated[i] * scale);
}

/** Equal-power crossfade loop baker for click-free sustained playback. */
export function applyCrossfadeLoop(pcm, sampleRate, loopStartSeconds, loopEndSeconds, crossfadeSeconds = 0.035) {
  const out = new Float32Array(pcm);
  const loopStart = Math.max(0, Math.min(out.length - 2, Math.round(loopStartSeconds * sampleRate)));
  const loopEnd = Math.max(loopStart + 2, Math.min(out.length, Math.round(loopEndSeconds * sampleRate)));
  const loopLen = loopEnd - loopStart;
  const maxFade = Math.min(loopStart, Math.floor(loopLen * 0.35), Math.round(Math.max(0, crossfadeSeconds) * sampleRate));
  if (maxFade < 8) return out;
  for (let k = 0; k < maxFade; k++) {
    const t = (k + 0.5) / maxFade;
    const wOut = Math.cos(t * Math.PI * 0.5);
    const wIn = Math.sin(t * Math.PI * 0.5);
    const dst = loopEnd - maxFade + k;
    const src = loopStart - maxFade + k;
    out[dst] = pcm[dst] * wOut + pcm[src] * wIn;
  }
  return out;
}

/** Build the final playable AudioBuffer PCM with trim, reverse, pitch emphasis, and crossfade looping. */
export function buildPlayablePcm(source, sampleRate, rootFrequency, options = {}) {
  const {
    pitchEmphasis = 0,
    trimStart = 0,
    trimEnd = 1,
    reverse = false,
    loop = false,
    loopStart = 0,
    loopEnd = source.length / sampleRate,
    crossfadeLoop = 0.035,
  } = options;

  const minSamples = Math.min(source.length, Math.max(64, Math.floor(sampleRate * 0.04)));
  const startIdx = Math.max(0, Math.min(source.length - minSamples, Math.floor(Math.max(0, Math.min(0.95, trimStart)) * source.length)));
  const endIdx = Math.max(startIdx + minSamples, Math.min(source.length, Math.ceil(Math.max(0.05, Math.min(1, trimEnd)) * source.length)));

  let working = source.slice(startIdx, endIdx);
  if (reverse) working.reverse();

  // Gentle de-click edge fade when trimmed or reversed
  if (startIdx > 0 || endIdx < source.length || reverse) {
    const edgeFade = Math.min(Math.floor(sampleRate * 0.004), Math.floor(working.length / 8));
    for (let i = 0; i < edgeFade; i++) {
      const g = (i + 1) / (edgeFade + 1);
      working[i] *= g;
      working[working.length - 1 - i] *= g;
    }
  }

  if (pitchEmphasis > 0) {
    working = applyPitchEmphasis(working, sampleRate, rootFrequency, pitchEmphasis);
  }

  const trimmedDuration = working.length / sampleRate;
  const startSec = startIdx / sampleRate;
  let relLoopStart = reverse
    ? Math.max(0.01, trimmedDuration - Math.max(0, loopEnd - startSec))
    : Math.max(0.01, loopStart - startSec);
  let relLoopEnd = reverse
    ? Math.min(trimmedDuration - 0.005, trimmedDuration - Math.max(0, loopStart - startSec))
    : Math.min(trimmedDuration - 0.005, loopEnd - startSec);

  if (relLoopEnd - relLoopStart < 0.03 || relLoopStart >= relLoopEnd) {
    relLoopStart = trimmedDuration * 0.25;
    relLoopEnd = Math.max(relLoopStart + 0.02, trimmedDuration * 0.85);
  }
  relLoopStart = Math.max(0, Math.min(trimmedDuration - 0.02, relLoopStart));
  relLoopEnd = Math.max(relLoopStart + 0.01, Math.min(trimmedDuration, relLoopEnd));

  if (loop && crossfadeLoop > 0) {
    working = applyCrossfadeLoop(working, sampleRate, relLoopStart, relLoopEnd, crossfadeLoop);
  }

  return { pcm: working, loopStart: relLoopStart, loopEnd: relLoopEnd };
}

export function estimatePitch(pcm, sampleRate) {
  const stride = Math.max(1, Math.floor(sampleRate / 8000));
  const rate = sampleRate / stride;
  const size = 2048;
  const maxOffset = Math.max(0, pcm.length - size * stride);
  const candidates = [];
  for (const fraction of [0.12, 0.26, 0.42, 0.58, 0.74]) {
    const offset = Math.floor(maxOffset * fraction);
    const frame = new Float32Array(size);
    let energy = 0;
    for (let i = 0; i < size; i++) {
      frame[i] = pcm[offset + i * stride] || 0;
      energy += frame[i] ** 2;
    }
    if (energy / size < 0.00001) continue;
    const min = Math.max(2, Math.floor(rate / 1200));
    const max = Math.min(size / 2, Math.ceil(rate / 45));
    const scores = new Float32Array(max + 2);
    for (let lag = min - 1; lag <= max + 1; lag++) {
      let cross = 0, power = 0;
      for (let i = 0; i < size - lag; i++) {
        const a = frame[i], b = frame[i + lag];
        cross += a * b;
        power += a * a + b * b;
      }
      scores[lag] = power ? 2 * cross / power : 0;
    }
    const peaks = [];
    for (let lag = min; lag <= max; lag++) {
      if (scores[lag] > scores[lag - 1] && scores[lag] >= scores[lag + 1]) peaks.push(lag);
    }
    const best = Math.max(...peaks.map(lag => scores[lag]), 0);
    const lag = peaks.find(lag => scores[lag] >= Math.max(0.82, best * 0.95));
    if (!lag) continue;
    const denominator = scores[lag - 1] - 2 * scores[lag] + scores[lag + 1];
    const delta = denominator ? 0.5 * (scores[lag - 1] - scores[lag + 1]) / denominator : 0;
    candidates.push({ frequency: rate / (lag + delta), confidence: scores[lag] });
  }
  if (candidates.length < 2) return { frequency: 110, confidence: 0 };
  candidates.sort((a, b) => a.frequency - b.frequency);
  const median = candidates[Math.floor(candidates.length / 2)];
  const consistent = candidates.filter(item => Math.abs(12 * Math.log2(item.frequency / median.frequency)) < 0.5);
  return consistent.length >= 2 ? median : { frequency: 110, confidence: 0 };
}

function findLoopPoints(pcm, sampleRate, rootFrequency, fade) {
  const period = sampleRate / rootFrequency;
  // Find the steadiest sustained body segment after the initial attack (20%..88%)
  const minStart = Math.max(fade + 2, Math.floor(pcm.length * 0.22));
  const maxStart = Math.max(minStart + 1, Math.floor(pcm.length * 0.45));
  const maxEnd = Math.max(minStart + 4, pcm.length - fade - 2);

  // Measure short-window RMS to locate the most sustained energy plateau
  const win = Math.max(64, Math.floor(sampleRate * 0.02));
  let bestStart = Math.floor(pcm.length * 0.3);
  let bestEnergy = -1;
  for (let pos = minStart; pos < maxStart; pos += Math.max(16, Math.floor(win / 2))) {
    let e = 0;
    const end = Math.min(pos + win, pcm.length);
    for (let i = pos; i < end; i++) e += pcm[i] * pcm[i];
    if (e > bestEnergy) { bestEnergy = e; bestStart = pos; }
  }

  let loopStart = bestStart;
  while (loopStart < Math.min(maxStart + Math.ceil(period), maxEnd - 4) && !(pcm[loopStart] <= 0 && pcm[loopStart + 1] > 0)) {
    loopStart++;
  }
  if (loopStart >= maxEnd - 4) loopStart = minStart;

  const desiredSpan = Math.min(maxEnd - loopStart, Math.max(period * 4, pcm.length * 0.48));
  const cycles = Math.max(1, Math.floor(desiredSpan / period));
  let loopEnd = Math.min(maxEnd, Math.floor(loopStart + cycles * period));
  const target = loopEnd;
  const searchRadius = Math.min(Math.ceil(period / 2), Math.floor(sampleRate * 0.015));
  let bestScore = Infinity;
  const startSlope = (pcm[loopStart + 1] || 0) - pcm[loopStart];
  for (let i = Math.max(loopStart + 2, target - searchRadius); i < Math.min(maxEnd, target + searchRadius); i++) {
    if (pcm[i] <= 0 && pcm[i + 1] > 0) {
      const slopeDiff = Math.abs(((pcm[i + 1] || 0) - pcm[i]) - startSlope);
      const distPenalty = Math.abs(i - target) / Math.max(1, searchRadius) * 0.05;
      const score = slopeDiff + distPenalty;
      if (score < bestScore) { bestScore = score; loopEnd = i; }
    }
  }
  if (loopEnd <= loopStart + 1) loopEnd = Math.min(pcm.length - 1, loopStart + Math.max(2, Math.floor(pcm.length * 0.4)));
  return { loopStart: loopStart / sampleRate, loopEnd: loopEnd / sampleRate };
}

export function preparePatch(source, sampleRate, description, seed, model = "atauser001/stable-audio-open-small-onnx@8f9544df5933b9ed4a7e8ed7fa6f77b3dd48ddce") {
  if (source.length < sampleRate * 0.1 || source.some(value => !Number.isFinite(value))) {
    throw new Error("The local generator returned invalid audio. The previous instrument is unchanged.");
  }
  let mean = 0, peak = 0;
  for (const value of source) mean += value;
  mean /= source.length;
  const cleaned = Float32Array.from(source, value => value - mean);
  for (const value of cleaned) peak = Math.max(peak, Math.abs(value));
  if (peak < 0.0001) throw new Error("The generated sound is silent. Try another description.");
  let start = 0, end = cleaned.length;
  while (start < end && Math.abs(cleaned[start]) < peak * 0.015) start++;
  start = Math.max(0, start - Math.floor(sampleRate * 0.01));
  while (end > start && Math.abs(cleaned[end - 1]) < peak * 0.005) end--;
  let pcm = cleaned.slice(start, Math.max(start + 1, end));
  if (pcm.length < sampleRate * 0.1) {
    const padded = new Float32Array(Math.ceil(sampleRate * 0.1));
    padded.set(pcm); pcm = padded;
  }
  const pitch = estimatePitch(pcm, sampleRate);
  const spec = interpret(description);
  const mode = pitch.confidence >= 0.82 ? "sample" : "source-texture";
  // Centre unpitched sources on the demo/host keyboard's middle C. Mapping them
  // to A2 made the first C4 key play at 2.38x speed, turning deep barks into squeaks.
  const rootFrequency = mode === "sample" ? pitch.frequency : 261.6255653005986;
  peak = 0;
  for (const value of pcm) peak = Math.max(peak, Math.abs(value));
  const fade = Math.min(Math.floor(sampleRate * 0.005), Math.floor(pcm.length / 4));
  for (let i = 0; i < pcm.length; i++) {
    const edge = Math.min(1, i / Math.max(fade, 1), (pcm.length - 1 - i) / Math.max(fade, 1));
    pcm[i] = pcm[i] / peak * 0.65 * edge;
  }
  const { loopStart, loopEnd } = findLoopPoints(pcm, sampleRate, rootFrequency, fade);
  return {
    version: 1, pcm, originalPcm: new Float32Array(source), pitchEmphasis: 0, sampleRate, rootFrequency, confidence: pitch.confidence,
    mode, description, spec, loopStart, loopEnd,
    seed, model,
  };
}
