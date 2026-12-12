// 04 · Rezultatele validate pe 10 rulări noi (EXP-210-CONFIRM-1, nivel 1R). Date SINTETICE, copiate neschimbate din
// pachetul laboratorului: integration/flow-logic-v1/data/rezultate-confirm-1.json.
// Semințele 5000, 5017, 5034, 5051, 5068, 5085, 5102, 5119, 5136, 5153; 100000 de oameni; % diferență pereche pe sămânță, media [IC 95% t], n = 10.
export interface Interval { mean: number; ci95: [number, number] }
export const CONFIRM_SEEDS = 10;
export const CONFIRM_1: {
  scenario: string;
  variants: { variant: string; label: string; crowdedVsA: Interval; balkedVsA: Interval; revenueVsB: Interval | null }[];
  tostRevenue: { variant: string; reference: string; meanPct: number; ci90: [number, number]; deltaPct: number; equivalent: boolean }[];
}[] = [
  {
    "scenario": "festival",
    "variants": [
      {
        "variant": "B",
        "label": "aceeași categorie (kit, FLOW actual)",
        "crowdedVsA": {
          "mean": -26.57,
          "ci95": [
            -27.59,
            -25.55
          ]
        },
        "balkedVsA": {
          "mean": 91.58,
          "ci95": [
            88.66,
            94.51
          ]
        },
        "revenueVsB": null
      },
      {
        "variant": "F210C-b2",
        "label": "bonus β = 2 (nou)",
        "crowdedVsA": {
          "mean": -56.42,
          "ci95": [
            -57.66,
            -55.19
          ]
        },
        "balkedVsA": {
          "mean": 4.99,
          "ci95": [
            -2.03,
            12
          ]
        },
        "revenueVsB": {
          "mean": -1.52,
          "ci95": [
            -1.58,
            -1.45
          ]
        }
      }
    ],
    "tostRevenue": [
      {
        "variant": "F210C-b2",
        "reference": "B",
        "meanPct": -1.517,
        "ci90": [
          -1.569,
          -1.464
        ],
        "deltaPct": 1,
        "equivalent": false
      },
      {
        "variant": "B",
        "reference": "A",
        "meanPct": 0.126,
        "ci90": [
          0.063,
          0.189
        ],
        "deltaPct": 1,
        "equivalent": true
      }
    ]
  },
  {
    "scenario": "promenada",
    "variants": [
      {
        "variant": "B",
        "label": "aceeași categorie (kit, FLOW actual)",
        "crowdedVsA": {
          "mean": -17.47,
          "ci95": [
            -18.07,
            -16.88
          ]
        },
        "balkedVsA": {
          "mean": 32.45,
          "ci95": [
            31.55,
            33.36
          ]
        },
        "revenueVsB": null
      },
      {
        "variant": "F210C-b2",
        "label": "bonus β = 2 (nou)",
        "crowdedVsA": {
          "mean": -27.2,
          "ci95": [
            -28.02,
            -26.39
          ]
        },
        "balkedVsA": {
          "mean": -2.53,
          "ci95": [
            -3.67,
            -1.4
          ]
        },
        "revenueVsB": {
          "mean": -1.39,
          "ci95": [
            -1.45,
            -1.33
          ]
        }
      }
    ],
    "tostRevenue": [
      {
        "variant": "F210C-b2",
        "reference": "B",
        "meanPct": -1.392,
        "ci90": [
          -1.441,
          -1.342
        ],
        "deltaPct": 1,
        "equivalent": false
      },
      {
        "variant": "B",
        "reference": "A",
        "meanPct": 0.729,
        "ci90": [
          0.696,
          0.761
        ],
        "deltaPct": 1,
        "equivalent": true
      }
    ]
  },
  {
    "scenario": "rock",
    "variants": [
      {
        "variant": "B",
        "label": "aceeași categorie (kit, FLOW actual)",
        "crowdedVsA": {
          "mean": -25.02,
          "ci95": [
            -26.49,
            -23.55
          ]
        },
        "balkedVsA": {
          "mean": 71.68,
          "ci95": [
            69.28,
            74.07
          ]
        },
        "revenueVsB": null
      },
      {
        "variant": "F210C-b2",
        "label": "bonus β = 2 (nou)",
        "crowdedVsA": {
          "mean": -47.93,
          "ci95": [
            -49.4,
            -46.46
          ]
        },
        "balkedVsA": {
          "mean": -20.66,
          "ci95": [
            -24.09,
            -17.23
          ]
        },
        "revenueVsB": {
          "mean": -1.47,
          "ci95": [
            -1.55,
            -1.38
          ]
        }
      }
    ],
    "tostRevenue": [
      {
        "variant": "F210C-b2",
        "reference": "B",
        "meanPct": -1.468,
        "ci90": [
          -1.536,
          -1.4
        ],
        "deltaPct": 1,
        "equivalent": false
      },
      {
        "variant": "B",
        "reference": "A",
        "meanPct": -0.215,
        "ci90": [
          -0.279,
          -0.151
        ],
        "deltaPct": 1,
        "equivalent": true
      }
    ]
  },
  {
    "scenario": "headliner",
    "variants": [
      {
        "variant": "B",
        "label": "aceeași categorie (kit, FLOW actual)",
        "crowdedVsA": {
          "mean": -26.57,
          "ci95": [
            -27.59,
            -25.55
          ]
        },
        "balkedVsA": {
          "mean": 91.58,
          "ci95": [
            88.66,
            94.51
          ]
        },
        "revenueVsB": null
      },
      {
        "variant": "F210C-b2",
        "label": "bonus β = 2 (nou)",
        "crowdedVsA": {
          "mean": -56.42,
          "ci95": [
            -57.66,
            -55.19
          ]
        },
        "balkedVsA": {
          "mean": 4.99,
          "ci95": [
            -2.03,
            12
          ]
        },
        "revenueVsB": {
          "mean": -1.52,
          "ci95": [
            -1.59,
            -1.44
          ]
        }
      }
    ],
    "tostRevenue": [
      {
        "variant": "F210C-b2",
        "reference": "B",
        "meanPct": -1.517,
        "ci90": [
          -1.576,
          -1.457
        ],
        "deltaPct": 1,
        "equivalent": false
      },
      {
        "variant": "B",
        "reference": "A",
        "meanPct": 0.079,
        "ci90": [
          0.012,
          0.147
        ],
        "deltaPct": 1,
        "equivalent": true
      }
    ]
  }
];
