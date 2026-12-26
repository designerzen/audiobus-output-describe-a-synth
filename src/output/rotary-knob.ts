/**
 * Tactile SVG rotary synth knob synced with a native <input type="range">.
 * Supports vertical pointer drag, Shift fine-tune, scroll wheel, and double-click reset.
 */
const ARC_RADIUS = 19;
const CIRCUMFERENCE = 2 * Math.PI * ARC_RADIUS;
const SWEEP_FRACTION = 270 / 360;
const ARC_LENGTH = CIRCUMFERENCE * SWEEP_FRACTION;

export function enhanceRotaryKnobs(root: ParentNode, signal: AbortSignal): { syncAll: () => void } {
  const updaters: Array<() => void> = [];

  root.querySelectorAll<HTMLElement>("[data-knob]").forEach(host => {
    const input = host.querySelector<HTMLInputElement>('input[type="range"]');
    if (!input) return;
    const defaultVal = Number(host.dataset.default ?? input.defaultValue ?? input.value);
    const accent = host.dataset.accent || "mint";
    const bipolar = host.dataset.bipolar === "true";

    const dial = document.createElement("div");
    dial.className = `knob-dial knob-${accent}`;
    dial.setAttribute("aria-hidden", "true");
    dial.innerHTML = `<svg viewBox="0 0 48 48">
      <circle class="knob-track" cx="24" cy="24" r="${ARC_RADIUS}" stroke-dasharray="${ARC_LENGTH.toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}" transform="rotate(135 24 24)"/>
      <circle class="knob-arc" cx="24" cy="24" r="${ARC_RADIUS}" stroke-dasharray="0 ${CIRCUMFERENCE.toFixed(2)}" transform="rotate(135 24 24)"/>
      <circle class="knob-cap" cx="24" cy="24" r="14"/>
      <line class="knob-needle" x1="24" y1="24" x2="24" y2="12" transform="rotate(-135 24 24)"/>
    </svg>`;

    const arc = dial.querySelector<SVGCircleElement>(".knob-arc")!;
    const needle = dial.querySelector<SVGLineElement>(".knob-needle")!;
    input.before(dial);

    const min = Number(input.min || 0);
    const max = Number(input.max || 1);
    const step = Number(input.step || 0.01);

    const sync = () => {
      const val = Number(input.value);
      const norm = max > min ? Math.max(0, Math.min(1, (val - min) / (max - min))) : 0;
      const angle = -135 + norm * 270;
      needle.setAttribute("transform", `rotate(${angle.toFixed(1)} 24 24)`);
      if (bipolar) {
        const half = ARC_LENGTH * 0.5;
        const delta = Math.abs(norm - 0.5) * ARC_LENGTH;
        if (norm >= 0.5) {
          arc.setAttribute("stroke-dasharray", `${delta.toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`);
          arc.setAttribute("stroke-dashoffset", `${(-half).toFixed(2)}`);
        } else {
          arc.setAttribute("stroke-dasharray", `${delta.toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`);
          arc.setAttribute("stroke-dashoffset", `${(-(half - delta)).toFixed(2)}`);
        }
      } else {
        const filled = norm * ARC_LENGTH;
        arc.setAttribute("stroke-dasharray", `${filled.toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`);
        arc.setAttribute("stroke-dashoffset", "0");
      }
      host.dataset.disabled = String(input.disabled);
    };

    const emit = (nextVal: number, final: boolean) => {
      const clamped = Math.max(min, Math.min(max, nextVal));
      const snapped = step > 0 ? Math.round((clamped - min) / step) * step + min : clamped;
      const fixed = Number(snapped.toFixed(5));
      if (String(fixed) !== input.value) {
        input.value = String(fixed);
        sync();
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (final) input.dispatchEvent(new Event("change", { bubbles: true }));
    };

    let startY = 0;
    let startNorm = 0;
    let pointerId: number | undefined;

    dial.addEventListener("pointerdown", event => {
      if (input.disabled || event.button !== 0) return;
      event.preventDefault();
      pointerId = event.pointerId;
      startY = event.clientY;
      startNorm = max > min ? (Number(input.value) - min) / (max - min) : 0;
      host.classList.add("knob-dragging");
      try { dial.setPointerCapture(event.pointerId); } catch { /* synthetic */ }
    }, { signal });

    dial.addEventListener("pointermove", event => {
      if (pointerId === undefined || event.pointerId !== pointerId) return;
      const sensitivity = event.shiftKey ? 360 : 135;
      const deltaNorm = (startY - event.clientY) / sensitivity;
      emit(min + (startNorm + deltaNorm) * (max - min), false);
    }, { signal });

    const endDrag = (event: PointerEvent) => {
      if (pointerId === undefined || event.pointerId !== pointerId) return;
      pointerId = undefined;
      host.classList.remove("knob-dragging");
      emit(Number(input.value), true);
    };
    dial.addEventListener("pointerup", endDrag, { signal });
    dial.addEventListener("pointercancel", endDrag, { signal });

    dial.addEventListener("dblclick", event => {
      if (input.disabled) return;
      event.preventDefault();
      emit(defaultVal, true);
    }, { signal });

    dial.addEventListener("wheel", event => {
      if (input.disabled) return;
      event.preventDefault();
      const dir = event.deltaY < 0 ? 1 : -1;
      const inc = (max - min) * (event.shiftKey ? 0.01 : 0.04);
      emit(Number(input.value) + dir * Math.max(step, inc), true);
    }, { signal, passive: false });

    input.addEventListener("input", sync, { signal });
    input.addEventListener("change", sync, { signal });

    updaters.push(sync);
    sync();
  });

  return { syncAll: () => updaters.forEach(fn => fn()) };
}
