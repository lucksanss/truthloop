import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

interface Player { name: string; context: BrowserContext; page: Page; password: string }
const password = (n: string) => `${n}-password-12345`;

async function signIn(page: Page, username: string, pass: string) {
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(pass);
  await page.getByRole('button', { name: 'Login' }).click();
}
async function setPassword(page: Page, current: string, next: string) {
  await page.getByLabel('Temporary password', { exact: true }).fill(current);
  await page.getByLabel('New password', { exact: true }).fill(next);
  await page.getByRole('button', { name: 'Save password' }).click();
}

async function noOverflow(page: Page, label: string) {
  for (const width of [320, 390, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: width < 768 ? 740 : 900 });
    // Nothing may stick out sideways, except inside the deliberately scrolling player strip.
    const offenders = await page.evaluate(() => [...document.querySelectorAll('body *')]
      .filter((el) => !el.closest('.overflow-x-auto, .sr-only, .backdrop, dialog:not([open])'))
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1); })
      .slice(0, 3).map((el) => el.outerHTML.slice(0, 120)));
    expect(offenders, `${label} at ${width}px`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} scrolls at ${width}px`).toBe(true);
    await page.screenshot({ path: `test-results/screens/${label}-${width}.png` });
  }
  await page.setViewportSize({ width: 390, height: 800 });
}

const game = (p: Player) => p.page.getByTestId('game');
const names = async (p: Player) => [await p.page.getByTestId('questioner').innerText(), await p.page.getByTestId('answerer').innerText()];

/** Plays one turn through the real buttons and checks that every screen agrees. */
async function playTurn(players: Player[], round: number, pick: 'Truth' | 'Dare') {
  for (const p of players) await expect(game(p)).toHaveAttribute('data-phase', 'CHOOSING', { timeout: 15_000 });
  const [q, a] = await names(players[0]!);
  expect(q).not.toBe(a);
  for (const p of players) await expect.poll(() => names(p)).toEqual([q, a]);
  const asker = players.find((p) => p.name === q)!, answerer = players.find((p) => p.name === a)!;
  for (const p of players) await expect(p.page.getByRole('button', { name: 'Dare' })).toHaveCount(p === answerer ? 1 : 0);
  let choice = pick;
  if (await answerer.page.getByRole('button', { name: 'Truth' }).isDisabled()) choice = 'Dare';
  await answerer.page.getByRole('button', { name: choice }).click();
  await asker.page.getByRole('button', { name: 'I have asked it' }).click();
  await answerer.page.getByRole('button', { name: 'Done' }).click();
  await asker.page.getByRole('button', { name: 'Confirm complete' }).click();
  for (const p of players) await expect(game(p)).toHaveAttribute('data-round', String(round));
  return { asker: asker.name, answerer: answerer.name, choice };
}

async function newPlayer(browser: Browser, name: string, temp: string): Promise<Player> {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  await page.goto('/login');
  await signIn(page, name.toLowerCase(), temp);
  await setPassword(page, temp, password(name));
  await expect(page.getByRole('heading', { name: /Game-ku ready/ })).toBeVisible();
  return { name, context, page, password: password(name) };
}

test('host creates accounts, three players share a game, reconnect and chat', async ({ browser }) => {
  // Administrator
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await admin.goto('/admin');
  await expect(admin).toHaveURL(/\/login/);
  await noOverflow(admin, 'login');
  await admin.goto('/download');
  await expect(admin.getByRole('link', { name: 'Download for Windows' })).toHaveAttribute('href', /TRUTHLOOP-windows\.exe$/);
  await expect(admin.getByRole('link', { name: 'Download for Android' })).toHaveAttribute('href', /TRUTHLOOP-android\.apk$/);
  await noOverflow(admin, 'download');
  await admin.goto('/admin');
  await signIn(admin, 'host', 'wrong-password-000');
  await expect(admin.getByRole('alert')).toContainText('Check your username');
  await signIn(admin, 'host', 'e2e-temporary-password');
  await setPassword(admin, 'e2e-temporary-password', password('Host'));
  await admin.setViewportSize({ width: 1280, height: 900 });
  await expect(admin.getByRole('heading', { name: 'Accounts' })).toBeVisible();
  const temps: Record<string, string> = {};
  for (const name of ['Ann', 'Bob', 'Cat']) {
    await admin.getByRole('button', { name: '+ Create user' }).click();
    await admin.getByLabel('Display name').fill(name);
    await admin.getByRole('dialog').getByLabel('Username').fill(name.toLowerCase());
    await admin.getByRole('button', { name: 'Create account' }).click();
    temps[name] = await admin.getByTestId('temp-password').innerText();
    await admin.getByRole('button', { name: 'Done' }).click();
  }
  await noOverflow(admin, 'admin');

  const ann = await newPlayer(browser, 'Ann', temps.Ann!), bob = await newPlayer(browser, 'Bob', temps.Bob!), cat = await newPlayer(browser, 'Cat', temps.Cat!);
  const players = [ann, bob, cat];
  await ann.page.goto('/admin');
  await expect(ann.page.getByText('That page is for admins.')).toBeVisible();
  await noOverflow(ann.page, 'home');

  // Create and join
  await ann.page.getByRole('link', { name: 'Create Room' }).click();
  await noOverflow(ann.page, 'create');
  await ann.page.getByRole('button', { name: 'Create Room' }).click();
  const code = await ann.page.getByTestId('code').innerText();
  expect(code).toMatch(/^[A-Z2-9]{6}$/);
  await bob.page.getByRole('link', { name: 'Enter code' }).click();
  await bob.page.getByLabel('Room code').fill(code);
  await bob.page.getByRole('button', { name: 'Join Room' }).click();
  await cat.page.goto(`/join/${code}`);
  await cat.page.getByRole('button', { name: 'Join Room' }).click();
  for (const p of players) await expect(p.page.getByRole('list', { name: 'Players' }).getByRole('button')).toHaveCount(3);

  // Voice needs an explicit tap and failing to connect does not break the game.
  await ann.page.getByRole('button', { name: 'Join Voice' }).click();
  await expect(ann.page.getByText('Voice couldn’t connect')).toBeVisible({ timeout: 30_000 });

  // Chat
  await ann.page.getByRole('button', { name: /^Chat/ }).click();
  await ann.page.getByLabel('Message', { exact: true }).fill('hello <img src=x onerror=alert(1)>');
  await ann.page.getByRole('button', { name: 'Send message' }).click();
  await bob.page.getByRole('button', { name: /^Chat, 1 unread/ }).click();
  await expect(bob.page.getByRole('log')).toContainText('hello <img src=x onerror=alert(1)>');
  await noOverflow(bob.page, 'chat');
  for (const p of [ann, bob]) await p.page.getByRole('button', { name: 'Close chat' }).click();

  await noOverflow(cat.page, 'lobby');
  for (const p of players) await p.page.getByRole('button', { name: 'I’m ready' }).click();
  await ann.page.getByRole('button', { name: 'Start Game' }).click();

  // Spotlight and five synchronized rounds, with a disconnect in the middle.
  await expect(game(bob)).toHaveAttribute('data-phase', /SELECT/);
  await expect(game(cat)).toHaveAttribute('data-phase', 'CHOOSING', { timeout: 15_000 });
  await noOverflow(cat.page, 'choosing');
  for (let round = 1; round <= 5; round++) {
    if (round === 3) {
      for (const p of players) await expect(game(p)).toHaveAttribute('data-phase', 'CHOOSING', { timeout: 15_000 });
      const room = cat.page.url();
      await cat.page.close();
      await expect(ann.page.getByRole('button', { name: 'Cat, Reconnect aagudhu...' })).toBeVisible();
      cat.page = await cat.context.newPage();
      await cat.page.goto(room);
      await expect(ann.page.getByRole('button', { name: 'Cat, Reconnect aagudhu...' })).toHaveCount(0);
    }
    await playTurn(players, round, 'Dare');
  }

  // Server pause and resume
  await expect(game(ann)).toHaveAttribute('data-phase', 'CHOOSING', { timeout: 15_000 });
  await ann.page.getByRole('button', { name: 'Pause' }).click();
  for (const p of players) await expect(game(p)).toHaveAttribute('data-phase', 'PAUSED');
  await noOverflow(bob.page, 'paused');
  await ann.page.getByRole('button', { name: 'Resume' }).click();
  await expect(game(bob)).toHaveAttribute('data-phase', 'CHOOSING');

  // Duplicate tab takes control.
  const second = await bob.context.newPage();
  await second.goto(bob.page.url());
  await expect(bob.page.getByRole('heading', { name: 'Open somewhere else' })).toBeVisible();

  // Disabling an account signs the player out immediately.
  await admin.reload();
  await admin.getByRole('button', { name: 'disable cat' }).filter({ visible: true }).click();
  await admin.getByRole('button', { name: 'Disable account' }).click();
  await expect(cat.page.getByRole('alert').or(cat.page.getByRole('status')).filter({ hasText: 'disabled' })).toBeVisible();
  for (const c of [adminContext, ann.context, bob.context, cat.context]) await c.close();
});

test('direct messages show unread, typing and seen', async ({ browser }) => {
  const players: Player[] = [];
  for (const name of ['Ann', 'Bob']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
    const page = await context.newPage();
    await page.goto('/login');
    await signIn(page, name.toLowerCase(), password(name));
    await expect(page.getByRole('heading', { name: /Game-ku ready/ })).toBeVisible();
    players.push({ name, context, page, password: password(name) });
  }
  const [ann, bob] = players as [Player, Player];
  await ann.page.getByRole('link', { name: /^Open/ }).click();
  await ann.page.getByRole('button', { name: 'New message' }).first().click();
  await ann.page.getByRole('button', { name: 'Bob', exact: true }).click();
  await ann.page.getByLabel('Message', { exact: true }).fill('vanakkam <i>bob</i>');
  await ann.page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(ann.page.getByRole('log')).toContainText('vanakkam <i>bob</i>');
  await noOverflow(ann.page, 'messages thread');

  await bob.page.getByRole('link', { name: /^Open/ }).click();
  const row = bob.page.getByRole('link', { name: /Ann/ }).filter({ hasText: 'vanakkam' });
  await expect(row).toContainText('vanakkam <i>bob</i>');
  await expect(row.getByLabel('1 unread')).toBeVisible();
  await noOverflow(bob.page, 'messages inbox');
  await row.click();
  await expect(bob.page.getByRole('log')).toContainText('vanakkam <i>bob</i>');
  await expect(ann.page.getByText('Seen', { exact: true })).toBeVisible();
  await bob.page.getByLabel('Message', { exact: true }).fill('hi');
  await bob.page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(ann.page.getByRole('log')).toContainText('hi');
  // Themes and custom CSS stay on this device, and unsafe CSS is stripped.
  await ann.page.goto('/settings');
  await ann.page.getByRole('button', { name: /Blossom/ }).click();
  await expect(ann.page.locator('html')).toHaveAttribute('data-theme', 'blossom');
  await ann.page.getByText('Advanced: custom CSS').click();
  await ann.page.getByLabel('Custom CSS').fill(':root { --color-bg: #123456; } .x { background: url(https://evil.test/a.png); }');
  await ann.page.getByRole('button', { name: 'Apply', exact: true }).click();
  const css = await ann.page.locator('#tl-custom').textContent();
  expect(css).toContain('#123456');
  expect(css).not.toContain('evil.test');
  // Custom CSS must beat the chosen theme.
  await expect(ann.page.locator('body')).toHaveCSS('--color-bg', '#123456');
  await ann.page.reload();
  await expect(ann.page.locator('html')).toHaveAttribute('data-theme', 'blossom');
  await noOverflow(ann.page, 'settings look');
  for (const p of players) await p.context.close();
});

test('a third consecutive truth is refused', async ({ browser }) => {
  // Accounts from the first test are reused; only Ann and Bob are needed.
  const players: Player[] = [];
  for (const name of ['Ann', 'Bob']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
    const page = await context.newPage();
    await page.goto('/login');
    await signIn(page, name.toLowerCase(), password(name));
    await expect(page.getByRole('heading', { name: /Game-ku ready/ })).toBeVisible();
    players.push({ name, context, page, password: password(name) });
  }
  const [ann, bob] = players as [Player, Player];
  await ann.page.goto('/game/create');
  await ann.page.getByRole('button', { name: 'Create Room' }).click();
  const code = await ann.page.getByTestId('code').innerText();
  await bob.page.goto(`/join/${code}`);
  await bob.page.getByRole('button', { name: 'Join Room' }).click();
  for (const p of players) await p.page.getByRole('button', { name: 'I’m ready' }).click();
  await ann.page.getByRole('button', { name: 'Start Game' }).click();

  const truths: Record<string, number> = { Ann: 0, Bob: 0 };
  for (let round = 1; round <= 5; round++) {
    const turn = await playTurn(players, round, 'Truth');
    if (turn.choice === 'Truth') truths[turn.answerer]!++;
    else { expect(truths[turn.answerer]).toBe(2); truths[turn.answerer] = 0; }
  }
  for (const p of players) await p.context.close();
});

test('one-tap invite, game recap and profile stats', async ({ browser }) => {
  const players: Player[] = [];
  for (const name of ['Ann', 'Bob']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
    const page = await context.newPage();
    await page.goto('/login');
    await signIn(page, name.toLowerCase(), password(name));
    await expect(page.getByRole('heading', { name: /Game-ku ready/ })).toBeVisible();
    players.push({ name, context, page, password: password(name) });
  }
  const [ann, bob] = players as [Player, Player];
  await ann.page.goto('/game/create');
  await ann.page.getByRole('button', { name: 'Create Room' }).click();
  await ann.page.getByRole('button', { name: 'Invite Bob' }).click({ timeout: 20_000 });
  await bob.page.getByRole('alert', { name: 'Invitation' }).getByRole('button', { name: 'Join' }).click();
  await expect(bob.page.getByTestId('lobby')).toBeVisible();
  await noOverflow(ann.page, 'lobby invite');
  for (const p of players) await p.page.getByRole('button', { name: 'I’m ready' }).click();
  await ann.page.getByRole('button', { name: 'Start Game' }).click();
  await playTurn(players, 1, 'Truth');
  await ann.page.getByRole('button', { name: 'End Game' }).filter({ visible: true }).click();
  for (const p of players) await expect(p.page.getByRole('region', { name: 'Game recap' })).toContainText('Truth teller');
  await noOverflow(bob.page, 'recap');
  await bob.page.goto('/settings');
  await expect(bob.page.getByRole('region', { name: 'Your stats' })).toContainText('Games played');
  await noOverflow(bob.page, 'stats');
  await bob.page.getByRole('region', { name: 'Your stats' }).screenshot({ path: 'test-results/screens/mystats.png' });
  for (const p of players) await p.context.close();
});

test('installs a service worker that caches only static files', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  const page = await context.newPage();
  await page.goto('/login');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await signIn(page, 'ann', password('Ann'));
  await expect(page.getByRole('heading', { name: /Game-ku ready/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: /Game-ku ready/ })).toBeVisible();
  const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname)))).flat());
  expect(cached).toContain('/index.html');
  expect(cached.filter((p) => p.startsWith('/api'))).toEqual([]);
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  await context.setOffline(true);
  await expect(page.getByText('You’re offline')).toBeVisible();
  await context.close();
});
