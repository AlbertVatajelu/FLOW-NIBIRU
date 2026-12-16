# FLOW

FLOW ajută organizatorii unui festival să vadă aglomerația înainte să devină o problemă și să trimită oamenii spre zone cu loc. Prototip al echipei **Backstage Agents**, pentru HACKSTAGE 2026.

**Aplicația:** https://flow-nibiru.vercel.app

| Adresa | Pentru cine |
|---|---|
| `/` | HUD-ul: simularea a două zile de festival, cu și fără FLOW |
| `/live` | operatorul: aprobă sau respinge alertele (cere cheia de operator) |
| `/p` | participantul: harta, alternativa, ofertele, prietenul, ajutorul |

Toate datele despre aglomerație, vânzări și senzori sunt **simulate**. Nu sunt date NIBIRU, iar capacitățile și pragurile sunt ipoteze.

## Pornirea locală

```
npm ci
npm run dev      # http://localhost:3000, fără baza din producție
npm test
npm run test:sim
```

Variabilele opționale sunt în `.env.example`. Fără `ANTHROPIC_API_KEY`, textele alertelor vin din reguli.

## Cum e construit

React și Vite în față, Express pe Vercel în spate, starea demo-ului live în Redis (Upstash). Simularea are 100.000 de oameni, pași de 5 minute și e deterministă: aceeași sămânță dă aceeași zi. Regulile calculează alertele, pragurile și planul, iar un om aprobă fiecare mesaj.

## Uneltele AI

- **Claude** (Claude Code): scrierea codului împreună cu echipa, teste, analiză și verificare. În aplicație, modelul Claude poate formula rezumatul unei alerte și explicația recomandării; nu decide praguri, planuri sau ce se trimite.
- **Codex**: lucru la research și la pitch, plus verificarea critică a simulării și a rezultatelor.
- **Perplexity**: documentare.

## Surse

Harta: © OpenStreetMap contributors, ODbL 1.0. Programul și locurile: informații publice ale evenimentelor. Biblioteci: vezi `package.json`.

Built by team Backstage Agents at HACKSTAGE 2026; 
original repo: [raresdumitru05-bit/flow-nibiru](https://github.com/raresdumitru05-bit/flow-nibiru)
