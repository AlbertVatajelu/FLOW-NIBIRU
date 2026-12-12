// Captură + cutiile (px CSS) ale unor selectori, pentru punctele din „Verificarea” descrierilor din vizual/.
// Folosire: node capturi-noi/masoara.mjs <laptop|telefon> <adresa> <fisier.png|-> [selector ...]
// Opțiuni prin variabile de mediu: REDUCE=1 (mișcare redusă), FULL=1 (pagina întreagă).
import { LAPTOP, PHONE, launch } from './chrome.mjs';

const [size, url, out, ...selectors] = process.argv.slice(2);
const chrome = await launch();
try {
  const page = await chrome.open(url, size === 'telefon' ? PHONE : LAPTOP, { reduceMotion: !!process.env.REDUCE });
  const doc = await page.eval('[document.documentElement.scrollWidth, document.documentElement.scrollHeight]');
  console.log(`pagina ${doc[0]} × ${doc[1]}`);
  for (const sel of selectors) {
    for (const r of await page.rects(sel)) {
      console.log(`${sel.padEnd(28)} x ${r.x}–${r.x + r.w}  y ${r.y}–${r.y + r.h}  (${r.w} × ${r.h})  ${r.text.replace(/\s+/g, ' ').slice(0, 50)}`);
    }
  }
  if (out && out !== '-') await page.shot(out, { full: !!process.env.FULL });
  await page.close();
} finally {
  await chrome.close();
}
