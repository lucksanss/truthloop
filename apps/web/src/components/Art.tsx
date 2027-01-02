/** Decorations for the built-in themes. Which ones show is decided in themes.css. */
export const Backdrop = () => <div className="backdrop" aria-hidden><i /><i /><i /><i /><i /></div>;

export function CardArt() {
  return (
    <>
      <svg aria-hidden className="deco deco-ring" viewBox="0 0 190 90" fill="none">
        <ellipse cx="95" cy="50" rx="92" ry="22" stroke="var(--color-accent)" strokeWidth="2" opacity="0.8" />
        <path d="M95 40c-9-11-14-17-24-17a17 17 0 0 0 0 34c10 0 15-6 24-17s14-17 24-17a17 17 0 0 1 0 34c-10 0-15-6-24-17" stroke="#dff7ff" strokeWidth="9" strokeLinecap="round" />
      </svg>
      <svg aria-hidden className="deco deco-cube" viewBox="0 0 100 110" stroke="#9fb4ff" strokeWidth="1.5" strokeLinejoin="round">
        <path d="M50 4 94 30 50 56 6 30Z" fill="#6d5cff55" /><path d="M6 30 50 56v50L6 80Z" fill="#2563eb55" /><path d="M94 30 50 56v50l44-26Z" fill="#a855f755" />
        <circle cx="50" cy="56" r="7" fill="#e0f2ff" stroke="none" />
      </svg>
      <svg aria-hidden className="deco deco-pad" viewBox="0 0 120 84">
        <path d="M34 8h52c20 0 32 24 32 52 0 26-22 28-34 6H36C24 88 2 86 2 60 2 32 14 8 34 8Z" fill="#ffb7c6" stroke="#fff" strokeWidth="3" />
        <path d="M30 26h10v10h10v10H40v10H30V46H20V36h10Z" fill="#fff" />
        <circle cx="84" cy="30" r="6" fill="#ff7d98" /><circle cx="98" cy="42" r="6" fill="#8fd3c8" /><circle cx="72" cy="42" r="6" fill="#b9a2f0" /><circle cx="86" cy="54" r="6" fill="#ffd27d" />
      </svg>
    </>
  );
}
