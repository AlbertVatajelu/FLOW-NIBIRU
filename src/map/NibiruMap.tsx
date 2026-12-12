// Culorile, reperele și planetele hărții (09 §6).

// Culorile hărții. „sea” și „side” nu se folosesc nicăieri.
export const C = {
  outside: '#0c0c11',
  ground: '#1c1b22',
  groundEdge: '#2b2933',
  lawn: '#152a1e',
  alley: '#35323f',
  alleyEdge: '#121116',
  plaza: '#3d3947',
  sea: '#0b2233',
  seaLine: '#1a4560',
  beach: '#2b2823',
  top: '#4b4658',
  side: '#2a2732',
  pink: '#ffa0d1',
  blue: '#bce7ff',
  purple: '#c1a5fc',
};

// Culoarea standurilor mici din desenul 2.5D. Fără galben și fără verde: acelea înseamnă stare.
export const CAT_COLOR = {
  scena: '#ffa0d1',
  experienta: '#e9e6f2',
  sport: '#e9e6f2',
  music: '#c1a5fc',
  food: '#ffa0d1',
  cafe: '#c1a5fc',
  fashion: '#bce7ff',
  partener: '#7fd6c8',
};

// Cele 14 locuri care au deja o clădire sau un desen propriu și nu primesc un stand mic.
export const LANDMARK = [
  'NIBIRU Arena',
  'NIBIRU Central Stage',
  'Berăria NIBIRU by Ursus',
  'Hype Play',
  'Parc de distracții',
  'Muzeul Planetelor',
  'Roata Panoramică',
  'NIBIRU Space Theatre',
  'Magazin Lidl',
  'Teren de basket by BT',
  'Terenuri de padel by Lidl',
  'Roller Rink by Energy Games',
  'Piațeta NIBIRU',
  'Tiroliana Lidl',
];

// Planetele din Muzeul Planetelor și domurile: x, y, raza, culoarea deschisă, culoarea închisă.
// Rândul 7 e Saturn (cu inel); rândurile 11–14 sunt domuri.
export const SPHERES: { x: number; y: number; r: number; light: string; dark: string }[] = [
  { x: 941, y: 648, r: 32, light: '#f0a35a', dark: '#8a4318' },
  { x: 1052, y: 600, r: 15, light: '#cfe3ea', dark: '#4f7482' },
  { x: 1097, y: 556, r: 19, light: '#b9846a', dark: '#4f2f22' },
  { x: 1153, y: 548, r: 12, light: '#e6dca8', dark: '#857a45' },
  { x: 1132, y: 636, r: 23, light: '#ff8fc4', dark: '#8c2f63' },
  { x: 1186, y: 640, r: 21, light: '#d2a56d', dark: '#6b4a22' },
  { x: 1120, y: 676, r: 16, light: '#a9b6f0', dark: '#414a8a' },
  { x: 912, y: 748, r: 19, light: '#d9cfc0', dark: '#6f6657' },
  { x: 1029, y: 770, r: 25, light: '#a8544a', dark: '#4a1d18' },
  { x: 1182, y: 716, r: 13, light: '#6f8df0', dark: '#27357a' },
  { x: 1040, y: 548, r: 10, light: '#f3b59b', dark: '#8d4f3a' },
  { x: 1334, y: 584, r: 15, light: '#d9d6e6', dark: '#5a566c' },
  { x: 1414, y: 584, r: 13, light: '#d9d6e6', dark: '#5a566c' },
  { x: 1495, y: 566, r: 16, light: '#d9d6e6', dark: '#5a566c' },
  { x: 1650, y: 900, r: 19, light: '#ff9fd0', dark: '#7a2c5a' },
];
