// Parcurge scenariul demo-ului live în ordinea din vizual/README.md și face captura fiecărei stări,
// cu numele descrierii ei. Stările se pun prin API, pe serverul de dezvoltare proaspăt pornit
// (Reset păstrează participanții, deci serverul se repornește înaintea fiecărei rulări).
// Folosire: node capturi-noi/scenariu-live.mjs            (toate stările)
//           node capturi-noi/scenariu-live.mjs p-11 p-13  (doar capturile numite; scenariul rulează întreg)
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LAPTOP, LIVE, PHONE, api, launch, until } from './chrome.mjs';

const only = process.argv.slice(2);
const dir = fileURLToPath(new URL('.', import.meta.url));
const chrome = await launch();
const A = 'demo-aaa';
const B = 'demo-bbb';
const zone = (s, id) => s.zones.find((z) => z.id === id);
const post = (path, body = {}) => api(path, body);
mkdirSync(`${dir}masuratori`, { recursive: true });

// Blocurile măsurate în fiecare stare (cele care nu există pe o pagină nu apar în fișier).
const SELECTORS = [
  // rama /p
  '.p-bar', '.logo', '.brand-note', '.sos-fab', '.p-nav', '.p-nav a', '.tabbar', '.tab-pill', '.tabbar .dot',
  '.p-live .banner', '.p-live .banner h2', '.p-live .banner p', '.p-live .banner .btn',
  // Acasă
  '.hero', '.hero-copy > .eyebrow', '.h-hero .ln', '.hero-sub', '.acum', '.acum-head .eyebrow', '.acum-where strong',
  '.acum .chip', '.acum .row', '.acum .btn', '.sec', '.sec-head .eyebrow', '.sec-head h2', '.sec-head > p:not(.eyebrow)',
  '.xcard', '.orrery', '.orrery svg', '.cats button', '.line-fig', '.line-steps li', '.sea', '.sea > svg', '.btn-sos',
  '.sea-row a', '.sea-note',
  // Oferte, Info, Povestea
  '.h-page', '.p-page > p', '.p-page > .card', '.sos-card', '.deal .eyebrow', '.deal h2', '.deal .rec-meta',
  '.deal-title', '.deal > p', '.deal .qr-box', '.deal .qr-caption', '.deal .btn', '.deal .banner', '.story-head',
  '.spine', '.chapter', '.story-end',
  // Hartă
  '.map-stage', '.fchips', '.fchip', '.map-col .map-note', '.sheet', '.sheet-grab', '.sheet-x', '.sheet .here',
  '.sheet .actions .btn', '.sheet-h', '.sheet .row', '.sheet .org-message', '.rec-main h2', '.rec-meta', '.rec-note',
  '.rec-reason', '.rec-why', '.sheet .legend', '.sheet .results', '.vibe-layer', '.vibe-sheet', '.sheet-title', '.vibe',
  '.vibe-sheet .small', '.vibe-sheet .btn',
  // operatorul
  '.o-header h1', '.o-header p', '.o-header .sim-badge', '.ai-badge', '.o-controls .btn', '.o-app > .banner',
  '.o-app > .banner .btn', '.o-grid > .o-col', '.o-col > *', '.map-wrap', '.o-col .map-note', '.o-col .legend li',
  'table.zones tr', '.card.results', '.bar-row', '.bar-threshold', '.results .stats > div', '.alert .tag',
  '.alert-summary', '.alert .stats > div', '.alert-plan', '.proposal', '.recs li', '.alert .actions .btn', '.log li',
  '.phone', '.qr-box', '.qr-caption',
  // harta reală
  '.leaflet-tooltip.zone-label', '.leaflet-control-zoom', '.leaflet-control-attribution', '.me-ring', '.route-dest',
  '.offer-pin', '.help-pin', '.sos-ring', '.info-map', '.p-page .card .row',
];

// O captură: pagina întreagă pe ecrane succesive dacă e mai lungă decât fereastra.
// „row” = [numele zonei, texte]: așteaptă până când rândul zonei din tabelul operatorului arată acele texte
// (starea de referință din descriere e la un anumit pas al buclei, deci se prinde chiar pe ecran).
async function snap(name, size, path, { settle = 1500, row } = {}) {
  if (only.length && !only.some((o) => name.startsWith(o))) return;
  const page = await chrome.open(null, size);
  await page.goto(LIVE + path, settle);
  if (row) {
    const [zoneName, ...texts] = row;
    const test = `(() => { const r = [...document.querySelectorAll('table.zones tr')].find((x) => x.innerText.includes(${JSON.stringify(zoneName)})); return !!r && ${JSON.stringify(texts)}.every((t) => r.innerText.includes(t)); })()`;
    for (let i = 0; i < 600 && !(await page.eval(test)); i++) await page.sleep(100);
  }
  const [w, h] = await page.eval('[document.documentElement.scrollWidth, document.documentElement.scrollHeight]');
  if (!row) await page.revealAll();
  // Pozițiile blocurilor (px CSS, în coordonatele paginii), pentru punctele din „Verificarea”.
  const lines = [`${name}: pagina ${w} × ${h}`];
  for (const sel of SELECTORS) {
    for (const r of await page.rects(sel)) {
      lines.push(`${sel.padEnd(30)} x ${r.x}–${r.x + r.w}  y ${r.y}–${r.y + r.h}  (${r.w} × ${r.h})  ${r.text.replace(/\s+/g, ' ').slice(0, 60)}`);
    }
  }
  writeFileSync(`${dir}masuratori/${name}.txt`, lines.join('\n') + '\n');
  const files = await page.shot(`${dir}${name}.png`, { full: h > size.h + 1 });
  console.log(`${name.padEnd(34)} ${w} × ${h}  (${files.length} ${files.length === 1 ? 'fișier' : 'fișiere'})`);
  await page.close();
}

try {
  await post('/api/ops/reset');
  await api(`/api/state?pid=${A}`); // „demo-aaa” intră în aplicație, fără vibe

  // Înainte de simulare (idle, 21:30), participant fără vibe.
  await snap('live-op-01-inainte', LAPTOP, '/live');
  await snap('p-01-acasa-fara-vibe', PHONE, `/p?pid=${A}`);
  await snap('p-02-harta', PHONE, `/p/harta?pid=${A}`);
  await snap('p-03-oferte-inactiv', PHONE, `/p/oferte?pid=${A}`);
  await snap('p-04-info', PHONE, `/p/info?pid=${A}`);
  await snap('p-05-poveste', PHONE, `/p/poveste?pid=${A}`);
  await snap('p-06-acasa-1440', LAPTOP, `/p?pid=${A}`);
  await snap('p-07-harta-1440', LAPTOP, `/p/harta?pid=${A}`);

  // Vibe „Petrecere”.
  await post('/api/vibe', { pid: A, vibe: 'party' });
  await snap('p-08-harta-cu-vibe', PHONE, `/p/harta?pid=${A}`);

  // „Pornește simularea”; alerta apare la al 12-lea pas și rămâne în așteptare.
  // Starea de referință a operatorului: pasul 19 (Center Stage 80%, 100% în 10 minute).
  await post('/api/ops/start');
  await snap('live-op-02-alerta', LAPTOP, '/live', { row: ['Center Stage', '80%', '100%'] });
  await snap('p-09-acasa-inainte-de-aprobare', PHONE, `/p?pid=${A}`);

  // „Aprobă”: faza redirect (21:45). Starea de referință a operatorului: pasul 7 după aprobare
  // (Berăria 44%, 64% în 10 minute).
  await post('/api/ops/approve');
  await snap('live-op-03-aprobat', LAPTOP, '/live', { row: ['Berăria', '44%', '64%'] });
  await snap('p-10-acasa-mesaj-aprobat', PHONE, `/p?pid=${A}`);
  await snap('p-11-harta-alternativa', PHONE, `/p/harta?pid=${A}`);

  // Oferta pornită; apoi codul revendicat. Densitățile ajung la țintele fazei (Parteneri 56%).
  await post('/api/ops/offer', { on: true });
  await snap('p-12-oferte-activa', PHONE, `/p/oferte?pid=${A}`);
  await post('/api/claim', { pid: A });
  await snap('p-13-oferte-cod', PHONE, `/p/oferte?pid=${A}`);
  await snap('p-14-harta-cu-cod', PHONE, `/p/harta?pid=${A}`);
  await until((s) => zone(s, 'partners').density === 56 && zone(s, 'center').density === 76);
  await snap('live-op-04-oferta-coduri', LAPTOP, '/live');

  // „Am ajuns” la stand, apoi „Pasul următor”: Zona Partenerilor se aglomerează, oferta se oprește singură.
  await post('/api/arrived', { pid: A, target: 'deal' });
  await post('/api/ops/next');
  await until((s) => zone(s, 'partners').density === 71 && zone(s, 'partners').trend === 'flat');
  await snap('live-op-05-parteneri-aglomerati', LAPTOP, '/live');
  await snap('p-15-oferte-oprita', PHONE, `/p/oferte?pid=${B}`);

  // „Pasul următor”: rezultatele (22:05). Descrierea operatorului e la al 6-lea pas (Acces: 35%, 25% în 10 min).
  await post('/api/ops/next');
  await snap('live-op-06-rezultate', LAPTOP, '/live', { settle: 300, row: ['Acces rapid', '35%', '25%'] });
  await snap('p-16-acasa-rezultate', PHONE, `/p?pid=${A}`);

  // „Mod urgență” pornit, apoi oprit.
  await post('/api/ops/emergency', { on: true });
  await snap('p-17-acasa-mod-urgenta', PHONE, `/p?pid=${A}`);
  await snap('p-18-oferte-mod-urgenta', PHONE, `/p/oferte?pid=${A}`);
  await snap('live-op-07-mod-urgenta', LAPTOP, '/live');
  await post('/api/ops/emergency', { on: false });

  // Cererea de ajutor a lui „demo-bbb”, nepreluată, apoi preluată.
  await post('/api/help', { pid: B, on: true });
  await snap('p-19-cerere-ajutor', PHONE, `/p?pid=${B}`);
  await snap('p-20-ajutor-drum', PHONE, `/p/harta?pid=${B}`);
  await snap('live-op-08-cerere-ajutor', LAPTOP, '/live');
  await post('/api/ops/help-ack', { pid: B });
  await snap('p-21-ajutor-preluat', PHONE, `/p?pid=${B}`);

  const end = await api('/api/ops/state');
  console.log('la final:', end.phase, JSON.stringify(end.results), 'participanți', end.participants);
} finally {
  await chrome.close();
}
