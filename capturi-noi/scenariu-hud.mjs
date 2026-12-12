// Capturile HUD-ului (vizual/hud-01 … hud-13), cu numele descrierilor, și pozițiile blocurilor în masuratori/<nume>.txt.
// Serverul HUD trebuie să ruleze și să fi terminat cele 5 rulări implicite (se așteaptă busy = false).
// Folosire: node capturi-noi/scenariu-hud.mjs            (toate)
//           node capturi-noi/scenariu-hud.mjs hud-06      (doar capturile numite)
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HUD, LAPTOP, PHONE, launch } from './chrome.mjs';

const only = process.argv.slice(2);
const dir = fileURLToPath(new URL('.', import.meta.url));
mkdirSync(`${dir}masuratori`, { recursive: true });

for (;;) {
  const s = await (await fetch(`${HUD}/api/sim`)).json();
  if (s.runId && !s.busy) break;
  await new Promise((r) => setTimeout(r, 1000));
}

const SELECTORS = [
  // bara
  'nav.hud', '.hud .wordmark', '.hud-tabs button', 'nav.hud > .sim-badge', 'nav.hud > a.btn', '.hud-clock select',
  '.hud-clock > .btn', '.hud-time', '.hud-time input',
  // Simularea
  '.sim-side > *', '.sim-main > *', '.days .day', '.day .eyebrow', '.day strong', '.config > *', '.config fieldset label',
  '.sim-head .eyebrow', '.sim-head h2', '.sim-head p', '.sim-head .sim-badge', '.map-wrap', '.legend li',
  '.sim-main .stats > div', '.sim-main h3', '.chain', '.cmp li', '.plusminus > *', '.assumptions summary',
  // Operatorul
  '.o-header h1', '.o-header p', '.o-header .sim-badge', '.o-app > .banner', '.o-col > *', '.band-axis', '.band-axis .dot',
  '.band-axis .lbl', '.band-list li', '.phase span', '.gates > div', '.next li', '.alert-row', '.log li',
  // tabelele
  'table.zones tr',
  // Utilizatorul
  '.user-controls > *', '.pick button', '.device', '.device-status', '.app-bar > *', '.app-where > *', '.app-content > *',
  '.app-content .row', '.app-content .row-side', '.tabbar', '.tab-pill', '.tabbar .dot',
  // harta
  '.leaflet-tooltip.zone-label', '.leaflet-control-zoom', '.me-ring',
];

const chrome = await launch();
const js = (s) => JSON.stringify(s);
// Schimbă un câmp ca un om (React ascultă evenimentele native).
const setField = (sel, value, ev) => `(() => {
  const e = document.querySelector(${js(sel)});
  const proto = e instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, ${js(String(value))});
  e.dispatchEvent(new Event(${js(ev)}, { bubbles: true }));
  return true;
})()`;
const clickText = (sel, text) => `(() => {
  const b = [...document.querySelectorAll(${js(sel)})].find((x) => x.textContent.trim() === ${js(text)});
  b.click();
  return true;
})()`;

async function snap(name, size, path, steps = []) {
  if (only.length && !only.some((o) => name.startsWith(o))) return;
  const page = await chrome.open(null, size);
  await page.goto(HUD + path, 1500);
  for (let i = 0; i < 300 && !(await page.eval('!!document.querySelector(".hud-clock")')); i++) await page.sleep(100);
  for (const s of steps) {
    if (s.day !== undefined) await page.eval(setField('.hud-clock select', s.day, 'change'));
    if (s.step !== undefined) await page.eval(setField('.hud-time input', s.step, 'input'));
    if (s.tab) await page.eval(clickText('.tabbar button', s.tab));
    await page.sleep(s.wait ?? 800);
  }
  await page.sleep(1500);
  const lines = [];
  const doc = await page.eval('[document.documentElement.scrollWidth, document.documentElement.scrollHeight]');
  lines.push(`pagina ${doc[0]} × ${doc[1]}`);
  for (const sel of SELECTORS) {
    for (const r of await page.rects(sel)) {
      lines.push(`${sel.padEnd(28)} x ${r.x}–${r.x + r.w}  y ${r.y}–${r.y + r.h}  (${r.w} × ${r.h})  ${r.text.replace(/\s+/g, ' ').slice(0, 60)}`);
    }
  }
  // Textele paginii (bara și conținutul), pentru compararea cu descrierea.
  lines.push('--- textul ---', await page.eval('document.body.innerText'));
  writeFileSync(`${dir}masuratori/${name}.txt`, lines.join('\n') + '\n');
  const files = await page.shot(`${dir}${name}.png`, { full: doc[1] > size.h + 1 });
  console.log(name, files.length, 'ecran(e)');
  await page.close();
}

try {
  await snap('hud-01-simulare-ziua1', LAPTOP, '/');
  await snap('hud-02-simulare-ziua4', LAPTOP, '/', [{ day: 3 }]);
  await snap('hud-03-simulare-ziua8', LAPTOP, '/', [{ day: 7 }]);
  await snap('hud-04-simulare-ziua2', LAPTOP, '/', [{ day: 1 }]);
  await snap('hud-05-configurare', LAPTOP, '/');
  await snap('hud-06-operator-ziua4-2150', LAPTOP, '/ops', [{ day: 3 }, { step: 70 }]);
  await snap('hud-07-operator-ziua8-0020', LAPTOP, '/ops', [{ day: 7 }, { step: 100 }]);
  await snap('hud-08-operator-ziua1', LAPTOP, '/ops');
  await snap('hud-09-utilizator-ziua4-2020', LAPTOP, '/user', [{ day: 3 }, { step: 52 }]);
  await snap('hud-10-utilizator-ziua4-oferte', LAPTOP, '/user', [{ day: 3 }, { step: 52 }, { tab: 'Oferte' }]);
  await snap('hud-11-utilizator-ziua4-program', LAPTOP, '/user', [{ day: 3 }, { step: 52 }, { tab: 'Program' }]);
  await snap('hud-12-utilizator-ziua1', LAPTOP, '/user', [{ day: 3 }, { step: 52 }, { tab: 'Program' }, { day: 0 }]);
  await snap('hud-13-simulare-375', PHONE, '/');
} finally {
  await chrome.close();
}
