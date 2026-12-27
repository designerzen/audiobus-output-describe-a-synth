/** Scoped minimalist hardware-synth faceplate styles travel with the native Output. */
export const GUI_STYLES = `
.describe-synth-panel{
  --ds-face:#1a1a1d;
  --ds-well:#121215;
  --ds-oled:#0b0b0d;
  --ds-key:#232328;
  --ds-line:#2a2a30;
  --ds-line-hi:#3c3c45;
  --ds-text:#f2f1ed;
  --ds-muted:#85858f;
  --ds-signal:#ff5c28;
  --ds-ivory:#ebe9e2;
  --ds-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  display:grid;gap:14px;min-width:0;width:100%;max-width:1040px;padding:18px 20px;box-sizing:border-box;
  container-type:inline-size;font:13px/1.45 Inter,system-ui,-apple-system,sans-serif;
  color:var(--ds-text);background:var(--ds-face);
  border:1px solid var(--ds-line);border-radius:14px;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.05);
  color-scheme:dark;
}
.describe-synth-panel *{box-sizing:border-box}
.describe-synth-panel [hidden]{display:none!important}
.describe-synth-panel h2,.describe-synth-panel p{margin:0}
.describe-synth-panel small{font-size:11px;line-height:1.45;color:var(--ds-muted)}
.describe-synth-panel :focus-visible{outline:2px solid var(--ds-signal);outline-offset:2px}

.describe-synth-panel button,.describe-synth-panel select,.describe-synth-panel textarea,.describe-synth-panel input:not([type=range]):not([type=file]):not([type=checkbox]){
  font:inherit;color:var(--ds-text);background:var(--ds-well);border:1px solid var(--ds-line);
  border-radius:8px;min-height:36px;padding:6px 11px;max-width:100%;
}
.describe-synth-panel button{
  cursor:pointer;font-weight:600;font-size:12px;
  transition:background .12s,border-color .12s,color .12s,transform .08s;
}
.describe-synth-panel button:hover:not(:disabled){background:var(--ds-key);border-color:var(--ds-line-hi)}
.describe-synth-panel button:active:not(:disabled){transform:translateY(1px)}
.describe-synth-panel button:disabled,.describe-synth-panel select:disabled,.describe-synth-panel input:disabled{opacity:.38;cursor:not-allowed}
.describe-synth-panel select{font-size:12px;cursor:pointer}
.describe-synth-panel label{display:grid;gap:5px;font-size:11px;font-weight:600;color:var(--ds-muted);min-width:0}

/* Single sleek command bar: Hold Mic + Prompt + Generate + Settings */
.describe-synth-panel .synth-command{
  display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:8px;align-items:center;
}
.describe-synth-panel .synth-hold{
  display:inline-flex;align-items:center;gap:9px;min-height:44px;padding:0 14px;
  border-radius:10px;border:1px solid var(--ds-line-hi);background:var(--ds-key);
  color:var(--ds-text);white-space:nowrap;touch-action:none;user-select:none;-webkit-user-select:none;
}
.describe-synth-panel .synth-hold:hover:not(:disabled){border-color:var(--ds-signal);background:#282423}
.describe-synth-panel .synth-mic{
  display:grid;place-items:center;width:24px;height:24px;border-radius:50%;
  background:rgba(255,92,40,.14);color:var(--ds-signal);flex:none;
}
.describe-synth-panel .synth-mic svg{width:13px;height:13px}
.describe-synth-panel[data-stage=recording] .synth-hold{
  background:var(--ds-signal);border-color:var(--ds-signal);color:#110906;
  box-shadow:0 0 22px rgba(255,92,40,.35);
}
.describe-synth-panel[data-stage=recording] .synth-hold .synth-mic{background:rgba(0,0,0,.18);color:#110906}

.describe-synth-panel .synth-form{display:flex;gap:8px;align-items:center;min-width:0}
.describe-synth-panel .synth-form textarea{
  flex:1;min-width:0;height:44px;min-height:44px;resize:none;padding:11px 13px;
  line-height:1.35;font-size:13px;background:var(--ds-oled);border-radius:10px;
}
.describe-synth-panel .synth-form textarea::placeholder{color:#5e5e68}
.describe-synth-panel .synth-generate{
  min-height:44px;padding:0 18px;border-radius:10px;
  background:var(--ds-ivory);color:#111113;border-color:var(--ds-ivory);font-weight:700;white-space:nowrap;
}
.describe-synth-panel .synth-generate:hover:not(:disabled){background:#ffffff;border-color:#ffffff}
.describe-synth-panel .synth-gear{
  min-height:44px;min-width:44px;padding:0 11px;border-radius:10px;
  background:var(--ds-well);color:var(--ds-muted);font-size:15px;
}
.describe-synth-panel .synth-gear[aria-expanded=true]{color:var(--ds-text);border-color:var(--ds-line-hi);background:var(--ds-key)}

/* Dynamic status bar — only shown while recording, generating, or error */
.describe-synth-panel .synth-status-wrap{
  display:grid;gap:7px;padding:9px 12px;background:var(--ds-oled);
  border:1px solid var(--ds-line);border-radius:9px;
}
.describe-synth-panel .synth-status-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
.describe-synth-panel [data-status]{font:500 11.5px/1.35 var(--ds-mono);color:var(--ds-muted);overflow-wrap:anywhere;min-width:0}
.describe-synth-panel[data-stage=error] .synth-status-wrap{border-color:rgba(255,92,40,.6)}
.describe-synth-panel[data-stage=error] [data-status]{color:#ff9b7a}
.describe-synth-panel .synth-cancel{flex:none;font-size:11px;min-height:26px;padding:2px 10px}
.describe-synth-panel progress{width:100%;height:3px;accent-color:var(--ds-signal);border:0;border-radius:3px;overflow:hidden}
.describe-synth-panel progress::-webkit-progress-bar{background:#222228}
.describe-synth-panel progress::-webkit-progress-value{background:var(--ds-signal)}

/* Expandable settings drawer */
.describe-synth-panel .synth-settings-drawer{
  display:grid;gap:12px;padding:13px 14px;border:1px solid var(--ds-line);
  border-radius:10px;background:var(--ds-well);
}
.describe-synth-panel .synth-field-grid{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
.describe-synth-panel .synth-field-grid-4{display:grid;gap:10px;grid-template-columns:repeat(4,minmax(0,1fr))}
.describe-synth-panel .synth-check-row{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--ds-text);cursor:pointer}
.describe-synth-panel .synth-check-row input{accent-color:var(--ds-signal);width:14px;height:14px;margin:0}
.describe-synth-panel .synth-companion-row{display:flex;gap:6px}
.describe-synth-panel .synth-companion-row input{flex:1;min-width:0}

/* Hero OLED Display */
.describe-synth-panel .synth-oled{
  border:1px solid #26262c;border-radius:12px;background:var(--ds-oled);
  overflow:hidden;box-shadow:inset 0 2px 12px rgba(0,0,0,.6);
}
.describe-synth-panel .synth-empty{
  display:grid;justify-items:center;gap:12px;padding:28px 18px;text-align:center;
}
.describe-synth-panel .synth-empty strong{font-size:14px;font-weight:650}
.describe-synth-panel .synth-starter-row{display:flex;flex-wrap:wrap;justify-content:center;gap:6px}
.describe-synth-panel .synth-starter-btn{
  font-size:11.5px;min-height:32px;padding:5px 13px;border-radius:99px;
  background:var(--ds-key);border:1px solid var(--ds-line-hi);color:var(--ds-text);
}
.describe-synth-panel .synth-starter-btn:hover:not(:disabled){border-color:var(--ds-signal);color:var(--ds-signal)}

.describe-synth-panel .synth-oled-hud{
  display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
  padding:9px 13px;border-bottom:1px solid #18181d;
}
.describe-synth-panel .synth-oled-title{display:flex;align-items:baseline;gap:10px;min-width:0;flex-wrap:wrap}
.describe-synth-panel .synth-patch-name{font-weight:650;font-size:13.5px;color:var(--ds-text);overflow-wrap:anywhere}
.describe-synth-panel .synth-pitch-pill{font:500 11px/1 var(--ds-mono);color:var(--ds-muted)}
.describe-synth-panel .synth-oled-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.describe-synth-panel .synth-oled-actions select{
  min-height:28px;padding:3px 8px;font-size:11px;background:#141418;border-color:#26262e;border-radius:6px;
}
.describe-synth-panel .synth-oled-actions button{
  min-height:28px;padding:3px 10px;font-size:11px;background:#141418;border-color:#26262e;border-radius:6px;
}
.describe-synth-panel .synth-oled-actions .synth-play-btn{
  color:var(--ds-signal);border-color:rgba(255,92,40,.45);background:rgba(255,92,40,.08);
}
.describe-synth-panel .synth-oled-actions .synth-play-btn:hover:not(:disabled){background:rgba(255,92,40,.18);border-color:var(--ds-signal)}
.describe-synth-panel .synth-waveform{width:100%;height:112px;display:block;touch-action:none}

/* Clean Curated Knob Console */
.describe-synth-panel .synth-console{display:grid;gap:12px}
.describe-synth-panel .synth-tabs-row{
  display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;
}
.describe-synth-panel .synth-tabs{
  display:inline-flex;gap:2px;padding:3px;border-radius:9px;
  background:var(--ds-well);border:1px solid var(--ds-line);
}
.describe-synth-panel .synth-tab{
  font:600 11px/1 Inter,system-ui,sans-serif;min-height:27px;padding:5px 12px;
  border:0;border-radius:6px;background:transparent;color:var(--ds-muted);
}
.describe-synth-panel .synth-tab:hover:not(:disabled){color:var(--ds-text);background:transparent}
.describe-synth-panel .synth-tab[aria-selected=true]{background:var(--ds-key);color:var(--ds-text);box-shadow:0 1px 2px rgba(0,0,0,.35)}
.describe-synth-panel .synth-tab-reset{
  font:500 11px/1 Inter,system-ui,sans-serif;min-height:28px;padding:4px 10px;
  background:transparent;border-color:transparent;color:var(--ds-muted);
}
.describe-synth-panel .synth-tab-reset:hover:not(:disabled){color:var(--ds-text);background:var(--ds-well);border-color:var(--ds-line)}

.describe-synth-panel .synth-tab-panel{
  padding:16px 14px;border-radius:12px;background:var(--ds-well);border:1px solid var(--ds-line);
  display:grid;gap:14px;
}

/* Spacious, high-craft rotary dials */
.describe-synth-panel .synth-knob-strip{
  display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px 8px;justify-items:center;
}
.describe-synth-panel .synth-knob-grid-5{
  display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px 8px;justify-items:center;
}
.describe-synth-panel .knob-cell{
  display:grid;justify-items:center;gap:5px;width:100%;min-width:0;text-align:center;position:relative;
}
.describe-synth-panel .knob-cell[data-disabled=true]{opacity:.35;pointer-events:none}
.describe-synth-panel .knob-dial{
  width:52px;height:52px;cursor:ns-resize;user-select:none;-webkit-user-select:none;touch-action:none;
  position:relative;border-radius:50%;
}
.describe-synth-panel .knob-dial svg{width:100%;height:100%;display:block;overflow:visible}
.describe-synth-panel .knob-track{fill:none;stroke:#26262d;stroke-width:2.8;stroke-linecap:round}
.describe-synth-panel .knob-arc{fill:none;stroke:var(--ds-ivory);stroke-width:3;stroke-linecap:round}
.describe-synth-panel .knob-amber .knob-arc{stroke:var(--ds-signal)}
.describe-synth-panel .knob-cyan .knob-arc{stroke:#c6cad2}
.describe-synth-panel .knob-cap{
  fill:#222227;stroke:#373740;stroke-width:1.25;
  filter:drop-shadow(0 3px 4px rgba(0,0,0,.55));
}
.describe-synth-panel .knob-dial:hover .knob-cap,.describe-synth-panel .knob-dragging .knob-cap{fill:#292930;stroke:#52525e}
.describe-synth-panel .knob-needle{stroke:var(--ds-signal);stroke-width:2.2;stroke-linecap:round}
.describe-synth-panel .knob-cell input[type=range]{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
.describe-synth-panel .knob-cell:focus-within .knob-dial{outline:2px solid var(--ds-signal);outline-offset:2px}
.describe-synth-panel .knob-name{font:600 10px/1.1 var(--ds-mono);text-transform:uppercase;letter-spacing:.06em;color:var(--ds-muted)}
.describe-synth-panel .knob-cell output{font:600 11px/1.1 var(--ds-mono);color:var(--ds-text)}

.describe-synth-panel .synth-sub-selects{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.describe-synth-panel .synth-adsr-preview{
  width:100%;height:34px;border-radius:7px;background:var(--ds-oled);border:1px solid #222228;display:block;
}

/* Library / Bank tab */
.describe-synth-panel .synth-io-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.describe-synth-panel .synth-import{
  position:relative;display:inline-flex;align-items:center;min-height:36px;padding:6px 12px;
  border:1px solid var(--ds-line);border-radius:8px;background:var(--ds-face);cursor:pointer;font-weight:600;font-size:12px;color:var(--ds-text);
}
.describe-synth-panel .synth-import:hover{background:var(--ds-key);border-color:var(--ds-line-hi)}
.describe-synth-panel .synth-file{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
.describe-synth-panel .synth-bank-list{display:grid;gap:6px;max-height:170px;overflow-y:auto}
.describe-synth-panel .synth-bank-item{
  display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 11px;
  border-radius:8px;background:var(--ds-face);border:1px solid var(--ds-line);
}
.describe-synth-panel .synth-bank-item strong{display:block;font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:300px}
.describe-synth-panel .synth-bank-item small{font:500 10px/1 var(--ds-mono);color:var(--ds-muted)}
.describe-synth-panel .synth-bank-btns{display:flex;gap:5px;flex:none}
.describe-synth-panel .synth-bank-btns button{min-height:28px;padding:3px 10px;font-size:11px}
.describe-synth-panel .synth-details-box{
  display:grid;gap:8px;padding:10px 12px;border-radius:8px;background:var(--ds-oled);border:1px solid #222228;
}
.describe-synth-panel [data-details]{white-space:pre-wrap;overflow-wrap:anywhere;font:500 10.5px/1.6 var(--ds-mono);color:var(--ds-muted)}
.describe-synth-panel .synth-preview-note{grid-template-columns:1fr 84px;align-items:center}

@container(max-width:680px){
  .describe-synth-panel .synth-command{grid-template-columns:minmax(0,1fr) auto}
  .describe-synth-panel .synth-hold{grid-column:1}
  .describe-synth-panel .synth-gear{grid-column:2;grid-row:1}
  .describe-synth-panel .synth-form{grid-column:1/-1}
  .describe-synth-panel .synth-knob-strip{grid-template-columns:repeat(3,minmax(0,1fr))}
  .describe-synth-panel .synth-knob-grid-5{grid-template-columns:repeat(3,minmax(0,1fr))}
  .describe-synth-panel .synth-field-grid-4{grid-template-columns:repeat(2,minmax(0,1fr))}
  .describe-synth-panel .synth-sub-selects{grid-template-columns:1fr}
}
@container(max-width:440px){
  .describe-synth-panel{padding:14px}
  .describe-synth-panel .synth-knob-strip,.describe-synth-panel .synth-knob-grid-5{grid-template-columns:repeat(2,minmax(0,1fr))}
  .describe-synth-panel .synth-field-grid,.describe-synth-panel .synth-field-grid-4{grid-template-columns:1fr}
}
@media(prefers-reduced-motion:reduce){.describe-synth-panel *{animation:none!important;transition:none!important}}
`;
