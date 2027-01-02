export interface ThemeInfo { id: string; name: string; note: string; swatch: [string, string, string] }
export const THEMES: ThemeInfo[] = [
  { id: 'violet', name: 'Violet Liquid', note: 'Dark glass and bubbles', swatch: ['#0b0b20', '#9b6ef3', '#2c4a8c'] },
  { id: 'sky', name: 'Sky', note: 'Light and blue', swatch: ['#e8effd', '#1877f2', '#0ea5e9'] },
  { id: 'aurora', name: 'Aurora', note: 'Northern lights', swatch: ['#06202e', '#72e9c4', '#7dc4ff'] },
  { id: 'mono', name: 'Mono', note: 'White and black', swatch: ['#ededee', '#ffffff', '#17171a'] },
  { id: 'neon', name: 'Neon Cube', note: 'Electric navy', swatch: ['#070a24', '#8b46f0', '#0d8bd9'] },
  { id: 'blossom', name: 'Blossom', note: 'Soft pink', swatch: ['#fdeee9', '#ff9db2', '#ffc58a'] },
];
/** Extra choices on top of a theme. The first option in each list is the default. */
export const OPTIONS = {
  corners: { label: 'Corners', choices: [['soft', 'Soft'], ['sharp', 'Sharp'], ['round', 'Round']] },
  surface: { label: 'Panels', choices: [['glass', 'Glass'], ['solid', 'Solid']] },
  font: { label: 'Headings', choices: [['sans', 'Clean'], ['serif', 'Serif']] },
  motion: { label: 'Motion', choices: [['full', '3D'], ['calm', 'Calm']] },
} as const;
export type Option = keyof typeof OPTIONS;
export const ACCENTS = ['#8b7cf6', '#1877f2', '#72e9c4', '#f29a6b', '#ff9db2', '#e0b858'];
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

export const currentTheme = () => { const t = read(THEME_KEY); return THEMES.some((x) => x.id === t) ? t! : 'violet'; };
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
  el.textContent = `:root { --color-accent: ${hex}; --head: ${hex}; --color-sun: ${hex}; --color-focus: ${hex}; --btn-a: ${hex}; --btn-b: ${hex}; --btn-c: ${hex}; --truth-a: ${hex}; --truth-b: ${hex};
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
export const CLAUDE_PROMPT = `I use a Truth or Dare website called TRUTHLOOP, mostly on a phone. It lets me paste my own CSS. Write CSS for this look: [describe it here, for example "sunset orange glass, warm and soft"].

Reply with CSS only, in one code block, under 5000 characters. No explanation.

The design: a full-screen page with decorative shapes behind it, frosted glass cards with rounded corners, pill-shaped gradient buttons, a large two-colour headline, and a dark "spotlight" stage where a torch beam spins and picks a player.

1. Set ALL of these on :root (hex colours, 8-digit hex where you need see-through).
Page and text: --color-bg, --color-s1, --color-s2, --color-s3 (panels, page-side to lighter), --color-line, --color-line2 (borders), --color-txt, --color-txt2, --color-txt3 (strong to soft)
Highlight: --color-accent, --color-accent-text (accent used as text on the page), --color-accent-soft (selected background), --color-on-accent (text on the accent), --color-focus
Buttons: --btn-a, --btn-b, --btn-c (left to right gradient), --btn-ink (button text)
Glass cards: --glass (see-through card fill), --edge (see-through card border)
Headline's coloured word: --head and --color-sun
Background shapes: --art1, --art2
Truth and Dare blocks: --truth-a (Truth fill), --gold (Dare fill and second colour), --color-pink, --color-amber (same as --gold), --slab-ink and --color-ink (text on those fills)
Spotlight stage: --deep-a, --deep-b (keep both DARK even in a light look), --torch (beam centre, a very light colour)
Shape: --radius (cards, e.g. 24px), --btn-radius (buttons, e.g. 999px)

2. If the look is light, also set color-scheme: light; and --ivory to a dark text colour, and add: .scatter-name { color: #ffffff; }
If it is dark, set color-scheme: dark; and --ivory to a light text colour.

3. Optional extra rules, only on these classes: .card (panels), .btn-primary (main button), .btn-secondary, .code-pill (the "Enter code" bar), .icon-round (card icons), .hl (coloured word in the headline), .wordmark, .field (inputs), .bar (top bar), .scatter (spotlight stage), .backdrop (background shapes; use display: none to remove them).

Rules:
- Text must be easy to read on every background, including button text and Truth and Dare text.
- Do not use url(), @import, web fonts or images. They are blocked.
- Do not change sizes, positions or display of anything except hiding .backdrop.`;
