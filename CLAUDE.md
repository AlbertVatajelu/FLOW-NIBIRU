# FLOW: instrucțiuni permanente

FLOW: aglomerația în stațiunea NIBIRU. HUD (React + Vite), demo live pentru operator și telefon, o singură simulare pe zile deterministă, pe care rulează tot: HUD-ul, operatorul și telefoanele. În producție pe https://flow-nibiru.vercel.app. Sursa adevărului e git (GitHub privat `raresdumitru05-bit/flow-nibiru`); kitul de reconstrucție nu mai e reper.
@STATUS.md
@TODO.md

## Cum lucrăm

- Răspunsuri în română. Când cere doar răspunsuri, nu se execută nimic.
- Pornește de la STATUS și TODO. Nu reconstrui istoricul, nu relua investigații rezolvate, nu reciti restul proiectului: doar fișierul și secțiunea sarcinii.
- Caută doar în `src server shared scripts` (sau mai îngust). Niciodată `ls -R`, `du`, `find` sau grep la rădăcină: `node_modules` le blochează minute întregi.
- Fără extinderea scopului, refactorizări, documente sau rapoarte nerugate. Fără subagenți pentru sarcini simple; înainte de orice subagent se întreabă.
- Nicio comandă, citire sau verificare repetată; o comandă eșuată nu se reia fără diagnostic. Timeout-uri rezonabile. Blocaj fără progres de 5 minute: se raportează.
- Un singur server, pornit doar la nevoie; se opresc doar serverele pornite de tine.
- La final, pe scurt: ce s-a făcut, ce s-a verificat și ce nu. Apoi stop.

## Verificare, proporțională cu riscul

- Schimbare vizuală: `npm run typecheck` și o privire în browser; fără build, fără recalcularea simulării. Fără teste pentru text, stil sau note.
- `shared/` sau `server/`: `npx vitest run <fișier>`, apoi `npm test` dacă schimbarea e mai largă.
- `npm run test:sim` doar când se schimbă simularea pe zile (`server/daysim.ts`; în `shared/`: lumea, regulile, prognoza, senzorii, estimatorul).
- Un test picat: se citește eroarea, se repară, se rulează o dată fișierul acela. După a doua cădere, se raportează.
- Build doar pentru producție sau publicare.

## Memoria activă

- `CLAUDE.md`: doar reguli permanente. `STATUS.md`: starea; `TODO.md`: sarcinile (fiecare ≤ 50 de rânduri). La final se actualizează doar ce s-a schimbat; informația depășită se înlocuiește, sarcinile terminate se șterg. Fără jurnal, fără dubluri.
- În proiect nu rămân fișiere noi de note, rapoarte, capturi, loguri sau scripturi de o singură folosință. Temporarele stau în scratchpad și se șterg după verificare.

## Reguli de la utilizator

- Commit și push doar la cerere. **Un push pe `main` publică automat în producție pe Vercel.** Notele singure nu se comit.
- Publicarea pe Vercel doar la cerere; pașii, Redis `flow:live`, `OPS_KEY` și capcanele sunt în memoria „flow-vercel-publicare” (se citește înainte de orice publicare).
- Nu se descarcă nimic și nu se adaugă dependențe fără acord. Tot cu acordul lui: cheia `ANTHROPIC_API_KEY` (o pune el în `.env`), browserul Remotion.
- Fișierele cu secrete (`.env`, `.env.local`) nu se ating.
- Skill-ul impeccable (design), hotărât pe 13 decembrie 2026: `PRODUCT.md`, mai târziu `DESIGN.md`, și folderul `.impeccable/` rămân în proiect, iar subagenții lui pornesc fără întrebare. Sunt singurele excepții de la regulile despre fișiere noi și subagenți. Hook-ul lui e local (`.claude/settings.local.json`).
- Foldere din afara proiectului doar când sarcina o cere: arhiva `C:\Users\LOQ\Desktop\FLOW-arhiva\` (kitul, `NOTE-ISTORIC.md`, copiile vechi ale notelor în `instructiuni-originale/`) și proiectul video din memoria „flow-video-prezentare”.

## Comenzi

- `npm run dev` (`server/dev.ts`): totul pe http://localhost:3000, ca pe Vercel: HUD-ul, `/live` operatorul, `/p` telefonul; demo-ul live e aceeași funcție ca pe Vercel, cu Redis în memorie (niciodată baza din producție). După schimbări în `server/` sau `shared/` se repornește.
  - Cele 4 zile vin din `.cache/sim.json` dacă `DEFAULT_CONFIG`, `shared/` și `server/daysim.ts` nu s-au schimbat (`server/simCache.ts`); altfel se calculează pe un fir separat (~50 s) și se salvează. Recalculare forțată: se șterge `.cache/`.
- Browserul din aplicație: `preview_start` „flow” (singura intrare din `.claude/launch.json`).
- Teste, toate cu `--bail=1`: `npm test` cele rapide, fără `server/daysim*` (~4 s); `npm run test:sim` simularea pe zile față de vectori și demo-ul live la 100.000 de oameni (`daysim-live.test.ts`; ~1 min); `npm run test:vision` testele hărții 3D (`src/vision/tests`, ~6 s); `npm run test:all` toate. `npm run typecheck`: tsc fără emitere; `scripts/` nu e inclus.
  - `scripts/sensibilitate.ts` se verifică cu `npx tsc --ignoreConfig --noEmit --strict --target ES2022 --module ESNext --moduleResolution Bundler --skipLibCheck --types node scripts/sensibilitate.ts` și se rulează cu `npx tsx scripts/sensibilitate.ts` (~5 min).
- `npm run build`: fiecare pagină are pachetul ei (`React.lazy` în `src/main.tsx`; CSS-ul Leaflet se importă acolo primul, pentru ordinea din cascadă). Producția e doar Vercel (`vercel.json`: build, `scripts/sim-static.mts`, `scripts/vercel-output.mjs`).
- Capturile cu Chrome fără fereastră (`capturi-noi/`): memoria „flow-verificare-capcane”.

## Unde e ce

- `shared/`: regulile (`rules.ts`), lumea (`world.ts`: cele 2 scenarii, NIBIRU și BP, și cele 4 zile; lista `RAW` e generată de `scripts/lume-din-csv.mjs`), harta (`mapReal.ts`, generată de `scripts/harta-osm.mjs`, nu se editează de mână), aleile (`paths.ts`), senzorii, estimatorul, prognoza, harta demo-ului live (`fixture.ts`: cele 14 zone, vibe-urile, traseele).
- `server/`: simularea pe zile (`daysim.ts`: `createDay` pe pași, `runDay`, `runAll`; `DEFAULT_CONFIG` = FINAL+F, `KIT_CONFIG` doar pentru vectori); demo-ul live pe același motor (`liveDay.ts`: starea, jurnalul acțiunilor, vederile), rutele (`live.ts`), starea în Redis și ceasul (`liveCloud.ts`, intrarea Vercel `liveVercel.ts`); AI-ul (`ai.ts`); lucrul local (`dev.ts`, cu `simWorker.ts` și `simCache.ts`).
- `src/`: `participant/` (`/p`), `ops/` (`/live`), `Hud.tsx` și `sim/` (HUD-ul), `components/`, `map/`, `styles/` (`tokens.css`, `app.css`, `participant.css`).
- Harta 3D/AR: `src/vision/` e FLOW Vision, modulul colegului (modificările marcate `// FLOW:`), cu resursele în `public/flow-vision/`. Comutatorul 2D/3D/AR e în `src/components/MapSwitch.tsx`, pagina din QR în `src/VisionPage.tsx` (`/vision`), iar convertorul datelor în `shared/vision.ts`.
- `date/vectori/`: vectorii de verificare, citiți de teste prin `server/vectori-zile.ts` (acolo stau și `KIT_SCENARIOS`: festivalul plus zilele promenada, rock și headliner, scoase din aplicație, păstrate doar pentru vectori). Datele hărții și ale lumii: `scripts/data/`.

## Capcane tehnice

- Fișierele cu diacritice sau „…” se scriu cu unealta de scriere, niciodată prin PowerShell (codarea).
- Textul cu backtick-uri nu se pune niciodată între ghilimele duble într-o comandă bash: bash îl execută (așa a pornit o publicare nedorită pe Vercel). Notele se editează cu unealta de editare.
- Simularea pe zile e deterministă și verificată la cifră față de vectori (cu `KIT_CONFIG` și `KIT_SCENARIOS`). O schimbare în `shared/` (lume, reguli, prognoză, senzori, estimator) sau în `server/daysim.ts` poate strica testele cu vectori; e voie, dar se spune.
- Demo-ul live = ziua „cu FLOW” din HUD: până la ora preluării decide regula automată, apoi operatorul. Acțiunile intră în jurnal cu pasul lor, cu valorile hotărâte (zona, omul, locul), iar `view()` nu are voie să schimbe nimic: altfel refacerea din jurnal pe Vercel nu mai dă aceeași zi (`daysim-live.test.ts` verifică).
- Harta 3D (Vision) primește cifre doar prin `shared/vision.ts`, din motorul nostru.
  - Replay-ul și fluxurile din pachetul lui Vision nu se copiază: au aceeași sămânță (2027), deci ar trece verificarea și s-ar desena peste cifrele noastre.
  - Estimarea nu se amestecă cu adevărul: în modul estimare, A = B = ce vede FLOW, fără fluxuri.
- `REALISM` și `STYLES` (în `shared/world.ts`) rămân constante; celelalte combinații se testează cu `vi.mock`, în `daysim-m.test.ts` și `daysim-r.test.ts`. Un fișier de test nu se importă din altul; ajutoarele comune sunt în `server/vectori-zile.ts`.
- Harta are două scări: 0,5 m pe unitate în simularea pe zile și în telefonul din HUD; 0,503 în demo-ul live și pe `/p`. Nu se unifică.
- Clasele CSS sunt globale: stilurile de pe `/p` nu au voie să repete nume din HUD sau de la operator.
- La mărimea textului se scriu `font-size` și `font-weight`, nu prescurtarea `font` (resetează înălțimea rândului).
