# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Juriul, la demo (primul):** cineva care vede FLOW prima dată, câteva minute, pe un ecran mare și pe telefonul propriu (intră din QR). Trebuie să înțeleagă fără explicații de la echipă ce e FLOW, ce se schimbă cu el și ce face fiecare ecran.
- **Operatorul stațiunii:** urmărește zonele în `/live`, primește alerte și aprobă sau respinge mesajele și traseele.
- **Vizitatorul cu telefonul:** e în festival, în mers; vrea să știe unde e liber și cum ajunge acolo (`/p`).

## Product Purpose

FLOW e un strat de crowd management pentru stațiunea NIBIRU, Costinești: arată cât de plină e fiecare zonă, anunță din timp când una se umple și trimite oamenii, cu aprobarea unui operator, spre zone mai libere. Reușita la demo: cineva din afară vede diferența dintre aceeași seară fără FLOW și cu FLOW și o poate explica mai departe.

## Positioning

- O singură simulare deterministă (100.000 de oameni) rulează peste tot: HUD-ul, operatorul și telefoanele arată aceleași cifre.
- FLOW decide pe o estimare din senzori, nu pe adevărul modelului, iar diferența dintre ele se vede.
- Nimic nu ajunge la vizitatori fără aprobarea unui om.

## Operating Context

- Prototip de hackathon (HACKSTAGE), în producție pe https://flow-nibiru.vercel.app.
- Demo: HUD-ul pe un ecran mare, operatorul în `/live`, telefoanele juriului pe `/p` (fiecare devine unul dintre cei 100.000 de oameni), harta 3D/AR pe `/vision`.
- Două scenarii, fiecare rulat fără FLOW și cu FLOW: festival și concert pe Promenadă (NIBIRU, 15 iulie 2027) și Beach, Please! ziua 3 (11 iulie 2026).

## Capabilities and Constraints

- 14 zone, cu starea Liber / Aglomerat / Foarte aglomerat (praguri 60% și 85%).
- Operatorul: zone, prognoză, alerte de aprobat, oferte, jurnal, mod urgență. Planul unei alerte ajunge doar la operator.
- Telefonul: starea zonelor pe hartă, drumul pe alei, oferte doar în zone libere, „Găsește un prieten”, urgență.
- Harta: 2D, 3D și AR (FLOW Vision, modulul colegului, în `src/vision/`).
- Orice cifră de aglomerație poartă eticheta „SIMULAT”. Nu se afișează date inventate.
- Culorile de stare (verde, galben, roșu) se folosesc doar pentru stare.
- Harta poartă mențiunea © OpenStreetMap.
- Reorganizarea paginilor și scurtarea textelor sunt permise; nicio funcție nu dispare (hotărât pe 13 decembrie 2026).

## Brand Commitments

- Numele FLOW și NIBIRU; limba interfeței: româna.
- Direcția vizuală cerută pe 13 decembrie 2026: combinația dintre interfața FLOW Vision și cea a aplicației, spre glassmorphism, cu mai mult din culorile NIBIRU, aceeași peste tot (HUD, `/live`, `/p`, `/vision`).
- Fonturile de acum: Geist (text) și Barlow Condensed (titluri).

## Evidence on Hand

- Simularea pe zile și vectorii de verificare (`server/daysim.ts`, `date/vectori/`).
- Harta reală a stațiunii din OpenStreetMap și măsurătorile de pe harta oficială NIBIRU 2026 (`public/flow-vision/data/geo.json`).
- Programul publicat al zilelor.
- Lipsesc și nu se inventează: povestea echipei, fotografii, date reale de aglomerație.

## Product Principles

1. Se înțelege din prima de cineva care nu a mai văzut aplicația.
2. Aceleași cifre peste tot: o singură simulare.
3. „Simulat” se spune de fiecare dată.
4. Un om aprobă; FLOW propune.
5. Estimarea nu se amestecă cu adevărul.

## Accessibility & Inclusion

- Starea unei zone se citește și fără culoare (formă și text).
- Ținta de atingere pe telefon: cel puțin 48 px.
