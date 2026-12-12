# FLOW: starea

Copiată la 12 decembrie 2026 din nota de stare de la 17:08. Nimic nu a fost reverificat la copiere.

## Ce merge

- Etapele 1–12 din 16 sunt gata și verificate: demo-ul live (`/live`, `/p`), harta reală, simularea pe zile, HUD-ul (`/`, `/ops`, `/user`). Bifele capturilor: arhiva, `capturi-noi/VERIFICARE.md`.
- Din etapa 14: build-ul (`npm run build`), producția (`npm start`), tunelul (`npm run tunel`, verificat prin linkul public), varianta pentru Vercel. Firul simulării merge și în producție.
- Demo-ul live merge și pe Vercel (abatere voită, cerută de utilizator la 12 decembrie): starea în Redis (Upstash), QR-ul fix `{adresa}/p`. Verificat cap-coadă pe adresa de probă (preview).
- `npm run test:all`: 110 teste trec (12 decembrie, 17:51). `npm run typecheck`: curat.
- Etapa 2 a optimizării (12 decembrie, după 17:20): cache-ul rulării de la pornire, pachetele JS pe pagini (fără avertismentul de 500 KB), `.vercelignore` complet, git cu depozit GitHub privat, legat de Vercel (push pe `main` = publicare). `npm run publica` e testat până la adresa de probă, inclusiv.
- Corecțiile de interfață ale demo-ului live (patch-ul 13, abatere voită) sunt comise pe ramura `flow-logic-v3` (12 decembrie, seara). Verificat local: cele 6 teste de regresie, `npm test` (76), `npm run typecheck`, build-ul de laptop și cel cu `VITE_PAUSE_HIDDEN=1`, fluxul din browser pe o instanță locală (alertă, aprobare, respingere, dublu clic, Reset).

## Deschis

- Adresa principală https://flow-nibiru.vercel.app are etapa 2, publicată din GitHub (commitul `a7ed425`, 12 decembrie, 17:38). Verificat: `/`, `/p`, `/live`, `/api/sim` răspund 200, funcția demo-ului live răspunde, paginile se încarcă în browser fără erori.
- Patch-ul 13 și logica v3 nu sunt în producție: adresa principală are încă `a7ed425`.
- Ramura `flow-logic-v3` (12 decembrie, seara; urcată pe GitHub, deci și pe adresa de probă Vercel): logica din laborator în simularea pe zile, plus patch-ul 13 și notele. Regulile 01, 07, 08 și 09 sunt opțiuni oprite implicit; afișările 02, 03 și 04; configurația finală e opțiunea recomandată din Configurare; „zona sub țintă” e retrasă (cerut de utilizator, peste kit). Verificat: `npm run test:all` 156/156 (cele 110 vechi neschimbate), apoi `server/daysim-logica.test.ts` complet, 49/49 (vectorii pe sămânța 2027, exact). Pe adresa de probă se văd doar setările implicite (toate regulile noi oprite).
- Limită cunoscută în demo-ul live: dacă fila participantului stă ascunsă de la Reset până după o nouă aprobare spre aceeași destinație, traseul poate rămâne deschis. Repararea cere o schimbare în server; amânată de utilizator.
- Tunelul nu e încercat cu telefoane reale.
- Nu sunt făcute: prezentarea (14 B), Remotion (etapa 13; folderul `remotion/` nu există), `RAPORT-FIDELITATE.md`.

## De unde continuăm

Modificările pe care le cere utilizatorul în aplicația de acum.
