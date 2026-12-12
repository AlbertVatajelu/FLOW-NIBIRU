// 01 · Cele 3 moduri ale sugestiilor pe aceeași zi (plus fără FLOW): sămânța 2027, 100.000 de oameni. Date SINTETICE,
// copiate din date/vectori/logica-v3/vectors-2027.json; server/daysim-logica.test.ts arată că aplicația le reface exact.
export const MODES_2027: { scenario: string; variant: string; label: string; crowdedPersonMin: number; balked: number; revenue: number }[] = [
  {
    "scenario": "festival",
    "variant": "A",
    "label": "fără FLOW",
    "crowdedPersonMin": 6979875,
    "balked": 5031,
    "revenue": 10623499
  },
  {
    "scenario": "festival",
    "variant": "B",
    "label": "aceeași categorie (kit, FLOW actual)",
    "crowdedPersonMin": 4943055,
    "balked": 9401,
    "revenue": 10635526
  },
  {
    "scenario": "festival",
    "variant": "B-sameCategoryOff",
    "label": "orice loc din zonă liberă",
    "crowdedPersonMin": 3470730,
    "balked": 4756,
    "revenue": 10451773
  },
  {
    "scenario": "festival",
    "variant": "F210C-b2",
    "label": "bonus β = 2 (nou)",
    "crowdedPersonMin": 3344095,
    "balked": 5076,
    "revenue": 10469173
  },
  {
    "scenario": "promenada",
    "variant": "A",
    "label": "fără FLOW",
    "crowdedPersonMin": 11858205,
    "balked": 60513,
    "revenue": 12018002
  },
  {
    "scenario": "promenada",
    "variant": "B",
    "label": "aceeași categorie (kit, FLOW actual)",
    "crowdedPersonMin": 9934620,
    "balked": 80129,
    "revenue": 12087787
  },
  {
    "scenario": "promenada",
    "variant": "B-sameCategoryOff",
    "label": "orice loc din zonă liberă",
    "crowdedPersonMin": 8657830,
    "balked": 61391,
    "revenue": 11891171
  },
  {
    "scenario": "promenada",
    "variant": "F210C-b2",
    "label": "bonus β = 2 (nou)",
    "crowdedPersonMin": 8442565,
    "balked": 59914,
    "revenue": 11926136
  },
  {
    "scenario": "rock",
    "variant": "A",
    "label": "fără FLOW",
    "crowdedPersonMin": 7740400,
    "balked": 7528,
    "revenue": 10979799
  },
  {
    "scenario": "rock",
    "variant": "B",
    "label": "aceeași categorie (kit, FLOW actual)",
    "crowdedPersonMin": 5605350,
    "balked": 12839,
    "revenue": 10934384
  },
  {
    "scenario": "rock",
    "variant": "B-sameCategoryOff",
    "label": "orice loc din zonă liberă",
    "crowdedPersonMin": 4128995,
    "balked": 5740,
    "revenue": 10765214
  },
  {
    "scenario": "rock",
    "variant": "F210C-b2",
    "label": "bonus β = 2 (nou)",
    "crowdedPersonMin": 3897255,
    "balked": 7061,
    "revenue": 10783975
  },
  {
    "scenario": "headliner",
    "variant": "A",
    "label": "fără FLOW",
    "crowdedPersonMin": 6979875,
    "balked": 5031,
    "revenue": 10506432
  },
  {
    "scenario": "headliner",
    "variant": "B",
    "label": "aceeași categorie (kit, FLOW actual)",
    "crowdedPersonMin": 4943055,
    "balked": 9401,
    "revenue": 10511812
  },
  {
    "scenario": "headliner",
    "variant": "B-sameCategoryOff",
    "label": "orice loc din zonă liberă",
    "crowdedPersonMin": 3470730,
    "balked": 4756,
    "revenue": 10331760
  },
  {
    "scenario": "headliner",
    "variant": "F210C-b2",
    "label": "bonus β = 2 (nou)",
    "crowdedPersonMin": 3344095,
    "balked": 5076,
    "revenue": 10348626
  }
];
