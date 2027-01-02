export interface ThemeInfo { id: string; name: string; note: string; swatch: [string, string, string] }
export const THEMES: ThemeInfo[] = [
  { id: 'noir', name: 'Emerald Noir', note: 'Forest green · champagne', swatch: ['#080e0b', '#2fd08f', '#e6c779'] },
  { id: 'aurora', name: 'Aurora Night', note: 'Deep teal · warm amber', swatch: ['#09111a', '#65c9ad', '#d9c18c'] },
  { id: 'nebula', name: 'Soft Nebula', note: 'Smoky violet · muted rose', swatch: ['#11101a', '#aa9acb', '#d7a6b8'] },
  { id: 'velvet', name: 'Crimson Velvet', note: 'Warm charcoal · rosewood', swatch: ['#171112', '#d88a82', '#d8b58c'] },
  { id: 'ice', name: 'Midnight Ice', note: 'Slate blue · silver', swatch: ['#0c141c', '#83b9ce', '#c9c4b5'] },
  { id: 'paper', name: 'Paper', note: 'Warm white · forest green', swatch: ['#f1f0eb', '#24765b', '#987b4d'] },
];
const THEME_KEY = 'tl-theme', CSS_KEY = 'tl-css';
export const MAX_CSS = 6000;

/** Custom CSS only ever restyles the page for the person who typed it. Anything that could load or send data is removed. */
export function cleanCss(css: string): string {
  return css.slice(0, MAX_CSS)
    .replace(/@import[^;]*;?/gi, '').replace(/@font-face\s*\{[^}]*\}/gi, '').replace(/url\s*\([^)]*\)/gi, '')
    .replace(/expression\s*\(/gi, '(').replace(/javascript:/gi, '').replace(/behavior\s*:/gi, '').replace(/-moz-binding\s*:/gi, '').replace(/<\/?style[^>]*>/gi, '').replace(/</g, '');
}
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode: the look just won't persist */ } };

export const currentTheme = () => { const t = read(THEME_KEY); return THEMES.some((x) => x.id === t) ? t! : 'noir'; };
export const currentCss = () => read(CSS_KEY) ?? '';
export function setTheme(id: string) {\n  document.documentElement.dataset.theme = id;\n  // A preset must not be visually overridden by an old custom stylesheet.\n  document.getElementById('tl-custom')?.remove();\n  write(CSS_KEY, null);\n  write(THEME_KEY, id);\n}
export function setCustomCss(css: string) {
  const clean = cleanCss(css).trim();
  let el = document.getElementById('tl-custom');
  if (!clean) { el?.remove(); write(CSS_KEY, null); return ''; }
  if (!el) { el = document.createElement('style'); el.id = 'tl-custom'; document.head.appendChild(el); }
  el.textContent = clean; write(CSS_KEY, clean); return clean;
}
/** Called once before the first render. */
export function applyStoredLook() { document.documentElement.dataset.theme = currentTheme(); const c = currentCss(); if (c) setCustomCss(c); }

/** A prompt people can paste into Claude to get CSS for the look they describe. */
export const CLAUDE_PROMPT = `I use a game website called TRUTHLOOP. It lets me add my own CSS. Write CSS for this look: [describe it here, for example "pastel pink and cream, soft and cute"].

Rules:
- Reply with CSS only, in one code block. No explanation.
- Change the look by setting these variables on :root (use hex colours). Keep text readable against the background.
  --color-bg (page background), --color-s1, --color-s2, --color-s3 (panel shades, dark to lighter), --color-line (borders), --color-txt, --color-txt2, --color-txt3 (text, strong to soft),
  --color-accent (main highlight), --color-accent-text, --color-on-accent (text on the accent colour),
  --gold, --gold2, --gold3 (secondary highlight), --hair (thin outlines),
  --btn-a, --btn-b, --btn-c (main button gradient), --btn-ink (button text),
  --truth-a, --truth-b (Truth card gradient), --slab-ink (text on Truth and Dare cards), --deep-a, --deep-b (dark panel gradient).
- You may add a few normal rules such as border-radius or font-family for .card, .btn and body.
- Do not use url(), @import, images or fonts from the internet. They are blocked.`;
