# FLOW: instrucțiuni permanente

Aplicația FLOW: aglomerația în stațiunea NIBIRU, reconstruită din kitul de reconstrucție. HUD (React + Vite), server Express pe două porturi, demo live pentru telefon, simulare pe zile deterministă.
Starea și sarcinile (importate):
@STATUS.md
@TODO.md

## Eficiență

- Pornește de la starea curentă (STATUS, TODO). Nu reconstrui istoricul și nu relua investigații rezolvate.
- Fiecare sarcină folosește doar fișierele ei: fișierul relevant, secțiunea necesară. Restul proiectului, arhiva și istoricul conversației nu se recitesc.
- Caută doar în `src server shared scripts` (sau mai îngust). Niciodată `ls -R`, `du`, `find` sau grep fără cale la rădăcină: `node_modules` le blochează minute întregi.
- Arhiva se deschide doar când sarcina chiar are nevoie de ea.
- Fără extinderea scopului, refactorizări nesolicitate, documente sau rapoarte nerugate.
- Verificare proporțională cu riscul:
  - schimbare vizuală: `npm run typecheck` și o privire în browser; fără build complet, fără recalcularea simulării;
  - schimbare în `shared/` sau `server/`: doar testul fișierului atins (`npx vitest run <fișier>`), apoi `npm test` dacă schimbarea e mai largă;
  - `npm run test:sim` doar când se schimbă simularea pe zile (`server/daysim.ts`, `shared/` lume, reguli, prognoză, senzori, estimator);
  - un test picat nu se rulează din nou la fel: se citește eroarea, se repară, se rulează o singură dată fișierul acela. După a doua cădere, se raportează;
  - fără teste pentru schimbări de text, stil sau note;
  - build doar pentru producție sau publicare.
- Un singur server, pornit doar dacă e nevoie. Se opresc doar serverele pornite de tine.
- Fără subagenți pentru sarcini simple; înainte de orice subagent se întreabă utilizatorul.
- Capturile și fișierele temporare nu se acumulează: se șterg după verificare. Setul bifat din arhivă se atinge doar la cerere.
- Fără operațiuni redundante: o comandă, o citire sau o verificare deja făcută nu se repetă. O comandă eșuată nu se repetă fără diagnostic. Timeout-uri rezonabile. Blocaj fără progres de 5 minute: se raportează.
- La final, pe scurt: ce s-a făcut, ce s-a verificat și ce nu. Apoi oprește-te.
- Fidelitatea „ca la carte” față de kit contează la pașii care țin de kit; în rest primează eficiența.

## Memoria activă

- `CLAUDE.md`: doar reguli permanente. `STATUS.md`: starea (≤ 50 de rânduri). `TODO.md`: sarcinile rămase, în ordine (≤ 50 de rânduri).
- La finalul unei sarcini se actualizează doar starea la care s-a ajuns: STATUS (dacă s-a schimbat), TODO (dacă e nevoie). Informația depășită se înlocuiește; sarcinile terminate se șterg. Fără jurnal, fără dubluri.
- În proiect nu se lasă nimic în plus după o sarcină: fără fișiere noi de note, rapoarte, capturi, loguri sau scripturi de o singură folosință. Temporarele stau în scratchpad.

## Cum vrea utilizatorul să se lucreze

- Răspunsuri în română. Când cere doar răspunsuri, nu se execută nimic.
- Commit și push doar la cerere. Depozitul: GitHub privat `raresdumitru05-bit/flow-nibiru`. **Un push pe `main` publică automat în producție pe Vercel.**
- Nu se descarcă nimic și nu se adaugă dependențe fără acord.
- Au nevoie de acordul lui: cheia `ANTHROPIC_API_KEY` (o pune el în `.env`), `cloudflared`, publicarea pe Vercel, browserul Remotion.
- Nu se deschid foldere din afara proiectului, cu excepția arhivei. Fișierele cu secrete (`.env`, `.env.local`) nu se ating.

## Arhiva: `C:\Users\LOQ\Desktop\FLOW-arhiva\` (în afara proiectului)

- `FLOW-rebuild-kit-copie/` (kitul), `NOTE-ISTORIC.md` (istoria, presupunerile 1–64, abaterile voite, întrebările deschise), `capturi-noi/` (capturile, `VERIFICARE.md`, `masuratori/`), `AGENTS.md` (copie veche a notei, etapa 11), `instructiuni-originale/` (CLAUDE.md și memoria dinainte de 12 decembrie 2026, 17:12).
- Aplicația și testele nu depind de arhivă: vectorii sunt în `date/vectori/`, datele hărții și ale lumii în `scripts/data/`.
- **Anunță utilizatorul înainte de orice pas care are nevoie de kit**: prezentarea (14 B, `vizual/prezentare/`), Remotion (14 A, etapa 13), `RAPORT-FIDELITATE.md` (cele cinci părți din `PROMPT-RECONSTRUCTIE.md`), orice text, valoare sau regulă din kit care nu e deja în cod.
- Orice modificare care iese din kit se trece într-un rând în `NOTE-ISTORIC.md` din arhivă, la „Abateri voite” (se citește doar secțiunea aceea).

## Comenzi

- `npm run dev`: HUD-ul pe http://localhost:3000, demo-ul live pe http://localhost:4000 (`/live` operatorul, `/p` telefonul).
  - La pornire, serverul ia rularea implicită din `.cache/sim.json` dacă setările, `shared/` și `server/daysim.ts` nu s-au schimbat (`server/simCache.ts`). Altfel o calculează pe un fir separat (~95 s; prima rulare după ~20 s) și o salvează. Recalculare forțată: se șterge `.cache/`.
  - După schimbări în `server/` sau `shared/` se repornește.
- Browserul din aplicație: `preview_start` „flow”. `.claude/launch.json` mai are flow-alt (3100/4100), remotion, flow-public (tunelul), flow-prod (`npm start`). Doar una dintre flow, flow-prod și flow-public merge o dată (aceleași porturi).
- Teste (măsurate la 12 decembrie 2026): `npm test` = cele rapide (76 de teste, ~3 s, fără `server/daysim*`); `npm run test:sim` = simularea pe zile față de vectori (34 de teste, ~2,5 min); `npm run test:all` = toate (110 teste, ~2 min 45 s). Toate se opresc la primul eșec (`--bail=1`). `npm run typecheck`: tsc fără emitere; `scripts/` nu e inclus.
  - `scripts/sensibilitate.ts` se verifică cu `npx tsc --ignoreConfig --noEmit --strict --target ES2022 --module ESNext --moduleResolution Bundler --skipLibCheck --types node scripts/sensibilitate.ts` și se rulează cu `npx tsx scripts/sensibilitate.ts` (~5 min).
- `npm run build`: fiecare pagină are pachetul ei (`React.lazy` în `src/main.tsx`; CSS-ul Leaflet se importă acolo primul, pentru ordinea din cascadă). `npm start`: producția, pe 3000 și 4000.
- `npm run tunel`: build, apoi `tools/cloudflared/cloudflared.exe` (nu se publică) și producția cu linkul public în QR.
  - Linkul (`https://….trycloudflare.com/p`) apare în consolă și se schimbă la fiecare pornire. Prin el se văd doar `/live` și `/p`.
  - Pornit fără `OPS_KEY` (alegerea utilizatorului): operatorul e deschis oricui are linkul.
- Capturile: uneltele din `capturi-noi/` (`chrome.mjs`, `masoara.mjs`, `scenariu-live.mjs`, `scenariu-15d.mjs`, `scenariu-hud.mjs`), cu Chrome-ul instalat, fără fereastră: 1440 × 900 la 1× și 375 × 812 la 2×. Scenariile scriu PNG-urile și `masuratori/` în `capturi-noi/`.
  - `scenariu-live.mjs` cu filtru sare și peste așteptările capturilor nenumite: p-09 și p-10 se refac împreună cu live-op-02 și live-op-03.
  - `scenariu-hud.mjs` așteaptă singur sfârșitul rulărilor.

## Publicarea pe Vercel (doar la cererea utilizatorului)

- Proiectul „flow-nibiru”, legat în `.vercel/`; Vercel CLI conectat la contul utilizatorului. Comanda de build e în `vercel.json` (se citește de acolo); ultimul ei pas scrie `.vercel/output` (Build Output API: paginile, funcția `api/live` într-un singur fișier, rutele).
- Vercel e legat de GitHub (ramura de producție `main`, legată de utilizator). Procedura: commit și push pe `main`; Vercel construiește (~3 min), apoi se verifică https://flow-nibiru.vercel.app (`/`, `/p`, `/live`, `/api/sim` răspund 200) și se dă linkul. Celelalte ramuri primesc adrese de probă.
  - Fără build local și fără modificări în surse pentru o simplă publicare.
  - „Redeploy” din panou reconstruiește sursa acelei publicări, nu ce e pe GitHub.
  - `npm run publica` (`scripts/publica.mjs`) publică din CLI, fără git: adresa de probă, verificarea cu `vercel curl`, apoi producția (~6 min).
- O singură adresă: `/` HUD-ul, `/live` operatorul, `/p` telefonul, `/api/sim*` fișierele calculate la build, restul `/api/*` funcția (Frankfurt, fra1).
- Starea demo-ului: Redis Upstash (Frankfurt), prin Vercel Marketplace, variabilele `KV_REST_API_URL` și `KV_REST_API_TOKEN`.
  - Proba și principala folosesc **aceeași** cheie, `flow:live`. După probe se șterge (`DEL flow:live`), ca demo-ul să pornească fără participanți de test.
  - Starea expiră după 12 ore fără nicio schimbare.
- `OPS_KEY` e în Vercel (Production, Preview), tip „Config”, se citește în panou; operatorul intră cu `/live?key=…`. Fără `ANTHROPIC_API_KEY` pe Vercel: AI-ul rămâne pe reguli.
- Limite gratuite (12 decembrie 2026): Vercel Hobby 1 milion de apeluri de funcție pe lună, Upstash 500.000 de comenzi pe lună. O filă de operator vizibilă face ~2 cereri pe secundă, chiar înainte de start; pe Vercel, filele ascunse nu cer nimic.

## Unde e ce

- `shared/`: regulile (`rules.ts`), lumea (`world.ts`; lista `RAW` e generată de `scripts/lume-din-csv.mjs`), harta (`mapReal.ts`, generată de `scripts/harta-osm.mjs`, nu se editează de mână), aleile (`paths.ts`), senzorii, estimatorul, prognoza, scenariul demo-ului live (`fixture.ts`).
- `server/`: Express pe două porturi (`index.ts`); demo-ul live: regulile (`sim.ts`), rutele comune laptop / Vercel (`live.ts`), varianta Vercel cu Redis (`liveCloud.ts`, intrarea `liveVercel.ts`); AI-ul (`ai.ts`); simularea pe zile (`daysim.ts`, rulată de `simWorker.ts`).
- `src/`: `participant/` (`/p`), `ops/` (`/live`), `Hud.tsx` și `sim/` (HUD-ul), `components/`, `map/`, `styles/` (`tokens.css`, `app.css`, `participant.css`).
- `date/vectori/`: vectorii de verificare, citiți de teste prin `server/vectori-zile.ts`.

## Capcane tehnice

- Fișierele cu diacritice sau „…” se scriu cu unealta de scriere, niciodată prin PowerShell (codarea).
- Textul cu backtick-uri nu se pune niciodată între ghilimele duble într-o comandă bash: bash îl execută (așa a pornit o publicare nedorită pe Vercel). Notele se editează cu unealta de editare.
- Simularea pe zile e deterministă și verificată la cifră față de vectori. O schimbare în `shared/` (lume, reguli, prognoză, senzori, estimator) sau în `server/daysim.ts` poate strica testele cu vectori; e voie, dar se spune și se trece la „Abateri voite”.
- `REALISM` și `STYLES` (în `shared/world.ts`) rămân constante; celelalte combinații se testează cu `vi.mock`, în `daysim-m.test.ts` și `daysim-r.test.ts`. Un fișier de test nu se importă din altul; ajutoarele comune sunt în `server/vectori-zile.ts`.
- Harta are două scări: 0,5 m pe unitate în simularea pe zile și în telefonul din HUD; 0,503 în demo-ul live și pe `/p`. Nu se unifică.
- Clasele CSS sunt globale: stilurile de pe `/p` nu au voie să repete nume din HUD sau de la operator.
- La mărimea textului se scriu `font-size` și `font-weight`, nu prescurtarea `font` (resetează înălțimea rândului).
- Vercel:
  - `vercel build` nu merge pe acest Windows (EPERM la legăturile simbolice). Pașii comenzii de build se rulează pe rând; `.vercel/output` iese la fel.
  - Pașii aceia lasă în `dist/` build-ul cu pauză (`VITE_PAUSE_HIDDEN`). După ei se rulează `npm run build`, ca `npm start` și tunelul să servească iar varianta de laptop.
  - În Chrome-ul fără fereastră al capturilor, a doua pagină deschisă o face „ascunsă” pe prima; de aceea pauza există doar în build-ul Vercel.
  - În Git Bash, `vercel curl /cale` cere `MSYS_NO_PATHCONV=1`, altfel `/p` devine `C:/Program Files/Git/p`.
  - Pe Vercel, pașii demo-ului se recuperează la fiecare cerere după timpul scurs; fără nicio pagină deschisă, starea stă pe loc.
