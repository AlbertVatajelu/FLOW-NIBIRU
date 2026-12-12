# FLOW: starea

12 decembrie 2026, ~23:55. Unificarea e publicată (commitul `8ec60b2`).

## Producția

- https://flow-nibiru.vercel.app, commitul `8ec60b2`: unificarea. Se schimbă doar la commit + push pe `main`, la cerere.
- Verificat după publicare:
  - `/`, `/p`, `/live` și `/api/sim` răspund 200, iar `/api/sim/run` are cele 4 zile;
  - funcția se încarcă: răspunde 400 fără participant și 401 fără cheia de operator.
- Neverificat pe Vercel: demo-ul live cu Redis (Start, pașii, telefonul), pentru că cere cheia de operator. Redis-ul n-a fost atins: starea veche din `flow:live` se înlocuiește singură la prima cerere.

## Local, necomis (13 decembrie)

- **Selectoarele de zi și oră de pe `/live`** au stilul din HUD.
- **„Găsește un prieten” pe `/p`** (înlocuiește „Ne întâlnim?”; telefonul din HUD păstrează varianta demonstrativă):
  - merge doar cu partajarea locației pornită (opt-in) la amândoi; locația e poziția omului din simulare;
  - legarea se face cu un cod de 4 caractere;
  - prietenul se vede pe hartă (inelul auriu), doar ca zonă și minute, fără identitatea lui;
  - locul de întâlnire se dă automat (zone diferite, peste 3 min de mers) sau la „Ne-am pierdut”: o zonă liberă, cu cel mai scurt drum maxim; același loc pe ambele telefoane;
  - „Am ajuns” îl mută pe fiecare prin motor;
  - oprirea partajării desparte perechea.
  - Codul: `server/liveDay.ts` (secțiunea „Găsește un prieten”), rutele `/api/share`, `/api/friend`, `/api/lost`, `src/participant/Friend.tsx`.
- Verificat: typecheck; `npm test` 52/52; `daysim-live.test.ts` 8/8, cu testul nou; în browser cu două telefoane: legarea, „Ne-am pierdut”, același loc la amândoi, „V-ați găsit”.
- Neverificat: `npm run test:sim` complet (motorul nu s-a schimbat).

## O singură simulare

- **Motorul.** `createDay` (pe pași) în `server/daysim.ts`. Pe el rulează HUD-ul, operatorul și telefoanele.
- **Configurația.** `DEFAULT_CONFIG` = FINAL+F peste tot. `KIT_CONFIG` (regulile de laborator oprite) rămâne doar pentru vectori.
- **Cele 4 zile:**
  - NIBIRU (15 iulie, ca înainte), cu și fără FLOW;
  - Beach, Please! (ziua 3, 11 iulie 2026, programul public), cu și fără FLOW.
- **Ipotezele BP** (marcate în `shared/world.ts`):
  - Main Stage → Arena, Essence → Central Stage, scena DJ → Berăria;
  - atracțiile sunt × 0,4, ca porțile să nu se blocheze;
  - sosirea e cu +90 min, iar durata × 1,4.
  - Cu aceste valori, vârful de public cade la 23:15 (89.475 de oameni), iar Arena e plină până la Future.
- **Demo-ul live** (`server/liveDay.ts`):
  - Operatorul alege ziua și ora preluării (implicit 21:00). Până acolo decide regula automată, de acolo aprobă sau respinge el fiecare alertă.
  - Ceasul face un pas de 5 min la 5 s, doar cât e deschis operatorul.
  - Fiecare telefon e un om din cei 100.000. Recomandarea vine din planul aprobat, iar „Am ajuns” îl mută prin motor.
  - Rezultatele compară vârfurile cu aceeași zi fără FLOW.
  - Starea stă în Redis ca jurnal de acțiuni; motorul se reface din jurnal.
- **Varianta de laptop a dispărut:**
  - nu mai există `server/index.ts`, cele două porturi, `npm start`, tunelul sau butonul „Rulează”;
  - `npm run dev` = `server/dev.ts`, un singur port, cu Redis în memorie.
- **Ultima verificare (12 decembrie, ~23:45):**
  - `npm run typecheck` curat; `npm test` 52/52; `npm run test:sim` 89/89 (vectorii la cifră; ziua live fără om și cu aprobare după un pas = ziua cu FLOW din HUD);
  - după ultimele schimbări din `liveDay.ts`: `daysim-live.test.ts` 7/7 și `liveCloud.test.ts` 7/7; scripturile din `scripts/` trec la tsc;
  - în browser și pe API:
    - 4 zile în HUD;
    - `/live` după Start la 21:00 arată, la om, aceleași cifre pe zone ca ziua 2 din HUD la 20:55;
    - aprobarea merge;
    - telefonul a primit omul, recomandarea și „Am ajuns”;
    - un cod de ofertă a fost revendicat și scanat, iar omul s-a mutat la stand;
    - rezultatele apar.

## Limite cunoscute

- **Alertele.** De la 21:00 sunt multe: ~13 la NIBIRU și ~23 la BP, adică una la câteva zeci de secunde reale. Un mod „aprobă automat” ar fi o sarcină nouă.
- **Zona 110%.** Densitatea afișată are plafonul 110%, care vine din modelul de intrare (`FULL_AT`).
  - BP fără FLOW: îl ating Arena, Central Stage, Berăria și Food Corner și Fashion Street.
  - NIBIRU, chiar cu FLOW: îl atinge Food Corner și Fashion Street.
- **Central Stage la NIBIRU** e goală până la Irina Rimes: scenele atrag doar cu eveniment.
- **Ce s-a scos:**
  - vectorii vechiului demo live, din `shared/vectori.test.ts`;
  - traseele „spre Zona Partenerilor” cu ocolirea mulțimii, din `shared/harta.test.ts`.
