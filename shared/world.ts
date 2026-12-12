// Lumea simulării pe zile (08a): doar date și câteva funcții mici. Totul e model (ipoteze de simulare),
// nu date NIBIRU; numele locurilor sunt cele din legenda „Hărții oficiale 2026”.

export type Cat = 'scena' | 'experienta' | 'sport' | 'music' | 'food' | 'cafe' | 'fashion' | 'partener';

// Ordinea contează: e ordinea canonică (08a §1), a planetelor din „Descoperă NIBIRU” și a filtrelor de pe hartă.
export const CAT_LABEL: Record<Cat, string> = {
  scena: 'Scene și concerte',
  experienta: 'Experiențe',
  sport: 'Sport',
  music: 'Music spot',
  food: 'Food Corner',
  cafe: 'Cafenea / Bar',
  fashion: 'Fashion Street',
  partener: 'Parteneri',
};

// Numele scurt, pe filtrele hărții (10c §4.2).
export const CAT_SHORT: Record<Cat, string> = {
  scena: 'Scene',
  experienta: 'Experiențe',
  sport: 'Sport',
  music: 'Muzică',
  food: 'Mâncare',
  cafe: 'Cafea și bar',
  fashion: 'Fashion',
  partener: 'Parteneri',
};

export const CATS = Object.keys(CAT_LABEL) as Cat[];

// În simularea pe zile o unitate de hartă = 0,5 m. Demo-ul live folosește 0,503 m; diferența e cerută (08a).
export const METERS_PER_UNIT = 0.5;

// Pixelii legendei (3840 × 2016) se împart la 1,92 ca să ajungă în unitățile hărții (2000 × 1050).
const PX = 1.92;

// ---- Comutatoarele lumii (08a §11): constante ale programului, nu setări ----
export const REALISM = true;
export const STYLES = true;

// ---- Cele 14 zone (08a §3) ----

export type AreaType = 'mixt' | 'scena' | 'parc';

// O zonă: dreptunghi în unitățile hărții (x, y, w, h), tipul, capacitatea „la 100%” fără REALISM (capBase)
// și cea folosită de model (cap: din suprafață cu REALISM, altfel capBase).
export interface Area {
  id: string;
  name: string;
  short: string;
  type: AreaType;
  capBase: number;
  cap: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

// Suprafața reală a fiecărei zone, m² (fiecare punct al incintei OSM dat zonei celei mai apropiate; total 206.784).
export const AREA_M2: Record<string, number> = {
  gate_nv: 3636,
  beraria: 5994,
  distractii: 9243,
  food_nord: 9252,
  sport: 11124,
  center: 11304,
  food_central: 12006,
  lidl: 3663,
  parc: 79200,
  piateta: 13068,
  prom_est: 14553,
  arena: 17496,
  hype: 10260,
  gate_se: 5985,
};

// Partea utilă a suprafeței (fără clădiri, peluze închise, standuri): ipoteză.
export const USABLE_SHARE = 0.7;
// Oameni pe m² util la 100%: scena 2 (0,5 m² de om, planurile Longitude 2024 și Beyond the Pale 2023); mixt și parc, ipoteze.
export const DENSITY_AT_100: Record<AreaType, number> = { scena: 2, mixt: 1, parc: 0.5 };

export const capFromM2 = (m2: number, type: AreaType) => Math.round(m2 * USABLE_SHARE * DENSITY_AT_100[type]);
// Suprafața la care se raportează densitatea: utilă cu REALISM, reală fără (nerotunjită).
export const usableM2 = (id: string) => (REALISM ? AREA_M2[id] * USABLE_SHARE : AREA_M2[id]);

// id, nume, nume scurt, tip, cap fără REALISM, px, py, pw, ph (pixelii legendei). Ordinea = indexul zonei.
const AREA_ROWS: [string, string, string, AreaType, number, number, number, number, number][] = [
  ['gate_nv', 'Acces rapid nord-vest', 'Acces NV', 'mixt', 2500, 1488, 360, 192, 156],
  ['beraria', 'Berăria NIBIRU', 'Berăria', 'mixt', 3000, 1680, 672, 216, 132],
  ['distractii', 'Parc de distracții', 'Parc', 'mixt', 4500, 1775, 434, 413, 221],
  ['food_nord', 'Food Corner nord', 'Food nord', 'mixt', 8000, 2208, 557, 652, 91],
  ['sport', 'Sport și parteneri', 'Sport', 'mixt', 9000, 1922, 714, 576, 214],
  ['center', 'Central Stage', 'Central Stage', 'scena', 10000, 3120, 528, 288, 240],
  ['food_central', 'Food Corner și Fashion Street', 'Food & Fashion', 'mixt', 17000, 2520, 792, 504, 216],
  ['lidl', 'Magazin Lidl', 'Lidl', 'mixt', 1500, 3312, 768, 180, 156],
  ['parc', 'Muzeul Planetelor', 'Planete', 'parc', 14000, 1560, 936, 792, 958],
  ['piateta', 'Piațeta și Space Theatre', 'Piațeta', 'mixt', 8000, 2544, 1032, 456, 312],
  ['prom_est', 'Promenada est', 'Promenada', 'mixt', 9500, 3004, 960, 296, 420],
  ['arena', 'NIBIRU Arena', 'Arena', 'scena', 26000, 2364, 1392, 360, 348],
  ['hype', 'Hype Play', 'Hype Play', 'mixt', 4000, 2856, 1404, 336, 324],
  ['gate_se', 'Acces rapid sud-est', 'Acces SE', 'mixt', 2500, 3312, 1716, 144, 156],
];

export const AREAS: Area[] = AREA_ROWS.map(([id, name, short, type, capBase, px, py, pw, ph]) => ({
  id,
  name,
  short,
  type,
  capBase,
  cap: REALISM ? capFromM2(AREA_M2[id], type) : capBase,
  x: px / PX,
  y: py / PX,
  w: pw / PX,
  h: ph / PX,
}));

// ---- Cele 146 de locuri (08a §2) ----

// Un loc (stand, scenă, atracție): id = poziția în listă, poziția în unitățile hărții, indexul zonei.
export interface Venue {
  id: number;
  name: string;
  cat: Cat;
  x: number;
  y: number;
  area: number;
}

// Distanța de la punct la dreptunghiul zonei (0 în interior).
export function distToArea(x: number, y: number, a: Area): number {
  const dx = Math.max(a.x - x, 0, x - (a.x + a.w));
  const dy = Math.max(a.y - y, 0, y - (a.y + a.h));
  return Math.hypot(dx, dy);
}

// Nume, categorie și pixelii legendei (px, py). Ordinea din listă e cea canonică.
// @@GENERAT-DIN-CSV@@ început (scripts/lume-din-csv.mjs; nu se editează de mână)
export const RAW: [string, Cat, number, number][] = [
  ['NIBIRU Arena', 'scena', 2585, 1620],
  ['NIBIRU Central Stage', 'scena', 3208, 683],
  ['Berăria NIBIRU by Ursus', 'scena', 1772, 732],
  ['The Fool Stand-up Comedy', 'experienta', 2941, 1302],
  ['Hype Play', 'experienta', 3037, 1408],
  ['Parc de distracții', 'experienta', 2070, 552],
  ['Muzeul Planetelor', 'experienta', 2239, 1349],
  ['Roata Panoramică', 'experienta', 2011, 892],
  ['NIBIRU Space Theatre', 'experienta', 2870, 1077],
  ['Tiroliana Lidl', 'experienta', 2367, 1167],
  ['Internet Cafe: Aryo Gaming / No Name Lounge', 'experienta', 3035, 1046],
  ['Expo Reptile', 'experienta', 1978, 1102],
  ['Soundwaves Tattoo', 'experienta', 3101, 1084],
  ['Codițe Afro by Nazra', 'experienta', 2787, 974],
  ['Teren de basket by BT', 'sport', 2312, 823],
  ['Terenuri de padel by Lidl', 'sport', 2414, 830],
  ['Roller Rink by Energy Games', 'sport', 1748, 1015],
  ['Eclipse Music Spot', 'music', 2643, 905],
  ['Domeniile Mitroi', 'music', 2248, 618],
  ['The Bus', 'music', 2100, 1010],
  ['Piațeta NIBIRU', 'music', 2802, 1130],
  ['American Ice Cream', 'food', 2128, 756],
  ['Eat Here Donuts', 'food', 2154, 756],
  ['Famous Waffles', 'food', 2182, 745],
  ['Pizza Vibe', 'food', 2352, 610],
  ['Nikos Greek Taverna', 'food', 2395, 610],
  ['Burgr Factory', 'food', 2446, 610],
  ['August Rumenit', 'food', 2546, 610],
  ['Splendid Chicken', 'food', 2593, 610],
  ['Cartofisserie', 'food', 2642, 610],
  ['La Mici', 'food', 2690, 610],
  ['Treevi & Bao House', 'food', 2754, 610],
  ['The Food Story', 'food', 2807, 610],
  ['Sea You Noodles', 'food', 2857, 610],
  ['Dominos', 'food', 2384, 753],
  ['Trenta Pizza', 'food', 2528, 733],
  ['Shaormeria Băneasa', 'food', 2591, 748],
  ['Pizza Mafia', 'food', 2408, 892],
  ['Burgerini', 'food', 2667, 848],
  ['Dabo', 'food', 2701, 838],
  ['KFC', 'food', 2738, 864],
  ['Taco Bell', 'food', 2800, 857],
  ['Cannoleria', 'food', 2888, 820],
  ['Macaroni', 'food', 2912, 838],
  ['Reina', 'food', 2954, 846],
  ['Bulevard Doner', 'food', 2961, 885],
  ['Texas BBQ', 'food', 2997, 892],
  ['Meat Inc', 'food', 3034, 965],
  ['Panadrino', 'food', 3057, 985],
  ['Vafe Obraznice', 'food', 2997, 1016],
  ['Pure Vibe', 'food', 3026, 1009],
  ['Pokka Churros', 'food', 3081, 1009],
  ['Buzz Over', 'food', 3037, 1093],
  ['Ruby', 'food', 3037, 1118],
  ['Kranz', 'food', 3059, 1075],
  ['Lotto', 'food', 3090, 1112],
  ['Dooz', 'food', 3067, 1172],
  ['Vitium Burgers', 'food', 3005, 1181],
  ['Boutique Sweet', 'food', 2970, 1198],
  ['La Bâlci', 'food', 2980, 1225],
  ['Galactic Popcorn', 'food', 2057, 620],
  ['Japanos', 'food', 2542, 987],
  ['Gold Baklava', 'food', 2555, 1012],
  ['Sombrero', 'food', 2584, 997],
  ['Ikaria', 'food', 2719, 999],
  ['Le Jambon', 'food', 2749, 999],
  ['Transalpina', 'food', 2773, 999],
  ['Krust', 'food', 2799, 1008],
  ['Pleșcavița', 'food', 1741, 623],
  ['5 to Go', 'cafe', 2622, 853],
  ['Pick Up Coffee', 'cafe', 2997, 1043],
  ['Tanz', 'cafe', 2807, 896],
  ['KAF', 'cafe', 2278, 758],
  ['Daiana Dines', 'cafe', 2840, 837],
  ['Book Zone + Cafenea', 'cafe', 2522, 785],
  ['Domeniile Ostrov', 'cafe', 2587, 965],
  ['Altos Bar', 'cafe', 2624, 885],
  ['Bar 1', 'cafe', 2134, 552],
  ['Bar 2', 'cafe', 2208, 593],
  ['Bar 3', 'cafe', 2285, 618],
  ['Bar 4', 'cafe', 1677, 737],
  ['Bar 5', 'cafe', 1837, 737],
  ['Bar 6', 'cafe', 2312, 770],
  ['Bar 7', 'cafe', 2255, 987],
  ['Bar 8', 'cafe', 2388, 1070],
  ['Bar 9', 'cafe', 3011, 698],
  ['Bar 10', 'cafe', 3197, 880],
  ['Bar 11', 'cafe', 2959, 955],
  ['Bar 12', 'cafe', 3278, 1092],
  ['Bar 13', 'cafe', 2358, 1298],
  ['Bar 14', 'cafe', 2428, 1427],
  ['Bar 15', 'cafe', 2423, 1603],
  ['Bar 16', 'cafe', 2845, 1252],
  ['Bar 17', 'cafe', 3092, 1143],
  ['Bar 18', 'cafe', 3040, 1236],
  ['Bar 19', 'cafe', 3225, 1288],
  ['Bar 20', 'cafe', 2750, 1590],
  ['PORC', 'fashion', 2432, 760],
  ['Bogas', 'fashion', 2342, 896],
  ['Neovista', 'fashion', 2876, 863],
  ['Made by Society', 'fashion', 3098, 1183],
  ['Noriel', 'fashion', 3271, 1212],
  ['Young Rich White', 'fashion', 2531, 958],
  ['Ice Concept', 'fashion', 2560, 958],
  ['Eau Dubai', 'fashion', 2610, 958],
  ['Flash Art', 'fashion', 2629, 958],
  ['Secret Fashion Society', 'fashion', 2648, 958],
  ['Signature by G', 'fashion', 2668, 958],
  ['Modish', 'fashion', 2690, 972],
  ['Lainer', 'fashion', 2704, 950],
  ['FDA', 'fashion', 2715, 972],
  ['Party Shop', 'fashion', 2731, 950],
  ['Urban Brands', 'fashion', 2750, 948],
  ['Maws Shop', 'fashion', 2760, 972],
  ['Waves', 'fashion', 2814, 968],
  ['Girl Code', 'fashion', 2838, 968],
  ['Hamza', 'fashion', 2836, 896],
  ['Miniso', 'fashion', 2760, 900],
  ['Dahlia', 'fashion', 2736, 900],
  ['Art Area', 'fashion', 2713, 900],
  ['Southside', 'fashion', 2690, 890],
  ['Barner', 'fashion', 2668, 900],
  ['Grim', 'fashion', 2660, 922],
  ['Miniso (2)', 'fashion', 2783, 900],
  ['Ursus Cooler', 'partener', 2230, 760],
  ['Ursus Sports Bar', 'partener', 2348, 763],
  ['Ursus Remix', 'partener', 3271, 1046],
  ['Lidl', 'partener', 2147, 962],
  ['Magazin Lidl', 'partener', 3341, 841],
  ['Coca Cola', 'partener', 1846, 978],
  ['glo hilo Join the Circle', 'partener', 2403, 1507],
  ['BT', 'partener', 1994, 1000],
  ['eMAG', 'partener', 2006, 794],
  ['Essence', 'partener', 1987, 838],
  ['Sprite', 'partener', 2041, 827],
  ['Bump App', 'partener', 2108, 857],
  ['Takis', 'partener', 2080, 893],
  ['Bumbu', 'partener', 2154, 900],
  ['Oppo', 'partener', 2206, 908],
  ['Velo', 'partener', 2168, 791],
  ['Head & Shoulders + Old Spice', 'partener', 2217, 817],
  ['Jägermeister', 'partener', 2412, 1136],
  ['Stay Fit', 'partener', 2426, 1182],
  ['Red Bull', 'partener', 2069, 775],
  ['Kent', 'partener', 2848, 1190],
  ['Promotors', 'partener', 2925, 883],
];
// @@GENERAT-DIN-CSV@@ sfârșit

export const VENUES: Venue[] = RAW.map(([name, cat, px, py], id) => {
  const x = px / PX;
  const y = py / PX;
  // Zona cu distanța minimă; la egalitate câștigă indexul mai mic (comparație strictă).
  let area = 0;
  let best = Infinity;
  AREAS.forEach((a, i) => {
    const d = distToArea(x, y, a);
    if (d < best) {
      best = d;
      area = i;
    }
  });
  return { id, name, cat, x, y, area };
});

export const CAT_COUNT = Object.fromEntries(CATS.map((c) => [c, VENUES.filter((v) => v.cat === c).length])) as Record<Cat, number>;

// ---- Atracția categoriilor și comerțul (08a §4) ----

// Cât din vizitele unei seri merg spre categorie înainte de gusturi; se împarte egal între locurile ei.
export const CAT_SHARE: Record<Cat, number> = {
  scena: 1,
  experienta: 0.9,
  sport: 0.3,
  music: 0.5,
  food: 2,
  cafe: 1.3,
  fashion: 0.9,
  partener: 0.7,
};

// price: lei; buy: șansa de a cumpăra; rate: clienți serviți în 5 min pe stand (ritmul);
// stay: minute petrecute [de la, până la]; deals: se pot face oferte. Ipoteze.
export interface Commerce {
  price: number;
  buy: number;
  rate: number;
  stay: [number, number];
  deals: boolean;
}

export const COMMERCE: Record<Cat, Commerce> = {
  scena: { price: 0, buy: 0, rate: 0, stay: [45, 90], deals: false },
  experienta: { price: 30, buy: 0.8, rate: 120, stay: [20, 40], deals: false },
  sport: { price: 25, buy: 0.5, rate: 18, stay: [30, 55], deals: false },
  music: { price: 28, buy: 0.75, rate: 120, stay: [30, 60], deals: false },
  food: { price: 45, buy: 0.95, rate: 38, stay: [20, 35], deals: true },
  cafe: { price: 22, buy: 0.95, rate: 36, stay: [15, 35], deals: true },
  fashion: { price: 110, buy: 0.35, rate: 10, stay: [10, 20], deals: true },
  partener: { price: 0, buy: 0, rate: 0, stay: [8, 15], deals: false },
};

// Ora ca minute de la miezul nopții; după miezul nopții peste 1440 (03:00 = at(27)).
const at = (h: number, m = 0) => h * 60 + m;

// ---- Personalitățile (08a §5) ----

// share: ponderea implicită în public; likes: cât îi place fiecare categorie; budget: lei;
// arrive: sosirea medie (minute); stay: durata medie (minute).
export interface Persona {
  id: string;
  name: string;
  about: string;
  share: number;
  likes: Record<Cat, number>;
  budget: number;
  arrive: number;
  stay: number;
}

export const PERSONAS: Persona[] = [
  {
    id: 'concert',
    name: 'Fan de concerte',
    about: 'Vine pentru scene, mănâncă repede între seturi.',
    share: 0.25,
    likes: { scena: 5, music: 2, food: 1.5, cafe: 1.5, fashion: 0.3, experienta: 0.5, sport: 0.2, partener: 0.5 },
    budget: 130,
    arrive: at(19, 30),
    stay: 300,
  },
  {
    id: 'party',
    name: 'Petrecăreț',
    about: 'Vine târziu, stă la baruri și music spoturi.',
    share: 0.2,
    likes: { scena: 3, music: 3.5, food: 1.5, cafe: 3, fashion: 0.4, experienta: 0.6, sport: 0.3, partener: 1.5 },
    budget: 180,
    arrive: at(21),
    stay: 300,
  },
  {
    id: 'family',
    name: 'Familie',
    about: 'Vine devreme, caută experiențe și masă liniștită.',
    share: 0.18,
    likes: { scena: 0.8, music: 0.4, food: 3, cafe: 1.5, fashion: 1, experienta: 4, sport: 1, partener: 0.8 },
    budget: 150,
    arrive: at(17, 30),
    stay: 240,
  },
  {
    id: 'foodie',
    name: 'Gurmand',
    about: 'Vine pentru mâncare și încearcă mai multe standuri.',
    share: 0.12,
    likes: { scena: 1, music: 1, food: 5, cafe: 2.5, fashion: 0.6, experienta: 0.8, sport: 0.2, partener: 1 },
    budget: 200,
    arrive: at(19),
    stay: 240,
  },
  {
    id: 'shopper',
    name: 'Shopper',
    about: 'Ia la rând Fashion Street și activările partenerilor.',
    share: 0.1,
    likes: { scena: 0.8, music: 0.6, food: 1.5, cafe: 2, fashion: 5, experienta: 0.8, sport: 0.2, partener: 2.5 },
    budget: 320,
    arrive: at(18, 30),
    stay: 210,
  },
  {
    id: 'explorer',
    name: 'Explorator',
    about: 'Vrea să încerce tot: atracții, sport, activări.',
    share: 0.15,
    likes: { scena: 1.5, music: 1, food: 1.5, cafe: 1, fashion: 0.6, experienta: 3.5, sport: 2.5, partener: 2 },
    budget: 160,
    arrive: at(18),
    stay: 270,
  },
];

// ---- Stilurile de decizie (08a §6; din campus-sim) ----

// w: ponderile timp / mers / aglomerație / preț / noutate; patience, speed, noise, budget: factori.
export interface Style {
  id: string;
  name: string;
  about: string;
  w: { time: number; walk: number; crowd: number; price: number; novel: number };
  patience: number;
  speed: number;
  noise: number;
  budget: number;
}

const style = (
  id: string,
  name: string,
  about: string,
  [time, walk, crowd, price, novel]: number[],
  patience = 1,
  speed = 1,
  noise = 1,
  budget = 1,
): Style => ({ id, name, about, w: { time, walk, crowd, price, novel }, patience, speed, noise, budget });

export const STYLE_LIST: Style[] = [
  style('fan', 'Fanul headlinerului', 'întârzierea la concert îl costă cel mai mult; renunță primul la cumpărături', [1, 0.1, 0.2, 0.2, 0], 0.8),
  style('grabit', 'Grăbitul', 'minimizează timpul total, merge mai repede, are răbdare puțină', [1.3, 0, 0, 0.1, 0], 0.6, 1.12),
  style('econom', 'Economul', 'acceptă un ocol pentru un preț mai mic', [0.7, 0.1, 0, 2.5, 0], 1, 1, 1, 0.6),
  style('apropiere', 'Preferă apropierea', 'fiecare minut de mers îl costă mai mult decât unul de stat la coadă', [1, 1.6, 0, 0.3, 0]),
  style('aglomeratie', 'Evită aglomerația', 'ocolește zonele pline și cozile lungi, chiar dacă se mișcă repede', [1, 0, 1.6, 0.3, 0]),
  style('grup', 'Ține grupul împreună', 'mers mai încet și ocoluri scumpe, ca grupul să rămână laolaltă', [1, 0.4, 0.3, 0.4, 0], 1, 0.92),
  style('obisnuit', 'Obișnuitul locului', 'cunoaște locul, alege mai sigur', [1, 0, 0.2, 0.4, 0], 1, 1, 0.7),
  style('produs', 'Vrea un produs precis', 'nu acceptă un înlocuitor și are mai multă răbdare', [1, 0.1, 0.1, 0.2, 0], 1.6),
  style('explorator', 'Exploratorul', 'preferă locuri în care n-a fost, chiar mai îndepărtate', [0.7, 0, 0.2, 0.3, 1.5]),
  style('spontan', 'Spontanul', 'între variante apropiate alege la întâmplare mai des', [0.8, 0.2, 0.2, 0.3, 0.5], 1, 1, 1.5),
];

// Mediile peste stiluri, ca omul mediu să rămână cel din modelul fără STYLES: (timp + mers) 12,0 / 10, preț 5,0 / 10.
// Valorile din kit, nu suma în virgulă mobilă (care dă 0,4999999999999999 la preț).
export const STYLE_MEAN = { timeWalk: 1.2, price: 0.5 };

// ---- Scenariile și programul (08a §7; nibiru.net/calendar; ferestrele „oră de vârf” sunt ipoteze) ----

// venue: numele exact din listă; start/end: minute (după miezul nopții peste 1440); pull: atracția;
// ticketShare: ponderea publicului cu bilet (lipsește = acces liber).
export interface SimEventDef {
  venue: string;
  name: string;
  start: number;
  end: number;
  pull: number;
  ticketShare?: number;
}

export interface Scenario {
  id: string;
  title: string;
  date: string;
  about: string;
  events: SimEventDef[];
  // Valul de ieșire, la sfârșitul evenimentului numit aici (azi doar în scenariile de test).
  exitWave?: { event: string };
  // Publicul de festival vine și stă mai târziu: minute adăugate la sosirea medie, factor pe durată (implicit 0 și 1).
  crowd?: { arriveShift: number; stayFactor: number };
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'festival',
    title: 'Festival și concert pe Promenadă',
    date: 'Joi, 15 iulie 2027',
    about: 'Galaxia Festival în Arena, Irina Rimes la Central Stage și Iuly Neamțu la Berărie, toate la 22:00.',
    events: [
      { venue: 'NIBIRU Arena', name: 'Galaxia Festival', start: at(16), end: at(27), pull: 5, ticketShare: 0.35 },
      { venue: 'NIBIRU Arena', name: 'Galaxia · oră de vârf (ipoteză)', start: at(22, 30), end: at(24, 30), pull: 12, ticketShare: 0.35 },
      { venue: 'NIBIRU Central Stage', name: 'Irina Rimes', start: at(22), end: at(23), pull: 2.2 },
      { venue: 'Berăria NIBIRU by Ursus', name: 'Iuly Neamțu', start: at(22), end: at(24), pull: 8, ticketShare: 0.06 },
    ],
  },
  // Beach, Please! 2026, ziua 3 (sâmbătă, 11 iulie): programul public pe scene și ore, din
  // infomusic.ro/2026/07/beach-please-2026-program-scene-ore, euronews.ro (programul pe zile) și radioimpuls.ro.
  // Sfârșitul unui set = începutul următorului. Ipoteze: scenele puse pe locurile NIBIRU (Main Stage → Arena,
  // Essence → Central Stage, scena DJ → Berăria), sosirea, durata și atracțiile. Atracțiile = ipoteza inițială
  // (5 de bază, 8/8/10/12 la headlineri, Essence 3, DJ 2) × 0,4: fără bilete pe scene, cu ×1 toată lumea vrea în
  // Arena și poarta NV ajunge la 219% fără FLOW; cu ×0,4 coboară sub 90%. Seturile de după 03:00 nu intră.
  {
    id: 'bp',
    title: 'Beach, Please! · ziua 3',
    date: 'Sâmbătă, 11 iulie 2026',
    about: 'Main Stage cu Inna, B.U.G. Mafia, Quavo și Future (01:20), Essence Stage și scena DJ. Biletul de festival acoperă toate scenele.',
    crowd: { arriveShift: 90, stayFactor: 1.4 },
    events: [
      { venue: 'NIBIRU Arena', name: 'Main Stage (Adelin MM, Amuly, Babasha)', start: at(18), end: at(27), pull: 2 },
      { venue: 'NIBIRU Arena', name: 'Inna', start: at(21), end: at(22, 5), pull: 3.2 },
      { venue: 'NIBIRU Arena', name: 'B.U.G. Mafia', start: at(22, 5), end: at(23, 25), pull: 3.2 },
      { venue: 'NIBIRU Arena', name: 'Quavo', start: at(23, 25), end: at(25, 20), pull: 4 },
      { venue: 'NIBIRU Arena', name: 'Future', start: at(25, 20), end: at(26, 40), pull: 4.8 },
      { venue: 'NIBIRU Central Stage', name: 'Essence Stage', start: at(17), end: at(27), pull: 1.2 },
      { venue: 'NIBIRU Central Stage', name: 'Deliric + Silent Strike', start: at(21, 10), end: at(22, 15), pull: 1.6 },
      { venue: 'Berăria NIBIRU by Ursus', name: 'Scena DJ (Lucas, N’Amour DJ)', start: at(20), end: at(27), pull: 0.8 },
    ],
  },
];

// Zilele din HUD: fiecare scenariu fără și cu FLOW.
export const DAYS: { scenario: number; flow: boolean }[] = [
  { scenario: 0, flow: false },
  { scenario: 0, flow: true },
  { scenario: 1, flow: false },
  { scenario: 1, flow: true },
];

export const dayOf = (scenario: number, flow: boolean) => DAYS.findIndex((d) => d.scenario === scenario && d.flow === flow);

// ---- Atracția unui loc la un moment dat (08a §8) ----

// Maximul peste evenimentele locului: pull în [start, end), rampă liniară de la 0 în cele 30 de minute dinainte, altfel 0.
export function eventPull(events: SimEventDef[], venue: string, m: number): number {
  let pull = 0;
  for (const e of events) {
    if (e.venue !== venue) continue;
    if (m >= e.start && m < e.end) pull = Math.max(pull, e.pull);
    else if (m >= e.start - 30 && m < e.start) pull = Math.max(pull, (e.pull * (m - (e.start - 30))) / 30);
  }
  return pull;
}

// gust × ponderea categoriei / locurile din categorie × (la scene: atracția evenimentului). Scena fără eveniment = 0.
export function venueWeight(p: Persona, v: Venue, events: SimEventDef[], m: number): number {
  const w = (p.likes[v.cat] * CAT_SHARE[v.cat]) / CAT_COUNT[v.cat];
  return v.cat === 'scena' ? w * eventPull(events, v.name, m) : w;
}

// ---- Ziua și ceasul (08a §9) ----

export const DAY = { start: at(16), end: at(27), step: 5 };
export const STEPS = (DAY.end - DAY.start) / DAY.step; // 132: pasul 0 = 16:00, pasul 131 = 02:55

const two = (n: number) => String(n).padStart(2, '0');
export function clockOf(step: number): string {
  const m = DAY.start + step * DAY.step;
  return `${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`;
}

// ---- Ipotezele fixe (08a §10) ----

// Ieșirea (P1-1): 82 de oameni pe metru de culoar pe minut („debitul maxim după Fruin”; 09b îl atribuie ghidurilor
// SGSA / Still); mers 75 m/min până la poartă; „mai stai” propus când așteptarea la poartă trece de 10 min,
// pentru 20–30 min, nu în ultima jumătate de oră înainte de închidere.
export const EXIT = { flowPerM: 82, walkMPerMin: 75, stayOverWaitMin: 10, stayMin: [20, 30] as [number, number], noStayLastMin: 30 };

// Intrarea (REALISM): 600 de oameni pe oră pe bandă (Beyond the Pale 2023, capătul de jos; SGSA max. 660),
// 20 de benzi pe poartă (ipoteză); de la 90% din capacitatea totală intră unul doar când iese altul.
export const ENTRY = { perLanePerHour: 600, lanesPerGate: 20, fullShare: 0.9 };

// Mersul (REALISM): diagrama Weidmann.
export const WALKING = { freeMPerS: 1.25, gamma: 1.913, maxDensity: 5.4, minMPerS: 0.15 };

// Viteza de mers (m/min) la densitatea d (oameni pe m² utili).
export function walkSpeed(d: number): number {
  if (d <= 0) return WALKING.freeMPerS * 60;
  const v =
    WALKING.freeMPerS *
    (1 - Math.exp(-WALKING.gamma * (1 / Math.min(d, WALKING.maxDensity) - 1 / WALKING.maxDensity)));
  return Math.max(WALKING.minMPerS, v) * 60;
}

// Cât stă omul la coadă înainte să renunțe (minute, REALISM; ordinea după regula lui Maister). Ipoteze.
export const QUEUE_TOLERANCE_MIN: Record<Cat, number> = {
  scena: 0,
  experienta: 25,
  sport: 20,
  music: 10,
  food: 20,
  cafe: 10,
  fashion: 10,
  partener: 0,
};

// Toaletele (REALISM; Purple Guide): o cabină la 100 de femei, una la 500 de bărbați plus un pisoar la 150, public 50/50;
// o folosire ~3 min; omul merge după 2 băuturi (cafenea, bar, music spot) sau la 3 ore de la ultima vizită. O singură coadă.
export const TOILETS = { womenPer: 100, menPer: 500, urinalPer: 150, useMin: 3, afterDrinks: 2, everyMin: 180 };

// Așteptarea afișată (P1-2), doar food și cafe, doar afișare: ~2 min de servire la un stand care nu e plin;
// plafon 30 min (afișat „peste 30 de minute” ca valoarea 31).
export const WAIT = { serveMin: 2, maxMin: 30 };
