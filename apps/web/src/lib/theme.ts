export interface ThemeInfo { id: string; name: string; note: string; swatch: [string, string, string] }
export const THEMES: ThemeInfo[] = [
  { id: 'noir', name: 'Emerald Noir', note: 'Soft green and sand', swatch: ['#0c100f', '#5fbf98', '#c9b383'] },
  { id: 'graphite', name: 'Graphite', note: 'Plain grey and white', swatch: ['#0f1012', '#2a2d32', '#d9dce2'] },
  { id: 'midnight', name: 'Midnight', note: 'Navy and soft blue', swatch: ['#0b1018', '#222e44', '#7ea6d9'] },
  { id: 'mocha', name: 'Mocha', note: 'Warm brown and clay', swatch: ['#14100e', '#332823', '#d49a7a'] },
  { id: 'paper', name: 'Paper', note: 'Light and simple', swatch: ['#f4f4f1', '#ffffff', '#1f6f54'] },
];
/** Extra choices on top of a theme. The first option in each list is the default. */
export const OPTIONS = {
  corners: { label: 'Corners', choices: [['soft', 'Soft'], ['sharp', 'Sharp'], ['round', 'Round']] },
  surface: { label: 'Panels', choices: [['solid', 'Solid'], ['glass', 'Glass']] },
  font: { label: 'Headings', choices: [['serif', 'Serif'], ['sans', 'Clean']] },
  motion: { label: 'Motion', choices: [['full', '3D'], ['calm', 'Calm']] },
} as const;
export type Option = keyof typeof OPTIONS;
export const ACCENTS = ['#5fbf98', '#7ea6d9', '#a99bd6', '#d49a7a', '#d58ca0', '#c9b383'];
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
export function setTheme(id: string) { document.documentElement.dataset.theme = id; write(THEME_KEY, id); }
export function setCustomCss(css: string) {
  const clean = cleanCss(css).trim();
  let el = document.getElementById('tl-custom');
  if (!clean) { el?.remove(); write(CSS_KEY, null); return ''; }
  if (!el) { el = document.createElement('style'); el.id = 'tl-custom'; document.head.appendChild(el); }
  el.textContent = clean; write(CSS_KEY, clean); return clean;
}
export const currentOption = (o: Option): string => { const v = read(`tl-${o}`); return OPTIONS[o].choices.some(([id]) => id === v) ? v! : OPTIONS[o].choices[0][0]; };
export function setOption(o: Option, v: string) { document.documentElement.dataset[o] = v; write(`tl-${o}`, v); }

export const currentAccent = () => { const a = read('tl-accent'); return a && /^#[0-9a-f]{6}$/i.test(a) ? a : ''; };
/** Dark text on light accents, white text on dark ones, whichever contrasts more. */
export function inkFor(hex: string) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#0b0d0c' : '#ffffff';
}
/** One colour drives buttons and highlights. It sits before the custom CSS, so custom CSS still wins. */
export function setAccent(hex: string) {
  let el = document.getElementById('tl-accent');
  if (!/^#[0-9a-f]{6}$/i.test(hex)) { el?.remove(); write('tl-accent', null); return; }
  if (!el) { el = document.createElement('style'); el.id = 'tl-accent'; document.head.insertBefore(el, document.getElementById('tl-custom')); }
  const ink = inkFor(hex);
  el.textContent = `:root:root { --color-accent: ${hex}; --btn-a: ${hex}; --btn-b: ${hex}; --btn-c: ${hex}; --truth-a: ${hex}; --truth-b: ${hex};
    --color-accent-text: color-mix(in srgb, ${hex} 70%, var(--color-txt)); --color-accent-hover: ${hex}; --color-accent-soft: color-mix(in srgb, ${hex} 20%, var(--color-bg));
    --color-on-accent: ${ink}; --btn-ink: ${ink}; --slab-ink: ${ink}; --color-ink: ${ink}; }`;
  write('tl-accent', hex);
}
/** Called once before the first render. */
export function applyStoredLook() {
  document.documentElement.dataset.theme = currentTheme();
  (Object.keys(OPTIONS) as Option[]).forEach((o) => { document.documentElement.dataset[o] = currentOption(o); });
  setAccent(currentAccent());
  const c = currentCss(); if (c) setCustomCss(c);
}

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
