# FLOW: starea

13 decembrie 2026. În producție: `423c409` (harta 3D/AR, FLOW Vision). Comis, nepublicat: skill-ul impeccable (`5b819d1`). Necomise: interfața nouă (în lucru, vezi `TODO.md`), `PRODUCT.md`, `.impeccable/surfaces/` și notele.

## Producția

- https://flow-nibiru.vercel.app, commitul `423c409`. Se schimbă doar la commit + push pe `main`, la cerere.
- Verificat după publicare (13 decembrie):
  - răspund 200: `/`, `/p`, `/live`, `/vision`, `/api/sim`, `/api/sim/run`, `/api/sim/mobility/1`, `/api/vision` (`idle`, fără alerte), `/flow-vision/*`;
  - `/api/ops/vision` dă 401 fără cheie;
  - `/vision?day=1` în browser: 3D-ul cu cifrele zilei, fără erori sau fișiere lipsă.
- Neverificat pe Vercel: demo-ul live cu Redis (cere cheia de operator).

## Harta 3D/AR: FLOW Vision

- **Modulul colegului** (SebiJmk/flow-vision 0.10.0, three.js) e în `src/vision/`, iar resursele lui în `public/flow-vision/`. Modificările sunt marcate `// FLOW:`, ca să se poată reaplica pe o versiune nouă. Dependențe noi, cu acordul tău: three și @types/three 0.187.0, qrcode-generator 2.0.4.
- **Comutatorul 2D / 3D / AR** (`src/components/MapSwitch.tsx`) e peste toate cele 6 hărți; 2D rămâne implicit.
  - HUD Simulare: adevărul zilei (A/B, fluxuri, comparație, prezentare).
  - HUD Operator și telefonul din HUD: estimarea FLOW, fără A/B, fluxuri sau „Impact”.
  - `/live` și `/p`: ziua live, din `/api/vision` (alertele doar pe `/api/ops/vision`, cu cheia); `/p` fără QR.
  - „Tu ești aici”, traseul, prietenul și punctele de ajutor rămân doar în 2D. Un container sub 760 px pe ecran lat deschide 3D-ul pe tot ecranul.
- **`/vision`** (deschisă din QR): `?day=k` (cu `est=1`, estimarea) sau `?live=1`.
- **Datele** vin doar din `shared/vision.ts`:
  - motorul numără fluxurile pe pas (`od`), fără să atingă zarul; `/api/sim/run` pleacă fără `od`;
  - fluxurile se iau din `/api/sim/mobility/:k` (pe Vercel, `dist/sim/mobility-k.json`);
  - ziua live: `State.seen`, din `seenSeries()` al motorului.
- Replay-ul și fluxurile lui Vision nu s-au copiat (altă simulare, cu aceeași sămânță 2027). Momentul prezentării se calculează din date (`busiestMoment`). Kitul de documentație rămâne reper; din el nu s-a importat nimic.
- **Verificat:**
  - teste: typecheck curat; tsc pe `scripts/sim-static.mts`; `npm test` 52/52; `test:sim` 93/93 (vectorii la cifră, refacerea din jurnal); `test:vision` 145/145;
  - în browser: Simulare (14 zone 2D = 3D, A/B, fluxurile); Operator în zilele 1 și 2 (estimarea, A în ziua fără FLOW); telefonul din HUD (tot ecranul, fără alertă); `/live` după Start (3D = `/api/vision`, la două momente); `/vision?day=1` și `?day=0&est=1`; `/p` la 375 px.
- **Neverificat:**
  - AR pe un telefon real și performanța pe telefoane slabe;
  - linkul din QR, scanat cu telefonul;
  - `/p` Info.

## O singură simulare

- Motorul: `createDay` (pe pași) în `server/daysim.ts`; pe el rulează HUD-ul, operatorul, telefoanele și harta 3D. `DEFAULT_CONFIG` = FINAL+F peste tot; `KIT_CONFIG` doar pentru vectori.
- Cele 4 zile: NIBIRU (15 iulie) și Beach, Please! (ziua 3, 11 iulie 2026), fiecare cu și fără FLOW.
- Ipotezele BP (în `shared/world.ts`): Main Stage → Arena, Essence → Central Stage, scena DJ → Berăria; atracțiile × 0,4; sosirea +90 min, durata × 1,4. Vârful: 23:15, 89.475 de oameni.
- Demo-ul live (`server/liveDay.ts`): preluarea implicit la 21:00 (până atunci, regula automată); un pas la 5 s, doar cât e deschis operatorul; fiecare telefon e un om din cei 100.000; starea stă în Redis ca jurnal de acțiuni.

## Limite cunoscute

- Alertele de după 21:00 sunt multe: ~13 la NIBIRU, ~23 la BP. Un mod „aprobă automat” ar fi o sarcină nouă.
- Densitatea afișată se oprește la 110% (`FULL_AT`). O ating: la BP fără FLOW, Arena, Central Stage, Berăria și Food & Fashion; la NIBIRU, chiar cu FLOW, Food & Fashion.
- Central Stage la NIBIRU e goală până la Irina Rimes: scenele atrag doar cu eveniment.
- Harta 3D, pe un GPU slab, coboară singură calitatea (mesajul „Calitatea automată a coborât”).
