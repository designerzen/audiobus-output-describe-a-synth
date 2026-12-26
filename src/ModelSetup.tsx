import { useEffect, useRef, useState } from "react";
// @ts-expect-error Shared browser-native installer, also shipped with the plugin assets.
import { installModels, modelStatus } from "../public/describe-synth/install-models.js";
// @ts-expect-error Shared pinned model manifest.
import { MODEL_BYTES } from "../public/describe-synth/model-manifest.js";

export default function ModelSetup() {
  const [message, setMessage] = useState("Checking local AI models…");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(false);
  const request = useRef<AbortController | undefined>(undefined);
  const base = new URL("describe-synth/", document.baseURI).href;

  useEffect(() => {
    let active = true;
    void modelStatus(base).then((status: { ready: boolean; missing: unknown[]; total: number }) => {
      if (!active) return;
      setReady(status.ready);
      setMessage(status.ready
        ? "AI models cached locally on this device."
        : `Install ${(MODEL_BYTES / 1e9).toFixed(1)} GB local AI weights to generate custom voice/text sounds (starter synths & mic sampling work right now).`);
    }).catch((err: Error) => { if (active) { setMessage(err.message); setError(true); } });
    return () => { active = false; request.current?.abort(); };
  }, [base]);

  const install = async (files?: File[]) => {
    if (request.current) return;
    const controller = request.current = new AbortController();
    setBusy(true); setProgress(0); setError(false);
    try {
      await navigator.storage?.persist?.();
      await installModels(base, { files, signal: controller.signal, report: (update: { message: string; completed: number; total: number }) => {
        if (!controller.signal.aborted) { setMessage(update.message); setProgress(update.completed / update.total); }
      } });
      if (!controller.signal.aborted) setReady(true);
    } catch (err) {
      setError(!controller.signal.aborted);
      setMessage(controller.signal.aborted ? "Setup paused. Cached files are kept; retry anytime." : err instanceof Error ? err.message : String(err));
    } finally { if (request.current === controller) request.current = undefined; setBusy(false); }
  };

  return (
    <section className="model-bar" data-ready={ready} data-error={error} aria-label="Local AI model setup">
      <div className="model-bar-row">
        <span className="model-led" aria-hidden="true" />
        <span className="model-bar-title">{ready ? "AI Engine Ready" : "AI Weights"}</span>
        <span className="model-bar-msg" role={error ? "alert" : "status"}>{message}</span>
        {!ready && (
          <div className="model-bar-actions">
            <button className="model-btn-primary" type="button" disabled={busy} onClick={() => void install()}>
              {busy ? `${Math.round(progress * 100)}%` : `Download ${(MODEL_BYTES / 1e9).toFixed(1)} GB`}
            </button>
            <label className="model-btn-import">
              Import folder
              <input type="file" multiple {...{ webkitdirectory: "" }} disabled={busy} onChange={event => {
                const files = Array.from(event.target.files ?? []); event.target.value = "";
                if (files.length) void install(files);
              }} />
            </label>
            {busy && <button className="model-btn-cancel" type="button" onClick={() => request.current?.abort()}>Cancel</button>}
            <a className="model-terms-link" href="https://huggingface.co/stabilityai/stable-audio-open-small" target="_blank" rel="noreferrer">Terms</a>
          </div>
        )}
      </div>
      {busy && <progress max="1" value={progress} aria-label="Model setup progress" />}
    </section>
  );
}
