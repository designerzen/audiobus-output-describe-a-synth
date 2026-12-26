/** Scoped hardware-synth faceplate styles travel with the native Output; the host needs no stylesheet. */
export const GUI_STYLES = `
.describe-synth-panel{
  --ds-chassis:#12151c;
  --ds-well:#0b0e14;
  --ds-oled:#06080d;
  --ds-surface:#171b24;
  --ds-line:#242a37;
  --ds-line-hi:#343d4f;
  --ds-text:#eef2f7;
  --ds-muted:#8b96aa;
  --ds-mint:#38e8b0;
  --ds-amber:#f5a623;
  --ds-cyan:#56ccf2;
  --ds-coral:#ff6b6b;
  --ds-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  display:grid;gap:9px;min-width:0;width:100%;max-width:1180px;padding:12px 14px;box-sizing:border-box;
  container-type:inline-size;font:13px/1.45 Inter,system-ui,-apple-system,sans-serif;
  color:var(--ds-text);background:linear-gradient(180deg,#161a23 0%,#10131a 100%);
  border:1px solid var(--ds-line);border-radius:14px;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 18px 44px rgba(0,0,0,.42);
  color-scheme:dark;
}
.describe-synth-panel *{box-sizing:border-box}
.describe-synth-panel [hidden]{display:none!important}
.describe-synth-panel h2,.describe-synth-panel h3,.describe-synth-panel p{margin:0}
.describe-synth-panel small{font-size:11px;line-height:1.45;color:var(--ds-muted)}
.describe-synth-panel :focus-visible{outline:2px solid var(--ds-mint);outline-offset:2px}

/* Top hardware nameplate bar */
.describe-synth-panel .synth-topline{
  display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
  padding-bottom:10px;border-bottom:1px solid var(--ds-line);
}
.describe-synth-panel .synth-brand-row{display:flex;align-items:center;gap:10px}
.describe-synth-panel .synth-eyebrow{
  font:700 11px/1 var(--ds-mono);letter-spacing:.14em;text-transform:uppercase;color:var(--ds-text);
}
.describe-synth-panel .synth-subtag{
  font:600 9px/1 var(--ds-mono);letter-spacing:.1em;text-transform:uppercase;
  color:var(--ds-mint);padding:3px 7px;border-radius:4px;
  background:rgba(56,232,176,.1);border:1px solid rgba(56,232,176,.26);
}
.describe-synth-panel .synth-badge{
  display:inline-flex;align-items:center;gap:7px;font:600 10px/1 var(--ds-mono);
  text-transform:uppercase;letter-spacing:.08em;color:var(--ds-muted);
  padding:5px 10px;border-radius:99px;background:var(--ds-well);border:1px solid var(--ds-line);
}
.describe-synth-panel .synth-badge:before{
  content:'';width:7px;height:7px;border-radius:50%;background:#59657a;box-shadow:0 0 0 2px rgba(255,255,255,.04);
}
.describe-synth-panel[data-stage=ready] .synth-badge{color:var(--ds-text);border-color:rgba(56,232,176,.35)}
.describe-synth-panel[data-stage=ready] .synth-badge:before{background:var(--ds-mint);box-shadow:0 0 8px var(--ds-mint)}
.describe-synth-panel[data-stage=recording] .synth-badge{color:#ffd0d0;border-color:rgba(255,107,107,.5)}
.describe-synth-panel[data-stage=recording] .synth-badge:before{background:var(--ds-coral);box-shadow:0 0 8px var(--ds-coral)}
.describe-synth-panel[data-stage=error] .synth-badge{color:#ffd0d0;border-color:rgba(255,107,107,.5)}
.describe-synth-panel[data-stage=error] .synth-badge:before{background:var(--ds-coral)}

/* Shared controls */
.describe-synth-panel button,.describe-synth-panel select,.describe-synth-panel textarea,.describe-synth-panel input:not([type=range]):not([type=file]):not([type=checkbox]){
  font:inherit;color:var(--ds-text);background:var(--ds-well);border:1px solid var(--ds-line);
  border-radius:8px;min-height:34px;padding:6px 10px;max-width:100%;
}
.describe-synth-panel button{
  cursor:pointer;font-weight:600;font-size:12px;
  transition:background .12s,border-color .12s,transform .08s,box-shadow .12s;
}
.describe-synth-panel button:hover:not(:disabled){background:#1e2431;border-color:var(--ds-line-hi)}
.describe-synth-panel button:active:not(:disabled){transform:translateY(1px)}
.describe-synth-panel button:disabled,.describe-synth-panel select:disabled,.describe-synth-panel input:disabled{opacity:.4;cursor:not-allowed}
.describe-synth-panel select{font-size:12px;cursor:pointer}
.describe-synth-panel label{display:grid;gap:4px;font-size:11px;font-weight:600;color:var(--ds-muted);min-width:0}

/* Top Capture & Prompt Strip */
.describe-synth-panel .synth-top-deck{display:grid;gap:10px;grid-template-columns:250px minmax(0,1fr);align-items:stretch}
.describe-synth-panel .synth-voice{display:grid;gap:6px;align-content:stretch}
.describe-synth-panel .synth-hold{
  display:flex;align-items:center;gap:11px;width:100%;min-height:66px;padding:10px 12px;text-align:left;
  border-radius:10px;border:1px solid rgba(245,166,35,.42);
  background:linear-gradient(180deg,#251f16 0%,#1a1610 100%);
  box-shadow:inset 0 1px 0 rgba(255,214,138,.12);
  touch-action:none;user-select:none;-webkit-user-select:none;
}
.describe-synth-panel .synth-hold:hover:not(:disabled){
  border-color:var(--ds-amber);background:linear-gradient(180deg,#2f2619 0%,#201a11 100%);
  box-shadow:0 0 16px rgba(245,166,35,.16);
}
.describe-synth-panel .synth-hold strong{display:block;font-size:12.5px;font-weight:700;color:#fff6e5}
.describe-synth-panel .synth-hold small{display:block;margin-top:2px;font-size:10.5px;color:#cbb895}
.describe-synth-panel .synth-mic{
  display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:50%;
  color:var(--ds-amber);background:rgba(245,166,35,.14);border:1px solid rgba(245,166,35,.35);
}
.describe-synth-panel .synth-mic svg{width:17px;height:17px}
.describe-synth-panel[data-stage=recording] .synth-hold{
  border-color:var(--ds-coral);background:linear-gradient(180deg,#33181a 0%,#221012 100%);
  box-shadow:0 0 20px rgba(255,107,107,.28);
}
.describe-synth-panel[data-stage=recording] .synth-hold .synth-mic{color:#ffd0d0;background:rgba(255,107,107,.22);border-color:var(--ds-coral)}
.describe-synth-panel .synth-wave{display:flex;align-items:center;gap:2.5px;height:20px;margin-left:auto;color:var(--ds-amber)}
.describe-synth-panel .synth-wave i{display:block;width:2.5px;height:7px;border-radius:2px;background:currentColor}
.describe-synth-panel .synth-wave i:nth-child(2),.describe-synth-panel .synth-wave i:nth-child(4){height:13px}
.describe-synth-panel .synth-wave i:nth-child(3){height:19px}
.describe-synth-panel[data-stage=recording] .synth-hold .synth-wave{color:var(--ds-coral)}
.describe-synth-panel[data-stage=recording] .synth-hold .synth-wave i{animation:synth-listening .7s ease-in-out infinite alternate}
.describe-synth-panel[data-stage=recording] .synth-hold .synth-wave i:nth-child(even){animation-delay:-.35s}
.describe-synth-panel .synth-mic-mode{
  display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 9px;
  border:1px solid var(--ds-line);border-radius:8px;background:var(--ds-well);font-size:10.5px;color:var(--ds-muted);
}
.describe-synth-panel .synth-mic-mode label{display:inline-flex;align-items:center;gap:6px;cursor:pointer;color:var(--ds-text);font-size:10.5px;font-weight:500}
.describe-synth-panel .synth-mic-mode input[type=checkbox]{accent-color:var(--ds-amber);width:13px;height:13px;margin:0;cursor:pointer}

/* Prompt Console */
.describe-synth-panel .synth-prompt-deck{display:grid;gap:6px;align-content:space-between}
.describe-synth-panel .synth-form{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:stretch}
.describe-synth-panel .synth-form textarea{
  width:100%;min-height:66px;height:66px;resize:none;line-height:1.4;font-size:13px;padding:9px 11px;
  background:var(--ds-oled);border:1px solid var(--ds-line);border-radius:10px;
}
.describe-synth-panel .synth-form textarea::placeholder{color:#5e697d}
.describe-synth-panel .synth-form-btns{display:grid;gap:6px;align-content:stretch}
.describe-synth-panel .synth-generate{
  background:linear-gradient(180deg,#44f0ba 0%,#28c997 100%);color:#061611;border-color:#44f0ba;
  font-weight:700;padding:0 14px;min-height:36px;white-space:nowrap;
}
.describe-synth-panel .synth-generate:hover:not(:disabled){background:linear-gradient(180deg,#64f7c8 0%,#33dca7 100%);border-color:#64f7c8}
.describe-synth-panel .synth-surprise{font-size:11px;min-height:24px;padding:3px 10px;background:var(--ds-surface);color:var(--ds-muted)}
.describe-synth-panel .synth-chips{display:flex;flex-wrap:nowrap;gap:5px;align-items:center;overflow-x:auto;scrollbar-width:none}.describe-synth-panel .synth-chips::-webkit-scrollbar{display:none}
.describe-synth-panel .synth-chip{
  flex:none;white-space:nowrap;font-size:10.5px;font-weight:500;min-height:24px;padding:3px 9px;border-radius:99px;
  background:var(--ds-well);border:1px solid var(--ds-line);color:var(--ds-muted);
}
.describe-synth-panel .synth-chip:hover:not(:disabled){color:var(--ds-text);border-color:var(--ds-mint);background:rgba(56,232,176,.08)}

/* Compact LED status strip + inline settings disclosure */
.describe-synth-panel .synth-meta-strip{
  display:grid;gap:8px;grid-template-columns:minmax(0,1fr) minmax(240px,340px);align-items:start;
}
.describe-synth-panel .synth-status-wrap{
  display:grid;gap:6px;padding:7px 11px;background:var(--ds-oled);
  border:1px solid var(--ds-line);border-radius:8px;
}
.describe-synth-panel .synth-status-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
.describe-synth-panel [data-status]{font:500 11.5px/1.35 var(--ds-mono);color:var(--ds-muted);overflow-wrap:anywhere;min-width:0}
.describe-synth-panel[data-stage=error] .synth-status-wrap{border-color:rgba(255,107,107,.55)}
.describe-synth-panel[data-stage=error] [data-status]{color:#ffadad}
.describe-synth-panel .synth-cancel{flex:none;font-size:10.5px;min-height:26px;padding:2px 9px;border-color:rgba(255,107,107,.5);color:#ffb8b8}
.describe-synth-panel progress{width:100%;height:3px;accent-color:var(--ds-mint);border:0;border-radius:3px;overflow:hidden}
.describe-synth-panel progress::-webkit-progress-bar{background:#1b2230}
.describe-synth-panel progress::-webkit-progress-value{background:var(--ds-mint)}

/* Collapsible generation settings */
.describe-synth-panel details.synth-settings{
  border:1px solid var(--ds-line);border-radius:8px;background:var(--ds-well);padding:0 11px;
}
.describe-synth-panel details.synth-settings summary{
  cursor:pointer;font-size:11px;font-weight:600;color:var(--ds-muted);padding:7px 0;list-style:none;
  display:flex;align-items:center;justify-content:space-between;gap:8px;
}
.describe-synth-panel details.synth-settings summary::-webkit-details-marker{display:none}
.describe-synth-panel details.synth-settings summary:hover{color:var(--ds-text)}
.describe-synth-panel .synth-settings-hint{font:500 10.5px/1 var(--ds-mono);color:var(--ds-cyan)}
.describe-synth-panel .synth-settings-body{display:grid;gap:10px;padding:6px 0 12px;border-top:1px solid var(--ds-line)}
.describe-synth-panel .synth-field-grid{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
.describe-synth-panel .synth-field-grid-3{display:grid;gap:10px;grid-template-columns:repeat(3,minmax(0,1fr))}
.describe-synth-panel .synth-companion-row{display:flex;gap:6px;align-items:stretch}
.describe-synth-panel .synth-companion-row input{flex:1;min-width:0}
.describe-synth-panel .synth-companion-row button{flex:none;font-size:11px;padding:0 11px}

/* Centerpiece OLED Screen */
.describe-synth-panel .synth-oled{
  border:1px solid #283142;border-radius:12px;background:var(--ds-oled);
  box-shadow:inset 0 2px 14px rgba(0,0,0,.7),0 1px 0 rgba(255,255,255,.04);
  overflow:hidden;
}
.describe-synth-panel .synth-empty{
  display:grid;justify-items:center;gap:10px;padding:20px 16px;text-align:center;
}
.describe-synth-panel .synth-empty strong{font-size:14px;font-weight:650;color:var(--ds-text)}
.describe-synth-panel .synth-empty p{font-size:12px;color:var(--ds-muted);max-width:52ch}
.describe-synth-panel .synth-starter-row{display:flex;flex-wrap:wrap;justify-content:center;gap:7px;margin-top:4px}
.describe-synth-panel .synth-starter-btn{
  font-size:11.5px;min-height:32px;padding:5px 12px;border-radius:8px;
  background:rgba(56,232,176,.1);border:1px solid rgba(56,232,176,.35);color:var(--ds-mint);
}
.describe-synth-panel .synth-starter-btn:hover:not(:disabled){background:rgba(56,232,176,.2);border-color:var(--ds-mint)}

.describe-synth-panel .synth-instrument{display:grid;gap:10px}
.describe-synth-panel .synth-oled-hud{
  display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
  padding:8px 12px;border-bottom:1px solid #171d29;background:rgba(16,21,30,.7);
}
.describe-synth-panel .synth-patch-name{font-weight:700;font-size:13.5px;color:var(--ds-text);overflow-wrap:anywhere}
.describe-synth-panel .synth-patch-meta{font:500 10px/1.3 var(--ds-mono);color:var(--ds-muted);margin-top:2px}
.describe-synth-panel .synth-hud-right{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.describe-synth-panel .synth-pitch-pill{
  font:600 10.5px/1 var(--ds-mono);padding:4px 9px;border-radius:5px;
  background:rgba(56,232,176,.1);border:1px solid rgba(56,232,176,.3);color:var(--ds-mint);
}
.describe-synth-panel .synth-trim-pill{font:500 10px/1 var(--ds-mono);color:var(--ds-muted)}
.describe-synth-panel .synth-waveform-box{position:relative}
.describe-synth-panel .synth-waveform{width:100%;height:88px;display:block;touch-action:none}
.describe-synth-panel .synth-waveform-legend{
  display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;
  padding:5px 12px;border-top:1px solid #151b26;font:500 10px/1 var(--ds-mono);color:#6c788e;
}
.describe-synth-panel .synth-waveform-legend strong{color:var(--ds-amber)}
.describe-synth-panel .synth-waveform-legend em{font-style:normal;color:var(--ds-cyan)}

/* Transport & Variation Bar */
.describe-synth-panel .synth-transport{
  display:flex;align-items:center;gap:8px;flex-wrap:wrap;
  padding:8px 10px;border-radius:10px;background:var(--ds-well);border:1px solid var(--ds-line);
}
.describe-synth-panel .synth-var-group{display:flex;align-items:center;gap:6px;flex:1 1 200px;min-width:170px}
.describe-synth-panel .synth-var-group select{flex:1;min-width:0}
.describe-synth-panel .synth-mode-select{flex:0 1 190px;min-width:150px}
.describe-synth-panel .synth-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-left:auto}
.describe-synth-panel .synth-primary{
  background:rgba(56,232,176,.16);color:var(--ds-mint);border-color:rgba(56,232,176,.5);
}
.describe-synth-panel .synth-primary:hover:not(:disabled){background:rgba(56,232,176,.26);border-color:var(--ds-mint)}

/* Hardware Synth Rack + Tabs */
.describe-synth-panel .synth-rack{
  border:1px solid var(--ds-line);border-radius:11px;background:var(--ds-well);overflow:hidden;
}
.describe-synth-panel .synth-tabs{
  display:flex;align-items:center;gap:3px;padding:5px 8px;
  border-bottom:1px solid var(--ds-line);background:#0f131b;overflow-x:auto;
}
.describe-synth-panel .synth-tab{
  font:600 10.5px/1 var(--ds-mono);text-transform:uppercase;letter-spacing:.06em;
  min-height:26px;padding:5px 10px;border:1px solid transparent;border-radius:6px;
  background:transparent;color:var(--ds-muted);white-space:nowrap;
}
.describe-synth-panel .synth-tab:hover:not(:disabled){color:var(--ds-text);background:#181e2a}
.describe-synth-panel .synth-tab[aria-selected=true]{
  color:var(--ds-mint);background:rgba(56,232,176,.1);border-color:rgba(56,232,176,.32);
}
.describe-synth-panel .synth-tab-reset{
  margin-left:auto;font:600 10px/1 var(--ds-mono);text-transform:uppercase;min-height:24px;
  padding:4px 9px;background:transparent;border-color:transparent;color:var(--ds-muted);
}
.describe-synth-panel .synth-tab-reset:hover:not(:disabled){color:var(--ds-amber);border-color:rgba(245,166,35,.35)}

.describe-synth-panel .synth-rack-grid{
  display:grid;gap:1px;background:var(--ds-line);
}
.describe-synth-panel .synth-rack-grid[data-all=true]{
  grid-template-columns:repeat(3,minmax(0,1fr));
}
.describe-synth-panel .synth-tab-panel{
  padding:11px 12px;background:var(--ds-well);display:grid;gap:10px;align-content:start;
}
.describe-synth-panel .synth-mod-head{
  display:flex;align-items:center;justify-content:space-between;gap:8px;
  font:700 10px/1 var(--ds-mono);letter-spacing:.12em;text-transform:uppercase;color:var(--ds-muted);
}
.describe-synth-panel .synth-mod-head i{
  display:inline-block;width:6px;height:6px;border-radius:50%;margin-right:6px;vertical-align:middle;
}
.describe-synth-panel .mod-mint i{background:var(--ds-mint)}
.describe-synth-panel .mod-cyan i{background:var(--ds-cyan)}
.describe-synth-panel .mod-amber i{background:var(--ds-amber)}

/* Rotary Knobs Grid */
.describe-synth-panel .synth-knob-row{
  display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px 4px;justify-items:center;
}
.describe-synth-panel .synth-knob-row-3{
  display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 4px;justify-items:center;
}
.describe-synth-panel .knob-cell{
  display:grid;justify-items:center;gap:3px;width:100%;min-width:0;text-align:center;position:relative;
}
.describe-synth-panel .knob-cell[data-disabled=true]{opacity:.4;pointer-events:none}
.describe-synth-panel .knob-dial{
  width:42px;height:42px;cursor:ns-resize;user-select:none;-webkit-user-select:none;touch-action:none;
  position:relative;border-radius:50%;
}
.describe-synth-panel .knob-dial svg{width:100%;height:100%;display:block;overflow:visible}
.describe-synth-panel .knob-track{fill:none;stroke:#232a38;stroke-width:3.2;stroke-linecap:round}
.describe-synth-panel .knob-arc{fill:none;stroke:var(--ds-mint);stroke-width:3.4;stroke-linecap:round;transition:stroke .12s}
.describe-synth-panel .knob-cyan .knob-arc{stroke:var(--ds-cyan)}
.describe-synth-panel .knob-amber .knob-arc{stroke:var(--ds-amber)}
.describe-synth-panel .knob-cap{
  fill:url(#ds-knob-grad);fill:#1c222e;stroke:#313a4d;stroke-width:1.4;
  filter:drop-shadow(0 2px 3px rgba(0,0,0,.55));
}
.describe-synth-panel .knob-dial:hover .knob-cap,.describe-synth-panel .knob-dragging .knob-cap{stroke:#566582;fill:#232a38}
.describe-synth-panel .knob-needle{stroke:var(--ds-text);stroke-width:2.2;stroke-linecap:round}
.describe-synth-panel .knob-cell input[type=range]{
  position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;
}
.describe-synth-panel .knob-cell:focus-within .knob-dial{outline:2px solid var(--ds-mint);outline-offset:2px}
.describe-synth-panel .knob-name{font:600 9.5px/1.1 var(--ds-mono);text-transform:uppercase;letter-spacing:.04em;color:var(--ds-muted)}
.describe-synth-panel .knob-cell output{font:600 10px/1.1 var(--ds-mono);color:var(--ds-text)}
.describe-synth-panel .synth-inline-selects{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.describe-synth-panel .synth-inline-selects select{min-height:28px;padding:3px 7px;font-size:11px;background:var(--ds-surface)}
.describe-synth-panel .synth-adsr-preview{
  width:100%;height:34px;border-radius:6px;background:var(--ds-oled);border:1px solid #1d2432;display:block;
}

/* Bank List */
.describe-synth-panel .synth-bank-list{display:grid;gap:6px;max-height:175px;overflow-y:auto}
.describe-synth-panel .synth-bank-item{
  display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;
  border-radius:8px;background:var(--ds-surface);border:1px solid var(--ds-line);
}
.describe-synth-panel .synth-bank-item strong{display:block;font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:280px}
.describe-synth-panel .synth-bank-item small{font:500 10px/1 var(--ds-mono);color:var(--ds-muted)}
.describe-synth-panel .synth-bank-btns{display:flex;gap:5px;flex:none}
.describe-synth-panel .synth-bank-btns button{min-height:26px;padding:3px 9px;font-size:11px}

/* Bottom utility & export strip */
.describe-synth-panel .synth-library{
  display:flex;align-items:center;gap:7px;flex-wrap:wrap;
  padding-top:10px;border-top:1px solid var(--ds-line);
}
.describe-synth-panel .synth-library button,.describe-synth-panel .synth-import{
  font-size:11px;min-height:30px;background:var(--ds-well);padding:4px 10px;border-radius:7px;
}
.describe-synth-panel .synth-import{
  position:relative;display:inline-flex;align-items:center;border:1px solid var(--ds-line);cursor:pointer;font-weight:600;color:var(--ds-text);
}
.describe-synth-panel .synth-import:hover{background:#1e2431;border-color:var(--ds-line-hi)}
.describe-synth-panel .synth-import:focus-within{outline:2px solid var(--ds-mint);outline-offset:2px}
.describe-synth-panel .synth-import:has(input:disabled){opacity:.4;cursor:not-allowed}
.describe-synth-panel .synth-file{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
.describe-synth-panel .synth-details-disclosure{flex-basis:100%}
.describe-synth-panel .synth-details-disclosure summary{cursor:pointer;font:600 10.5px/1 var(--ds-mono);color:var(--ds-muted);padding:4px 0}
.describe-synth-panel .synth-details-body{
  display:grid;gap:8px;margin-top:6px;padding:10px;border-radius:8px;background:var(--ds-oled);border:1px solid var(--ds-line);
}
.describe-synth-panel [data-details]{white-space:pre-wrap;overflow-wrap:anywhere;font:500 10.5px/1.6 var(--ds-mono);color:var(--ds-muted)}
.describe-synth-panel .synth-preview-note{grid-template-columns:1fr 84px;align-items:center}
.describe-synth-panel .synth-privacy{margin-left:auto;font:500 10px/1 var(--ds-mono);color:#68748a}

@container(max-width:860px){
  .describe-synth-panel .synth-rack-grid[data-all=true]{grid-template-columns:1fr}
}
@container(max-width:640px){
  .describe-synth-panel .synth-top-deck,.describe-synth-panel .synth-meta-strip{grid-template-columns:1fr}
  .describe-synth-panel .synth-form{grid-template-columns:1fr}
  .describe-synth-panel .synth-form-btns{grid-template-columns:1fr 1fr}
  .describe-synth-panel .synth-field-grid,.describe-synth-panel .synth-field-grid-3{grid-template-columns:1fr}
}
@container(max-width:400px){
  .describe-synth-panel .synth-knob-row{grid-template-columns:repeat(2,minmax(0,1fr))}
  .describe-synth-panel .synth-privacy{margin-left:0;flex-basis:100%}
}
@media(prefers-reduced-motion:reduce){.describe-synth-panel *{animation:none!important;transition:none!important}}
@keyframes synth-listening{to{transform:scaleY(.4)}}
`;
