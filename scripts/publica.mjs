// `npm run publica` (etapa 2 a optimizării), doar la cererea utilizatorului: publică pe o adresă de probă,
// verifică paginile și API-ul prin `vercel curl` (trece de protecția adreselor de probă), apoi publică pe adresa
// principală și o verifică la fel. Se oprește la prima eroare. Build-ul se face la Vercel (~3 min pe publicare).
import { execSync } from 'node:child_process';

const PROD = 'https://flow-nibiru.vercel.app';
const PATHS = ['/', '/p', '/live', '/api/sim'];

function run(cmd) {
  console.log(`> ${cmd}`);
  return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

// `vercel deploy` scrie pe ieșire un JSON care se încheie cu adresa publicării; progresul merge pe stderr.
function deploy(flags) {
  const url = run(`vercel deploy ${flags}`).match(/https:\/\/[\w.-]+\.vercel\.app/g)?.pop();
  if (!url) throw new Error('vercel deploy nu a dat nicio adresă.');
  return url;
}

// Doar cereri GET pe pagini și pe fișierele statice ale simulării: nu ating starea demo-ului din Redis.
function check(base) {
  for (const p of PATHS) {
    const code = run(`vercel curl ${base}${p} -- --silent --write-out "\\n%{http_code}"`).split('\n').pop();
    if (code !== '200') throw new Error(`${base}${p} a răspuns ${code}.`);
    console.log(`  ${p}: 200`);
  }
}

try {
  const preview = deploy('--yes');
  check(preview);
  console.log(`Adresa de probă e în regulă: ${preview}`);
  deploy('--prod --yes');
  check(PROD);
  console.log(`\nPublicat și verificat: ${PROD}`);
} catch (e) {
  console.error(`\nPublicarea s-a oprit: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
