// Scenariul de demo cap-coadă din 15 (d), cu participantul condus prin atingeri reale în pagină
// (operatorul prin API: butoanele lui sunt verificate la etapa 4). Rulează pe serverul de dezvoltare pornit.
// Folosire: node capturi-noi/scenariu-15d.mjs [telefon|laptop]
import { LAPTOP, LIVE, PHONE, api, launch, until } from './chrome.mjs';

const size = process.argv[2] === 'laptop' ? LAPTOP : PHONE;
const pid = `t15-${process.argv[2] === 'laptop' ? 'lat' : 'tel'}-${Date.now() % 100000}`;
const chrome = await launch();
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? '  ok ' : '  NU '} ${what}`);
};
const post = (path, body = {}) => api(path, body);
const zone = (s, id) => s.zones.find((z) => z.id === id);

try {
  await post('/api/ops/reset');
  const page = await chrome.open(null, size);
  await page.goto(`${LIVE}/p?pid=${pid}`, 1200);
  const text = () => page.eval('document.body.innerText');
  const has = async (t) => (await text()).toLowerCase().includes(t.toLowerCase());
  // Atinge primul buton sau legătură vizibilă cu textul dat.
  const tap = async (label, scope = 'body') => {
    const ok = await page.eval(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(scope)} + ' button, ' + ${JSON.stringify(scope)} + ' a')]
        .find((e) => e.textContent.trim().replace(/\\s+/g, ' ') === ${JSON.stringify(label)} && e.getClientRects().length);
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`nu găsesc „${label}”`);
    await page.sleep(1300);
  };
  const tab = (label) => tap(label, size === PHONE ? '.tabbar' : '.p-nav');
  const path = () => page.eval('location.pathname');

  console.log(`\n15 (d) pe ${size === PHONE ? 'telefon (375 px)' : 'laptop (1440 px)'}, participantul ${pid}`);

  console.log('1. alege vibe-ul „Petrecere”');
  await tab('Hartă');
  check(await has('Ce vibe cauți în seara asta?'), 'fișa de vibe apare pe Hartă');
  await page.eval(`[...document.querySelectorAll('.vibe')].find((e) => e.textContent.includes('Petrecere')).click()`);
  await page.sleep(1300);
  check(await has('Vibe: Petrecere'), 'vibe-ul ales: „Vibe: Petrecere”');
  await tab('Acasă');
  check(await has('Center Stage') && (await has('Liber')), 'Acasă: Center Stage Liber');
  check(await has('7 din 7 zone sunt libere'), '„7 din 7 zone sunt libere”');
  check((await has('Urmează aici: Irina Rimes')) && (await has('22:00')), '„Urmează aici: Irina Rimes 22:00”');

  console.log('2. operatorul: „Pornește simularea”');
  await post('/api/ops/start');
  const s2 = await until((s) => s.alert);
  const f = s2.alert.facts;
  check(f.density === 66 && f.slope === 2 && f.forecast10 === 86 && f.minutesToEvent === 20, `alerta: ${f.density}%, ${f.slope} pp/min, ${f.forecast10}%, ${f.minutesToEvent} min`);
  check(s2.alert.plan.move === 101 && s2.alert.plan.notify === 404, `planul: ${s2.alert.plan.move} de redirecționat → ${s2.alert.plan.notify}`);

  console.log('3. telefonul, înainte de aprobare');
  await page.sleep(1500);
  check(await has('Aglomerat'), 'Center Stage Aglomerat');
  check(!(await has('Mesaj de la organizator')), 'niciun mesaj');
  await tab('Hartă');
  check(!(await has('Alternativa ta')), 'nicio alternativă');
  await tab('Acasă');

  console.log('4. operatorul: „Aprobă”');
  await post('/api/ops/approve');
  const s4 = await api('/api/ops/state');
  check(s4.phase === 'redirect' && s4.log[0].text === 'După decizia operatorului', `faza „${s4.log[0].text}”`);
  await page.sleep(1500);
  check(await has('Mesaj de la organizator'), 'mesajul organizatorului pe telefon');
  await tap('Vezi alternativa');
  check((await path()) === '/p/harta', 'ajunge pe Hartă');
  check((await has('Iuly Neamțu')) && (await has('Berăria NIBIRU')), 'alternativa „Iuly Neamțu” la Berărie');
  check(await has('6 min de mers'), '„6 min de mers”');
  // „Vezi alternativa” deschide Harta cu traseul deja arătat (butonul devine „Ascunde traseul”).
  check((await has('Ascunde traseul')) && (await page.eval(`document.querySelectorAll('.route-flow').length`)) > 0, 'traseul e desenat pe hartă');

  console.log('5. telefonul: „Am ajuns”');
  await tap('Am ajuns', '.sheet');
  check(await has('Ești la Berăria NIBIRU'), 'participantul e la Berărie');
  check(!(await has('Mesaj de la organizator')), 'mesajul dispare');

  console.log('6. operatorul: pornește oferta');
  await post('/api/ops/offer', { on: true });
  await tab('Oferte');
  check((await has('ZEST Bar')) && (await has('-20% la orice băutură')), 'Oferte: ZEST Bar „-20% la orice băutură”');
  check(await has('Revendică oferta'), 'revendicabilă');

  console.log('7. telefonul: revendică');
  await tap('Revendică oferta');
  const code = (await text()).match(/ZEST-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}/)?.[0];
  check(!!code, `codul ${code}`);
  check((await page.eval(`document.querySelectorAll('.deal .qr-box svg, .deal .qr-box canvas').length`)) > 0, 'QR-ul');
  await tap('Vezi traseul');
  check((await path()) === '/p/harta', 'traseul: ajunge pe Hartă');
  check((await page.eval(`document.querySelectorAll('.route-flow').length`)) > 0, 'traseul spre Zona Partenerilor e desenat');

  console.log('8. „Am ajuns” la stand');
  await tap('Am ajuns', '.sheet');
  const s8 = await api('/api/ops/state');
  check(s8.claims.some((c) => c.code === code && c.scannedAt), 'codul apare scanat la operator');

  console.log('9. operatorul: „Pasul următor”');
  await post('/api/ops/next');
  const s9 = await until((s) => zone(s, 'partners').density === 71);
  check(s9.offer.status === 'auto_stopped' || s9.offer.status !== 'active', `oferta s-a oprit singură (${s9.offer.status})`);
  const nou = await chrome.open(`${LIVE}/p/oferte?pid=${pid}-nou`, size);
  check((await nou.eval('document.body.innerText')).includes('Oferta s-a oprit: zona standului s-a aglomerat.'), 'participantul nou vede motivul opririi');
  await nou.close();
  await tab('Oferte');
  check(await has(code), 'codul existent rămâne');

  console.log('10. „Pasul următor”');
  await post('/api/ops/next');
  await page.sleep(1500);
  const s10 = await api('/api/ops/state');
  const r = s10.results;
  check(s10.phase === 'results' && r.peakWithout === 91 && r.followed === 1 && r.claimed === 1 && r.scanned === 1, `rezultatele: vârf ${r.peakWith} cu FLOW, ${r.peakWithout} fără; revendicate ${r.claimed}, scanate ${r.scanned}, au urmat ${r.followed}`);

  console.log('11. „Mod urgență” pornit, apoi oprit');
  await post('/api/ops/emergency', { on: true });
  await page.sleep(1500);
  const urg = 'Urmează indicațiile organizatorilor și ale personalului de pe teren. Ofertele sunt suspendate.';
  check(await has(urg), 'mesajul de urgență pe Oferte');
  check(await has('Ofertele sunt suspendate. Urmează mesajul organizatorului.'), 'ofertele suspendate');
  for (const t of ['Acasă', 'Hartă', 'Info']) {
    await tab(t);
    check(await has(urg), `mesajul de urgență pe ${t}`);
  }
  await post('/api/ops/emergency', { on: false });
  await page.sleep(1500);
  check(!(await has(urg)), 'după oprire, mesajul dispare');
  await tab('Oferte');
  check(await has(code), 'oferta cu codul revine');

  console.log('12. telefonul: „Urgență” → „Trimite cererea”');
  await page.eval(`document.querySelector('.sos-fab').click()`);
  await page.sleep(800);
  await tap('Trimite cererea');
  check(await has('Cerere de ajutor trimisă'), 'bannerul cererii');
  const s12 = await api('/api/ops/state');
  const h = s12.help.find((x) => x.pid === pid);
  check(!!h, `operatorul vede cererea din zona ${h?.zoneId}, punctul ${h?.point}`);
  // După trimitere aplicația trece singură pe Hartă, cu drumul desenat; de pe altă pagină se ajunge cu „Vezi drumul”.
  check((await path()) === '/p/harta' && (await page.eval(`document.querySelectorAll('.route-flow').length`)) > 0, 'drumul spre punctul de ajutor e pe hartă');
  await tab('Acasă');
  await tap('Vezi drumul');
  check((await path()) === '/p/harta', '„Vezi drumul” duce pe Hartă');
  await post('/api/ops/help-ack', { pid });
  await page.sleep(1500);
  check(await has('Operatorul a preluat cererea'), 'pe telefon: „preluată”');

  console.log('13. Reset');
  await post('/api/ops/reset');
  await page.sleep(1500);
  const s13 = await api('/api/ops/state');
  check(s13.phase === 'idle' && !s13.alert, 'totul de la capăt');
  // Selecția hărții (fișa ofertei de la pasul 7) rămâne până la X (10c §3: un tab nu golește selecția).
  await page.eval(`document.querySelector('.sheet-x')?.click()`);
  await page.sleep(600);
  check((await has('Vibe: Petrecere')) && !(await has('Ce vibe cauți în seara asta?')), 'participantul își păstrează vibe-ul');
  check(!(await has('Cerere de ajutor trimisă')), 'fără cerere de ajutor');
  await page.close();
  console.log(failed ? `\n${failed} puncte NU se potrivesc` : '\ntoate punctele se potrivesc');
} finally {
  await chrome.close();
}
process.exit(failed ? 1 : 0);
