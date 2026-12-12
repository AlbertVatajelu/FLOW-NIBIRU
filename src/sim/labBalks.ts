// 03 · De unde vin refuzurile la coadă (D210, nivel 1R, doar citire). Date SINTETICE, copiate neschimbate din
// pachetul laboratorului: integration/flow-logic-v1/data/refuzuri-canal.json (EXP-210-DIAG-1).
// festival, semințele 2027, 2028, 2029, 2030, 2031, 100.000 de oameni; fiecare al 5-lea agent (20%), numărătorile scalate ×5; abaterea față de totalul exact e în checks.csv.
export const BALK_CHANNELS = ["fara-aplicatie","app-alegere-proprie","app-alternativa","app-push","app-oferta"] as const;
export type BalkChannel = (typeof BALK_CHANNELS)[number];
export const BALKS_BY_MODE: { variant: string; label: string; balks: Record<BalkChannel, number> }[] = [
  {
    "variant": "A",
    "label": "fără FLOW",
    "balks": {
      "fara-aplicatie": 5104,
      "app-alegere-proprie": 0,
      "app-alternativa": 0,
      "app-push": 0,
      "app-oferta": 0
    }
  },
  {
    "variant": "B",
    "label": "aceeași categorie (kit, FLOW actual)",
    "balks": {
      "fara-aplicatie": 4012,
      "app-alegere-proprie": 5504,
      "app-alternativa": 55,
      "app-push": 19,
      "app-oferta": 0
    }
  },
  {
    "variant": "B-sameCategoryOff",
    "label": "orice loc din zonă liberă",
    "balks": {
      "fara-aplicatie": 2101,
      "app-alegere-proprie": 2021,
      "app-alternativa": 814,
      "app-push": 38,
      "app-oferta": 0
    }
  },
  {
    "variant": "F210C-b2",
    "label": "bonus β = 2 (nou)",
    "balks": {
      "fara-aplicatie": 2032,
      "app-alegere-proprie": 1815,
      "app-alternativa": 1715,
      "app-push": 32,
      "app-oferta": 0
    }
  }
];
