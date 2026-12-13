# FLOW: ce urmează

Hotărâte de utilizator (12 decembrie 2026), fără ordine stabilită:

- Harta 3D/AR (FLOW Vision), publicată: de încercat pe un telefon real QR-ul → `/vision` și AR-ul (planșa din `/flow-vision/markers/`).
- Demo-ul live pe Vercel, de verificat cu cheia de operator (`/live?key=…`): Start, pașii, telefonul, harta 3D. După probe, `DEL flow:live`.
- Interfața nouă, cu skill-ul impeccable. Cerută pe 13 decembrie: sticlă peste hartă (ca în harta 3D), mai mult din culorile NIBIRU, aceeași peste tot, și o reorganizare pe înțelesul juriului (navigarea și textele se pot schimba, funcțiile rămân).
  - Machetele sunt în `.impeccable/mocks/` (`FLOW-machete.html`; se refac cu `build.mjs`, din `/api/sim/run` salvat ca JSON). Local, în afara gitului.
  - Aprobat pe 13 decembrie: Operator **varianta A** (harta pe tot ecranul, panouri de sticlă peste ea), fără alte modificări la machete.
  - Reguli de lucru: nimic în `server/`, `shared/`, `src/vision/`; clasele noi au prefix `fx-`, CSS-ul machetei nu se copiază; `backdrop-filter` doar pe bare, șine și foi fixe, cu rezervă opacă; typecheck și o privire în browser după fiecare etapă; fără commit sau push nerugate.
  - Făcut local, necomis (13 decembrie): fundația de culori și sticlă; bara cu patru secțiuni, seara și „Fără FLOW / Cu FLOW”; bara de timp; Comparație (`/`), Operator în reluare (`/ops`, varianta A), Metodă (`/metoda`, plus ruta din `scripts/vercel-output.mjs`); pe `/live` „Reluare / Live”; pe `/p`, foile de peste hartă din sticlă. Verificat: typecheck, `npm test` 52/52, `test:vision` 145/145, `vite build`; capturi la 1440, 900 și 375 px; 3D din Operator.
  - Hotărât pe 13 decembrie (varianta mică): `/live` și `/p` își păstrează structura testată, primesc doar stilul. Amânate, doar la cerere: `/live` pe cadrul Operatorului, „Acum” pe telefon, „concluzia întâi” în cardurile din Metodă.
  - Rămas: o privire la 1280 și 1920 px; harta 3D recolorată din gazdă (scrisă, arată ca înainte); la final, dacă interfața rămâne așa: revizia skill-ului (`impeccable-finish-reviewer`) și `DESIGN.md`; înainte de publicare, pașii din `vercel.json` și `/metoda` pe Vercel.
  - Neverificabil aici: sticla pe un telefon real.
- Videoul de prezentare (deciziile și locul proiectului: memoria „flow-video-prezentare”).

Renunțate: pașii din kit (prezentarea 14 B, Remotion etapa 13, `RAPORT-FIDELITATE.md`) și tunelul (demo-ul merge pe Vercel, cu baza de date).
