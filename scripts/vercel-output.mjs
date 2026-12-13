// Publicarea pe Vercel cu demo-ul live (abatere voită de la 04 §9). Rulează după `vite build` și scripts/sim-static.mts
// și scrie .vercel/output în formatul Build Output API v3, pe care Vercel îl folosește ca atare:
// - static/: paginile din dist/ (HUD-ul, simularea calculată la build);
// - functions/api/live.func/: funcția demo-ului live, împachetată cu Vite într-un singur fișier CommonJS
//   (Vercel nu mai compilează el codul, deci importurile fără extensie din server/ și shared/ nu mai contează);
// - config.json: rutele (aceleași ca rescrierile de dinainte, plus demo-ul live).
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'vite';

const out = '.vercel/output';
const fn = `${out}/functions/api/live.func`;
rmSync(out, { recursive: true, force: true });
cpSync('dist', `${out}/static`, { recursive: true });

await build({
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: 'server/liveVercel.ts',
    outDir: fn,
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    // Un singur fișier, iar aplicația Express e exportul lui (module.exports), cum îl caută Vercel.
    rolldownOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs', codeSplitting: false, exports: 'default' } },
  },
});

writeFileSync(
  `${fn}/.vc-config.json`,
  JSON.stringify(
    { runtime: 'nodejs22.x', handler: 'index.cjs', launcherType: 'Nodejs', maxDuration: 60, regions: ['fra1'] },
    null,
    2,
  ),
);

writeFileSync(
  `${out}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        // Simularea pe zile: fișierele calculate la build (04 §9).
        { src: '^/api/sim$', dest: '/sim/status.json' },
        { src: '^/api/sim/run$', dest: '/sim/run.json' },
        { src: '^/api/sim/mobility/(\\d)$', dest: '/sim/mobility-$1.json' },
        // Demo-ul live: toate celelalte cereri /api/* merg la funcție, cu adresa lor neschimbată.
        { src: '^/api/(.*)$', dest: '/api/live' },
        { handle: 'filesystem' },
        // Paginile aplicației (o singură pagină, alegerea se face în browser după cale).
        { src: '^/(ops|user|metoda|live|vision), dest: '/index.html' },
        { src: '^/p(/.*)?$', dest: '/index.html' },
      ],
    },
    null,
    2,
  ),
);
console.log(`[FLOW] ${out} scris: paginile statice, funcția demo-ului live și rutele.`);
, dest: '/index.html' },
        { src: '^/p(/.*)?$', dest: '/index.html' },
      ],
    },
    null,
    2,
  ),
);
console.log(`[FLOW] ${out} scris: paginile statice, funcția demo-ului live și rutele.`);
