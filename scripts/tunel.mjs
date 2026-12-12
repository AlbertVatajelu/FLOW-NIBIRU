// Linkul public prin Cloudflare (04 §8; 17): tunelul spre portul live, apoi serverul în producție cu linkul în QR.
// Se pornește cu `npm run tunel` (build-ul se face înainte, din package.json).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

try {
  process.loadEnvFile();
} catch {
  // fără .env: valorile implicite
}

const LIVE_PORT = Number(process.env.LIVE_PORT) || 4000;
const EXE = 'tools/cloudflared/cloudflared.exe';
// Prima adresă de tunel din ieșirea de eroare; api.trycloudflare.com apare doar în mesajele de eroare.
const LINK = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/;

if (!existsSync(EXE)) {
  console.error(`[FLOW] Lipsește ${EXE} (~55 MB, din release-urile oficiale Cloudflare). Fără el nu pornește tunelul.`);
  process.exit(1);
}

const tunnel = spawn(EXE, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${LIVE_PORT}`], {
  stdio: ['ignore', 'ignore', 'pipe'],
});
let server = null;
let log = '';
let stopping = false;

const warn = setTimeout(() => console.log('[FLOW] După 20 s tunelul nu a dat încă linkul public. Aștept în continuare.'), 20_000);

// Ieșirea de eroare se citește tot timpul, altfel cloudflared se blochează când se umple.
tunnel.stderr.on('data', (d) => {
  if (server) return;
  log += d;
  const link = log.match(LINK)?.[0];
  if (!link) return;
  clearTimeout(warn);
  console.log(`[FLOW] Link public: ${link}/p`);
  // node --import tsx: un singur proces (cu tsx din linia de comandă, oprirea ar lăsa serverul pornit pe Windows).
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production', PUBLIC_URL: link },
  });
  server.on('exit', (code) => stop('Serverul', code));
});
tunnel.on('exit', (code) => stop('Tunelul', code));

function stop(who, code) {
  if (stopping) return;
  stopping = true;
  clearTimeout(warn);
  if (who === 'Tunelul' && !server) console.error(log.slice(-1500));
  if (who) console.log(`[FLOW] ${who} s-a oprit (cod ${code}); opresc și restul.`);
  tunnel.kill();
  server?.kill();
  process.exitCode = code ?? 1;
}
process.on('SIGINT', () => stop('', 0));
process.on('SIGTERM', () => stop('', 0));
