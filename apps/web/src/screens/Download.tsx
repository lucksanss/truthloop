import { Download as DownloadIcon } from 'lucide-react';
import { Back } from '../components/ui';

const BASE = 'https://github.com/lucksanss/truthloop/releases/download/apps-latest';
const APPS = [
  { id: 'windows', name: 'Windows', file: 'TRUTHLOOP-windows.exe', note: 'PC and laptop (Windows 10 or 11)',
    steps: ['Download and open the file.', 'If Windows says it protected your PC, tap More info, then Run anyway. The app is not signed yet.', 'Open TRUTHLOOP from the Start menu and log in.'] },
  { id: 'android', name: 'Android', file: 'TRUTHLOOP-android.apk', note: 'Phones and tablets (64-bit)',
    steps: ['Download the file. Your phone may ask to allow installs from your browser: allow it.', 'Open the file and tap Install. If an older TRUTHLOOP app is there, remove it first.', 'Open TRUTHLOOP, log in, and allow the microphone for voice chat.'] },
];

/** Public page: no login needed, so friends can install before they have an account. */
export default function Download() {
  return (
    <main className="page lg:max-w-4xl">
      <div className="flex flex-col gap-2"><Back /><h1 className="text-3xl lg:text-4xl">Get TRUTHLOOP</h1>
        <p className="text-txt2">Phone, PC, laptop or iPhone: all of them play in the same rooms.</p></div>
      <div className="grid gap-4 lg:grid-cols-2">
        {APPS.map((a) => (
          <section key={a.id} className="card flex flex-col gap-3" aria-labelledby={`${a.id}-h`}>
            <div><h2 id={`${a.id}-h`} className="text-xl">{a.name}</h2><p className="text-[14px] text-txt3">{a.note}</p></div>
            <a className="btn-primary" href={`${BASE}/${a.file}`} rel="noopener"><DownloadIcon size={20} aria-hidden />Download for {a.name}</a>
            <ol className="ml-5 list-decimal space-y-1 text-[15px] text-txt2">{a.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          </section>
        ))}
        <section className="card flex flex-col gap-3 lg:col-span-2" aria-labelledby="ios-h">
          <div><h2 id="ios-h" className="text-xl">iPhone and iPad</h2><p className="text-[14px] text-txt3">No download needed. Works as an app from Safari.</p></div>
          <ol className="ml-5 list-decimal space-y-1 text-[15px] text-txt2">
            <li>Open this website in Safari.</li>
            <li>Tap the Share button, then Add to Home Screen.</li>
            <li>Open TRUTHLOOP from your home screen. Any other phone or PC browser can do the same from its menu (Install app).</li>
          </ol>
        </section>
      </div>
      <p className="text-[13px] text-txt3">If a download says not found, the apps are still being prepared. Try again in a few minutes.</p>
    </main>
  );
}
