---
version: 1
slug: "src-hud-tsx"
primary_target: "src/Hud.tsx"
related_targets: ["src/ops/OpsDashboard.tsx","src/participant/ParticipantApp.tsx"]
---

# FLOW: interfața comună (HUD, /live, /p, /vision)

- **Scope:** toate ecranele publicate: HUD-ul (`/`, `/ops`, `/user`, `/metoda`), operatorul live (`/live`), telefonul (`/p`), harta 3D (`/vision`).
- **Mode:** Operate.
- **Audience:** întâi juriul, la demo (vede aplicația prima dată, câteva minute); apoi operatorul și vizitatorul cu telefonul.
- **Job:** să se înțeleagă fără explicații ce e FLOW, ce se schimbă cu el și ce face fiecare ecran.
- **Constraints:** nicio funcție nu dispare; „SIMULAT” pe orice cifră; culorile de stare doar pentru stare; planul alertei doar la operator; nimic în `server/`, `shared/`, `src/vision/`.
- **Open decisions:** cum stau barele proprii ale hărții 3D în cadrul nou (acum: 3D/AR se deschid pe tot ecranul).

## Direction contract

- **THESIS:** Harta stațiunii e fundalul fiecărui ecran, iar tot ce se citește sau se apasă plutește peste ea ca sticlă. Refuză panoul de control gri, cu carduri opace pe negru și un singur accent.
- **OWN-WORLD:** fundal mov-închis `#0b0612`, luminat de magenta `#e6379f` și mov `#8e2388` de pe harta oficială NIBIRU; sticlă `rgba(27,15,40,.68)` cu estompare și contur deschis subțire; roz `#ffa0d1` doar pentru acțiunea principală, albastru FLOW `#bce7ff` doar pentru ce e selectat; verde, galben, roșu doar pentru stare; Geist pentru text și cifre, Barlow Condensed cu majuscule doar pentru titlul paginii și ceas.
- **STORY:** juriul vede aceeași seară fără FLOW și cu FLOW, înțelege că operatorul aprobă fiecare mesaj și deschide pe telefonul lui ce primește un vizitator.
- **FIRST VIEWPORT:** harta pe tot ecranul; sus o bară de sticlă cu patru secțiuni (Comparație, Operator, Telefon, Metodă) și „SIMULAT”; la Operator: zonele într-o șină la stânga, decizia de luat la dreapta, cu butonul roz, iar jos ceasul și taburile.
- **FORM:** seed: none (pinned) — „o combinatie misto dintre cele doua mearga intr o zona oarecum de glassmorphism si sa se foloseasca mai mult de culorile nibiru pentru tot ui si sa fie aplicat peste tot”; Operator „Varianta A” (panouri peste hartă), aleasă din machete pe 13 decembrie 2026.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
