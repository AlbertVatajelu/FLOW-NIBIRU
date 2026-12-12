# Vectori de verificare: funcțiile mici (ieșiri exacte)

## rnd(seed, agent, k)

| seed | agent | k | rezultat |
|---|---|---|---|
| 2027 | 0 | 0 | 0.34234004211612046 |
| 2027 | 0 | 1 | 0.04394080163910985 |
| 2027 | 1 | 0 | 0.06108351703733206 |
| 2027 | 99999 | 1000000 | 0.8451904393732548 |
| 2027 | 5 | 1000040 | 0.13941417168825865 |
| 2028 | 0 | 0 | 0.274441652931273 |
| 1999723 | 30 | 500000 | 0.8174485710915178 |
| 22958 | 3 | 17 | 0.1211397594306618 |
| 7 | 0 | 0 | 0.686176230898127 |
| 1 | 123456 | 4000000 | 0.07181288814172149 |

## Reguli

statusOf: 0→liber, 59.99→liber, 60→aglomerat, 84.99→aglomerat, 85→foarte, 100→foarte
fruinOf: 0.2→A, 0.31→B, 0.5→C, 1→D, 1.5→E, 2.17→F, 4→F
forecast10: [62,64,66]→86, [98,99,100]→100, [50]→50, [70,60,50]→0, []→0
trendOf: [50,50,51]→up, [50,50,51]→up, [50,51,51.9]→up, [50,50,49]→down
approx: 7.4→7, 99.5→100, 123→120, 1234→1.200, 12345→12.300, 101→100, 404→400
planRedirect({"now":9000,"forecast":8000}) → {"move":501,"notify":2004,"capped":null,"split":[{"id":"a","share":0.5},{"id":"b","share":0.3333333333333333},{"id":"c","share":0.16666666666666666}]} → „~500 de redirecționat → sugestie trimisă la ~2.000, împărțită: a 50%, b 33%, c 17%.”
planRedirect({"now":9000,"forecast":9000}) → {"move":501,"notify":2004,"capped":null,"split":[{"id":"a","share":0.5},{"id":"b","share":0.3333333333333333},{"id":"c","share":0.16666666666666666}]} → „~500 de redirecționat → sugestie trimisă la ~2.000, împărțită: a 50%, b 33%, c 17%.”
planRedirect({"now":12000,"forecast":12000,"reachable":3000}) → {"move":3501,"notify":3000,"capped":"aplicatie","split":[{"id":"a","share":0.5},{"id":"b","share":0.3333333333333333},{"id":"c","share":0.16666666666666666}]} → „~3.500 de redirecționat → sugestie trimisă la ~3.000, împărțită: a 50%, b 33%, c 17%. Atât se poate: prea puțini au aplicația în zonă.”
planRedirect({"now":8600,"forecast":8000,"followRate":0.2}) → {"move":101,"notify":505,"capped":null,"split":[{"id":"a","share":0.5},{"id":"b","share":0.3333333333333333},{"id":"c","share":0.16666666666666666}]} → „~100 de redirecționat → sugestie trimisă la ~510, împărțită: a 50%, b 33%, c 17%.”
walkSpeed (m/min): 0→75.0000, 0.1→75.0000, 0.5→72.6703, 1→59.2199, 2→33.9313, 3→18.5090, 4→9.0000, 5.4→9.0000, 10→9.0000
eventPull Arena, scenariul 0: 945→2.5, 960→5, 1320→5, 1335→6, 1350→12, 1469→12, 1470→5

## Atracția pe zone (scenariul 0), ordinea AREAS

17:00: 0.000000 0.011257 0.028935 0.098530 0.092144 0.000000 0.218215 0.001160 0.084849 0.069248 0.123417 0.261781 0.010464 0.000000
20:00: 0.000000 0.011257 0.028935 0.098530 0.092144 0.000000 0.218215 0.001160 0.084849 0.069248 0.123417 0.261781 0.010464 0.000000
22:00: 0.000000 0.056879 0.021071 0.071749 0.067098 0.223125 0.158902 0.000845 0.061786 0.050426 0.089872 0.190627 0.007620 0.000000
22:30: 0.000000 0.045559 0.016877 0.057469 0.053744 0.178717 0.127277 0.000677 0.049489 0.040390 0.071985 0.351713 0.006103 0.000000
01:00: 0.000000 0.011257 0.028935 0.098530 0.092144 0.000000 0.218215 0.001160 0.084849 0.069248 0.123417 0.261781 0.010464 0.000000

## Senzori și estimator (zi inventată din testul estimatorului, seed 7, zgomot 1, adopție 0,4)

Cum se obțin: un estimator nou (14 zone); la „pasul k” (k = 0, 1, 2) adevărul e cel al zilei de test la s = 10 + k (oamenii pe zona i = rotunjit(cap_i × 0,7 × sin²(((s + 3i)/60)·π)), cu capacitățile implicite, cele cu REALISM), totalul = suma adevărului, tranzacțiile = 2% din oameni, ritmul = 300 pe fiecare zonă; senzorii primesc **pasul k** (cheile zarurilor 8k + j), sămânța 7, zgomotul 1, adopția 0,4.

pas 0: adevăr 445 1163 2501 3189 4549 10336 5819 1790 18565 5581 5348 10355 2251 870
  observații zona 5: camere=10506.066±0.0462, wifi=7011.574±0.1555, aplicatie=1612.045±0.0230, case=206.720±0.4000
  estimare: 525.91[428.8–623.0] 1275.29[1138.1–1412.5] 2454.21[2226.1–2682.3] 3068.14[2837.5–3298.8] 4602.60[4301.1–4904.1] 10651.66[10249.5–11053.8] 5744.40[5459.5–6029.3] 1760.31[1557.9–1962.8] 18442.80[17928.2–18957.4] 5633.74[5311.1–5956.4] 5330.55[4988.9–5672.2] 10286.40[9911.8–10661.0] 2137.80[1892.4–2383.1] 848.19[728.8–967.6]
pas 1: adevăr 528 1315 2735 3400 4751 10599 5867 1775 18104 5344 5016 9469 1991 733
  observații zona 5: camere=10083.072±0.0462, wifi=6151.412±0.1555, aplicatie=1611.239±0.0230, case=211.980±0.4000
  estimare: 566.25[472.9–659.6] 1358.97[1213.2–1504.8] 2773.03[2550.4–2995.6] 3477.14[3223.8–3730.5] 4578.32[4275.9–4880.7] 10542.23[10164.4–10920.1] 6093.01[5811.6–6374.5] 1719.02[1544.0–1894.0] 17982.32[17445.2–18519.4] 5456.12[5141.9–5770.4] 5040.71[4719.5–5362.0] 9318.70[8958.8–9678.6] 1989.95[1808.1–2171.8] 731.24[636.5–826.0]
pas 2: adevăr 615 1469 2964 3599 4930 10807 5883 1751 17551 5084 4667 8573 1737 605
  observații zona 5: camere=11002.485±0.0462, wifi=6124.020±0.1555, aplicatie=1688.064±0.0224, case=216.140±0.4000
  estimare: 611.22[513.5–709.0] 1416.60[1243.7–1589.5] 2872.82[2640.8–3104.9] 3594.08[3347.1–3841.0] 4917.40[4616.8–5218.0] 11103.94[10714.7–11493.2] 5858.22[5583.6–6132.9] 1659.76[1476.3–1843.2] 17656.21[17171.8–18140.6] 4943.78[4627.1–5260.4] 4720.79[4400.4–5041.2] 8522.63[8147.4–8897.8] 1769.60[1579.4–1959.7] 587.96[496.6–679.4]

## Demo live

Trasee din Center Stage (walkMin, nr. puncte): arena 6 min (19 puncte), beraria 6 min (26 puncte), parc 5 min (23 puncte), planete 6 min (24 puncte), partners 5 min (23 puncte), gate 5 min (32 puncte)
Trasee spre Zona Partenerilor: arena 4 min, beraria 2 min, center 5 min, parc 3 min, planete 3 min, gate 7 min
Punctul de ajutor cel mai apropiat, din centrul fiecărei zone: arena → Punct medical (631 unități), beraria → Cort medical (278 unități), center → Help Desk (245 unități), parc → Cort medical (465 unități), planete → Cort medical (421 unități), partners → Cort medical (404 unități), gate → Punct medical (136 unități)
Start → tick-uri până la alertă (center): 1:44 2:46 3:48 4:50 5:52 6:54 7:56 8:58 9:60 10:62 11:64 12:66
Alerta: {"zoneId":"center","density":66,"slope":2,"forecast10":86,"eventName":"Irina Rimes","eventTime":"22:00","minutesToEvent":20} plan {"move":101,"notify":404,"capped":null,"split":[{"id":"parc","share":0.2740560292326431},{"id":"beraria","share":0.2192448233861145},{"id":"arena","share":0.5066991473812423}]}
Rezumat pe reguli: „Fluxul spre Center Stage crește cu 2 pp/min: 66% acum, estimare 86% în 10 minute. Irina Rimes începe la 22:00, peste 20 min.”
Recomandări pe reguli: pop→galaxia: „Galaxia Festival 2027: pop latino, reggaeton. La NIBIRU Arena, zonă liberă acum, la 6 min de mers.” | party→iuly: „Iuly Neamțu: manele, petrecere live. La Berăria NIBIRU, zonă liberă acum, la 6 min de mers.” | relax→roata: „Roata Panoramică: priveliște peste stațiune, ritm lent. La Muzeul Planetelor, zonă liberă acum, la 6 min de mers.” | adrenalina→flytower: „Fly Tower și Pendul: atracții de adrenalină. La Parcul de distracții, zonă liberă acum, la 5 min de mers.”
approved: după 30 de tick-uri în fiecare fază: redirect {"center":76,"arena":55,"beraria":44,"parc":46,"planete":32,"partners":56,"gate":45} vârf 76 || partners_busy {"center":76,"arena":55,"beraria":44,"parc":46,"planete":32,"partners":71,"gate":45} vârf 76 || results {"center":68,"arena":55,"beraria":44,"parc":46,"planete":32,"partners":71,"gate":35} vârf 76 || results {"center":68,"arena":55,"beraria":44,"parc":46,"planete":32,"partners":71,"gate":35} vârf 76
Start → tick-uri până la alertă (center): 1:44 2:46 3:48 4:50 5:52 6:54 7:56 8:58 9:60 10:62 11:64 12:66
Alerta: {"zoneId":"center","density":66,"slope":2,"forecast10":86,"eventName":"Irina Rimes","eventTime":"22:00","minutesToEvent":20} plan {"move":101,"notify":404,"capped":null,"split":[{"id":"parc","share":0.2740560292326431},{"id":"beraria","share":0.2192448233861145},{"id":"arena","share":0.5066991473812423}]}
Rezumat pe reguli: „Fluxul spre Center Stage crește cu 2 pp/min: 66% acum, estimare 86% în 10 minute. Irina Rimes începe la 22:00, peste 20 min.”
Recomandări pe reguli: pop→galaxia: „Galaxia Festival 2027: pop latino, reggaeton. La NIBIRU Arena, zonă liberă acum, la 6 min de mers.” | party→iuly: „Iuly Neamțu: manele, petrecere live. La Berăria NIBIRU, zonă liberă acum, la 6 min de mers.” | relax→roata: „Roata Panoramică: priveliște peste stațiune, ritm lent. La Muzeul Planetelor, zonă liberă acum, la 6 min de mers.” | adrenalina→flytower: „Fly Tower și Pendul: atracții de adrenalină. La Parcul de distracții, zonă liberă acum, la 5 min de mers.”
rejected: după 30 de tick-uri în fiecare fază: inflow {"center":91,"arena":52,"beraria":30,"parc":35,"planete":20,"partners":25,"gate":45} vârf 91 || redirect {"center":91,"arena":52,"beraria":30,"parc":35,"planete":20,"partners":56,"gate":45} vârf 91 || partners_busy {"center":91,"arena":52,"beraria":30,"parc":35,"planete":20,"partners":71,"gate":45} vârf 91 || results {"center":88,"arena":52,"beraria":30,"parc":35,"planete":20,"partners":71,"gate":35} vârf 91
