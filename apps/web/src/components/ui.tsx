import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Link } from 'react-router-dom';

const LOOP = 'M12 12c-2-2.5-3-4-5-4a4 4 0 0 0 0 8c2 0 3-1.5 5-4s3-4 5-4a4 4 0 0 1 0 8c-2 0-3-1.5-5-4';
export function Logo({ className = 'h-8 w-12' }: { className?: string }) {
  return (
    <svg viewBox="0 4 24 16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden className={`logo3d overflow-visible text-accent ${className}`}>
      <path className="loop-track" d={LOOP} />
      <path className="loop-comet" d={LOOP} pathLength={100} />
      <path className="loop-comet second" d={LOOP} pathLength={100} />
    </svg>
  );
}
/** Pictures that failed to load (people without one), so we do not ask again. `bust` changes when someone uploads. */
const noPhoto = new Set<string>();
let bust = 0;
export const photoChanged = (id: string) => { noPhoto.delete(id); bust += 1; };

export function Avatar({ name, color, size = 40, square = false, className = '', id }: { name: string; color: string; size?: number; square?: boolean; className?: string; id?: string }) {
  const [failed, setFailed] = useState(id ? noPhoto.has(id) : true);
  const show = id && !failed;
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center overflow-hidden border-[3px] border-ink font-bold text-ink ${className}`}
      style={{ width: size, height: size, background: color, borderRadius: square ? '30%' : '50%', fontSize: size * 0.4 }}>
      {show ? <img src={`/api/avatar/${id}?b=${bust}`} alt="" className="size-full object-cover" draggable={false} onError={() => { noPhoto.add(id); setFailed(true); }} /> : name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
export const Back = () => <Link to="/game" className="inline-flex min-h-11 items-center gap-1 self-start text-txt2"><ChevronLeft size={18} />Back</Link>;
export const Alert = ({ children, tone = 'danger' }: { children: ReactNode; tone?: 'danger' | 'warn' | 'info' | 'ok' }) => (
  <div role={tone === 'danger' ? 'alert' : 'status'} className={`rounded-xl border bg-s1 px-3.5 py-3 ${{ danger: 'border-danger text-danger', warn: 'border-warn text-warn', info: 'border-info text-info', ok: 'border-accent text-accent-text' }[tone]}`}>{children}</div>
);

/** Native <dialog>: focus is trapped, Esc closes and focus returns to the opener. */
export function Dialog({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="m-auto max-h-[90dvh] w-[calc(100%-24px)] max-w-md rounded-[28px] border-[3px] border-ink bg-s2 p-6 text-txt shadow-[0_8px_0_var(--color-ink)] backdrop:bg-ink/85">
      <div className="flex flex-col gap-3"><h2 className="text-xl">{title}</h2>{children}</div>
    </dialog>
  );
}
