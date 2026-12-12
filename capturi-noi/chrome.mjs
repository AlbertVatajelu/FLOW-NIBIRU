// Capturi și măsurători cu Chrome-ul instalat, fără fereastră, prin protocolul DevTools.
// Fără Puppeteer sau Playwright: doar Node (fetch și WebSocket sunt incluse).
// Condițiile din vizual/README.md: 1440 × 900 la 1× (laptop), 375 × 812 la 2× (telefon).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const LAPTOP = { w: 1440, h: 900, dpr: 1, mobile: false };
export const PHONE = { w: 375, h: 812, dpr: 2, mobile: true };

export async function launch() {
  const dir = mkdtempSync(join(tmpdir(), 'flow-chrome-'));
  const proc = spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${dir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--force-color-profile=srgb',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const portFile = join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  const port = readFileSync(portFile, 'utf8').split('\n')[0].trim();
  const base = `http://127.0.0.1:${port}`;

  // O pagină nouă la mărimea cerută; reduceMotion emulează „prefers-reduced-motion: reduce”.
  async function open(url, { w, h, dpr, mobile } = LAPTOP, { reduceMotion = false } = {}) {
    const target = await (await fetch(`${base}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });
    let id = 0;
    const pending = new Map();
    const waiters = new Map();
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.rej(new Error(msg.error.message));
        else p.res(msg.result);
      } else {
        waiters.get(msg.method)?.();
        waiters.delete(msg.method);
      }
    };
    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        pending.set(++id, { res, rej });
        ws.send(JSON.stringify({ id, method, params }));
      });
    const once = (method) => new Promise((res) => waiters.set(method, res));

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile });
    if (reduceMotion) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    }

    const page = {
      send,
      async goto(to, settleMs = 1500) {
        const loaded = once('Page.loadEventFired');
        await send('Page.navigate', { url: to });
        await loaded;
        await page.eval('document.fonts.ready.then(() => true)');
        await sleep(settleMs);
      },
      // Evaluează o expresie în pagină și întoarce valoarea (JSON).
      async eval(expression) {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value;
      },
      // Cutiile elementelor (px CSS, față de colțul paginii), pentru punctele din „Verificarea”.
      rects(selector) {
        return page.eval(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((e) => {
          const r = e.getBoundingClientRect();
          return { x: Math.round(r.x + scrollX), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height), text: (e.innerText || '').slice(0, 80) };
        })`);
      },
      // Derulează pagina până jos și înapoi, ca blocurile cu data-rv să apară (descrierile sunt ale stării finale).
      async revealAll() {
        const total = await page.eval('document.documentElement.scrollHeight');
        if (total <= h + 1) return;
        for (let top = 0; top < total; top += Math.round(h * 0.6)) {
          await page.eval(`window.scrollTo(0, ${top})`);
          await sleep(120);
        }
        await page.eval('window.scrollTo(0, 0)');
        await sleep(900);
      },
      // Ecranul curent. Cu full: pagina întreagă, pe ecrane succesive (fișier-01.png, fișier-02.png, …),
      // pentru că o captură dincolo de fereastră depășește timpul pe paginile lungi cu decor animat (17, punctul 17).
      async shot(file, { full = false } = {}) {
        const grab = async (to) => {
          const { data } = await send('Page.captureScreenshot', { format: 'png' });
          writeFileSync(to, Buffer.from(data, 'base64'));
        };
        if (!full) {
          await grab(file);
          return [file];
        }
        const total = await page.eval('document.documentElement.scrollHeight');
        const files = [];
        for (let top = 0, i = 1; top < total; top += h, i++) {
          await page.eval(`window.scrollTo(0, ${top})`);
          await sleep(400);
          const to = file.replace(/\.png$/, `-${String(i).padStart(2, '0')}.png`);
          await grab(to);
          files.push(to);
        }
        await page.eval('window.scrollTo(0, 0)');
        return files;
      },
      sleep,
      async close() {
        ws.close();
        await fetch(`${base}/json/close/${target.id}`);
      },
    };
    if (url) await page.goto(url);
    return page;
  }

  async function close() {
    proc.kill();
    await sleep(300);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  return { open, close };
}

// Apelurile la serverul de dezvoltare, pentru stările scenariului.
export const LIVE = 'http://localhost:4000';
export const HUD = 'http://localhost:3000';
export async function api(path, body) {
  const r = await fetch(LIVE + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return r.json();
}
// Așteaptă până când starea operatorului îndeplinește condiția (fără pauze fixe).
export async function until(test, timeoutMs = 60000) {
  for (const t0 = Date.now(); Date.now() - t0 < timeoutMs; await sleep(250)) {
    const s = await api('/api/ops/state');
    if (test(s)) return s;
  }
  throw new Error('starea așteptată nu a apărut');
}
