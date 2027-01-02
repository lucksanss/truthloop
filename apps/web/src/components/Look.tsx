import { useState } from 'react';
import { CLAUDE_PROMPT, currentCss, currentTheme, MAX_CSS, setCustomCss, setTheme, THEMES } from '../lib/theme';

/** Theme picker plus a box for custom CSS. Everything stays on this device. */
export default function Look() {
  const [theme, pick] = useState(currentTheme());
  const [css, setCss] = useState(currentCss());
  const [note, setNote] = useState('');
  const say = (t: string) => { setNote(t); window.setTimeout(() => setNote(''), 2500); };
  async function copyPrompt() {
    try { await navigator.clipboard.writeText(CLAUDE_PROMPT); say('Prompt copy aachu. Claude-la paste pannunga.'); }
    catch { say('Copy aagala. Prompt-a select panni copy pannunga.'); }
  }
  return (
    <section className="card flex flex-col gap-4" aria-labelledby="look-h">
      <h2 id="look-h" className="text-xl">Look</h2>
      <div role="group" aria-label="Theme" className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
        {THEMES.map((t) => (
          <button key={t.id} type="button" aria-pressed={theme === t.id} onClick={() => { setTheme(t.id); pick(t.id); setCss(''); say('Theme changed. Custom CSS reset.'); }}
            className={`flex min-w-0 flex-col gap-2 rounded-2xl border p-3 text-left transition ${theme === t.id ? 'border-accent bg-accent-soft' : 'border-line bg-s1 hover:border-line2'}`}>
            <span aria-hidden className="flex h-10 overflow-hidden rounded-xl border border-white/10">
              {t.swatch.map((c) => <span key={c} className="flex-1" style={{ background: c }} />)}
            </span>
            <span className="font-semibold">{t.name}{theme === t.id ? ' ✓' : ''}</span>
            <span className="text-[13px] text-txt3">{t.note}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="font-semibold">Custom CSS</h3>
        <p className="text-[14px] text-txt2">Copy the prompt, tell Claude the look you want, paste the CSS it gives here and tap Apply. It changes the site only on your device.</p>
        <button type="button" className="btn-secondary self-start" onClick={() => void copyPrompt()}>Copy Claude prompt</button>
        <label className="sr-only" htmlFor="custom-css">Custom CSS</label>
        <textarea id="custom-css" className="field h-40 max-w-full resize-y p-3 font-mono text-[13px]" spellCheck={false} maxLength={MAX_CSS} value={css} onChange={(e) => setCss(e.target.value)}
          placeholder={':root {\n  --color-bg: #10081a;\n  --color-accent: #ff8ad8;\n}'} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" onClick={() => { const c = setCustomCss(css); setCss(c); say(c ? 'Apply aachu' : 'Custom CSS clear aachu'); }}>Apply</button>
          <button type="button" className="btn-ghost" onClick={() => { setCss(''); setCustomCss(''); say('Reset aachu'); }}>Reset</button>
          <span role="status" className="text-[14px] text-accent-text">{note}</span>
        </div>
        <p className="text-[13px] text-txt3">Links, images and fonts from the internet are blocked for safety. If a look goes wrong, tap Reset.</p>
      </div>
    </section>
  );
}
