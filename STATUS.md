# FLOW: starea

Copiată la 12 decembrie 2026 din nota de stare de la 17:08. Nimic nu a fost reverificat la copiere.

## Ce merge

- Etapele 1–12 din 16 sunt gata și verificate: demo-ul live (`/live`, `/p`), harta reală, simularea pe zile, HUD-ul (`/`, `/ops`, `/user`). Bifele capturilor: arhiva, `capturi-noi/VERIFICARE.md`.
- Din etapa 14: build-ul (`npm run build`), producția (`npm start`), tunelul (`npm run tunel`, verificat prin linkul public), varianta pentru Vercel. Firul simulării merge și în producție.
- Demo-ul live merge și pe Vercel (abatere voită, cerută de utilizator la 12 decembrie): starea în Redis (Upstash), QR-ul fix `{adresa}/p`. Verificat cap-coadă pe adresa de probă (preview).
- `npm test`: 108 teste trec (91 + 17 pentru demo-ul live pe Vercel), plus 2 noi pentru cache-ul simulării. `npm run typecheck`: curat.
- Etapa 2 a optimizării (12 decembrie, după 17:20): cache-ul rulării de la pornire, pachetele JS pe pagini (fără avertismentul de 500 KB), `.vercelignore` complet, git cu depozit GitHub privat, legat de Vercel (push pe `main` = publicare). `npm run publica` e testat până la adresa de probă, inclusiv.

## Deschis

- Adresa principală https://flow-nibiru.vercel.app avea, la nota din 17:08, încă varianta veche (doar HUD-ul): republicarea așteaptă cererea utilizatorului. Nereverificat după aceea.
- Tunelul nu e încercat cu telefoane reale.
- Nu sunt făcute: prezentarea (14 B), Remotion (etapa 13; folderul `remotion/` nu există), `RAPORT-FIDELITATE.md`.

## De unde continuăm

Modificările pe care le cere utilizatorul în aplicația de acum.
