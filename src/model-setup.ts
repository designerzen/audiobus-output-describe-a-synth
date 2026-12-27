// @ts-expect-error Shared browser-native installer, also shipped with the plugin assets.
import { installModels, modelStatus } from "../public/describe-synth/install-models.js";
// @ts-expect-error Shared pinned model manifest.
import { MODEL_BYTES } from "../public/describe-synth/model-manifest.js";

/** Pure native DOM local AI weight setup strip (hidden automatically when weights are ready). */
export function createModelSetup(): { element: HTMLElement; destroy: () => void } {
  const section = document.createElement("section");
  section.className = "model-bar";
  section.setAttribute("aria-label", "Local AI model setup");
  section.hidden = true;
  section.innerHTML = `
    <div class="model-bar-row">
      <span class="model-bar-msg" role="status" data-msg></span>
      <div class="model-bar-actions">
        <button class="model-btn-primary" type="button" data-download>Download AI models</button>
        <label class="model-btn-import">Import folder<input type="file" multiple webkitdirectory data-import></label>
        <button type="button" data-cancel hidden>Cancel</button>
      </div>
    </div>
    <progress max="1" value="0" aria-label="Model setup progress" hidden></progress>
  `;

  const msgEl = section.querySelector<HTMLElement>("[data-msg]")!;
  const downloadBtn = section.querySelector<HTMLButtonElement>("[data-download]")!;
  const importInput = section.querySelector<HTMLInputElement>("[data-import]")!;
  const cancelBtn = section.querySelector<HTMLButtonElement>("[data-cancel]")!;
  const progressEl = section.querySelector<HTMLProgressElement>("progress")!;

  const base = new URL("describe-synth/", document.baseURI).href;
  const events = new AbortController();
  let active = true;
  let request: AbortController | undefined;

  const setBusy = (busy: boolean, progress = 0) => {
    downloadBtn.disabled = busy;
    importInput.disabled = busy;
    cancelBtn.hidden = !busy;
    progressEl.hidden = !busy;
    progressEl.value = progress;
    downloadBtn.textContent = busy ? `${Math.round(progress * 100)}%` : "Download AI models";
  };

  const setMessage = (text: string, isError = false) => {
    msgEl.textContent = text;
    msgEl.setAttribute("role", isError ? "alert" : "status");
    section.dataset.error = String(isError);
  };

  const install = async (files?: File[]) => {
    if (request) return;
    const controller = request = new AbortController();
    setBusy(true, 0);
    setMessage("Starting local setup…", false);
    try {
      await navigator.storage?.persist?.();
      await installModels(base, {
        files,
        signal: controller.signal,
        report: (update: { message: string; completed: number; total: number }) => {
          if (!controller.signal.aborted) {
            const ratio = update.total ? update.completed / update.total : 0;
            setMessage(update.message, false);
            setBusy(true, ratio);
          }
        },
      });
      if (!controller.signal.aborted) {
        section.hidden = true;
      }
    } catch (err) {
      const aborted = controller.signal.aborted;
      setMessage(
        aborted ? "Paused. Completed files stay cached." : err instanceof Error ? err.message : String(err),
        !aborted,
      );
    } finally {
      if (request === controller) request = undefined;
      setBusy(false, 0);
    }
  };

  downloadBtn.addEventListener("click", () => { void install(); }, { signal: events.signal });
  importInput.addEventListener("change", () => {
    const files = Array.from(importInput.files ?? []);
    importInput.value = "";
    if (files.length) void install(files);
  }, { signal: events.signal });
  cancelBtn.addEventListener("click", () => request?.abort(), { signal: events.signal });

  void modelStatus(base)
    .then((status: { ready: boolean }) => {
      if (!active) return;
      if (status.ready) {
        section.hidden = true;
      } else {
        section.hidden = false;
        setMessage(`Download ${(MODEL_BYTES / 1e9).toFixed(1)} GB local AI weights to generate custom voice/text sounds`);
      }
    })
    .catch((err: Error) => {
      if (!active) return;
      section.hidden = false;
      setMessage(err.message, true);
    });

  return {
    element: section,
    destroy: () => {
      active = false;
      request?.abort();
      events.abort();
    },
  };
}
