/**
 * Configurația vizuală compactă. Sebastian poate cere revizii artistice schimbând doar valorile de aici.
 * Culorile de bază vin din sistemul de design FLOW (11-design-system §1.1, 09-harta §5–6).
 * Regula FLOW: o culoare, un singur rol. Verde/galben/roșu = DOAR starea zonelor.
 */
export const STYLE = {
  background: '#05050a',
  fog: { color: '#06060b', near: 1400, far: 3600 },

  ground: {
    outside: '#09090d', // un pic mai închis decât C.outside #0c0c11, pentru contrast cu incinta
    venue: '#1e1c26', // incinta (puțin mai închis decât C.ground #1c1b22, pentru noapte)
    venueEdge: '#2b2933', // C.groundEdge
    lawn: '#14301f',
    plaza: '#2c2935',
    beach: '#2b2823',
    sea: '#0a2536',
    seaEdge: '#2a6a8f',
    parking: '#14131a',
    camping: '#102018',
    road: '#1e1c24',
    roadEdge: '#0e0d12',
    alley: '#383444',
    alleyGlow: '#bce7ff', // aleile luminate: albastrul FLOW, foarte discret
    rail: '#3b3945',
    pier: '#4a4757',
    fence: '#8d88a0',
  },

  buildings: {
    house: { roof: '#24222c', side: '#15141a', window: '#f4d9a6' },
    outline: '#000000',
  },

  /** culorile de stare (tokens.css). Nu se folosesc decorativ. */
  status: ['#74ca3b', '#f5b83d', '#ff6a6a'] as const,
  flow: '#bce7ff', // identitatea FLOW: recomandări
  pink: '#ffa0d1',
  purple: '#c1a5fc',
  gold: '#ddbb63',
  /** comparația B − A: albastru = B mai puțini, roz = B mai mulți (nu culori de stare) */
  diff: { less: '#7fc8ff', more: '#ff8fd0', same: '#9a9a9a' },
  /** mișcarea observată (OD), distinctă de recomandări */
  movement: '#d6d0e8', // mișcarea observată în model: neutru, distinct de albastrul FLOW al recomandărilor
  crowd: { base: '#fff3e0', tintStrength: 0.55, size: 1.7 },
  spatialRamp: ['#241d4a', '#4a3d9a', '#8576e0', '#cdc6ff', '#ffffff'],

  light: {
    hemiSky: '#3a3f6b', hemiGround: '#0a0a10', hemiIntensity: 0.85,
    moon: '#b9c6ff', moonIntensity: 1.25,
    ambient: '#ffffff', ambientIntensity: 0.12,
  },
  bloom: { strength: 0.42, radius: 0.55, threshold: 0.72 },
  exposure: 1.05,
};

/**
 * ÎNĂLȚIMI ESTIMATE — ipoteze vizuale, NU măsurători. Amprentele (centru, lățime, adâncime, unghi) sunt măsurate pe
 * harta oficială (nibiru-facilitati.json); înălțimile de mai jos sunt alese pentru lizibilitate.
 * Documentate în docs/INALTIMI-ESTIMATE.md.
 */
export const ESTIMATED_HEIGHTS_M: Record<string, number> = {
  scena: 14,
  backstage: 3.5,
  arena: 2.5, // zidul arenei (spațiu deschis)
  berarie: 6, // cort
  hype: 7,
  lidl: 6.5,
  teatru: 9,
  medical: 4,
  wc: 3,
  info: 3.5,
  topup: 3,
  poarta: 6,
  vip: 3,
  roata: 32, // roata panoramică (diametru estimat)
  house: 7,
};

/** culorile pe categorie ale structurilor (fără verde și galben: acelea înseamnă stare) */
export const KIND_STYLE: Record<string, { roof: string; side: string; emissive?: string; emissiveIntensity?: number }> = {
  scena: { roof: '#2a1a2a', side: '#3a2438', emissive: '#ffa0d1', emissiveIntensity: 0.9 },
  backstage: { roof: '#3d3947', side: '#24222b' },
  arena: { roof: '#3a2438', side: '#2a1a28', emissive: '#ffa0d1', emissiveIntensity: 0.25 },
  berarie: { roof: '#4a4560', side: '#2f2b3a', emissive: '#f4d9a6', emissiveIntensity: 0.25 },
  hype: { roof: '#2a2633', side: '#1c1a22' },
  lidl: { roof: '#2d5a8c', side: '#1b3654', emissive: '#bce7ff', emissiveIntensity: 0.25 },
  teatru: { roof: '#3b2f5c', side: '#241b3a', emissive: '#c1a5fc', emissiveIntensity: 0.35 },
  medical: { roof: '#e8e6ee', side: '#8c8a96' },
  wc: { roof: '#2f5d7c', side: '#1b3648' },
  info: { roof: '#bce7ff', side: '#5b7d8f', emissive: '#bce7ff', emissiveIntensity: 0.4 },
  topup: { roof: '#ffa0d1', side: '#8c4f6f', emissive: '#ffa0d1', emissiveIntensity: 0.35 },
  poarta: { roof: '#4b4658', side: '#2a2732', emissive: '#bce7ff', emissiveIntensity: 0.5 },
  vip: { roof: '#3a3122', side: '#1f1a12', emissive: '#e9c46a', emissiveIntensity: 0.25 },
  piateta: { roof: '#46405a', side: '#2a2732' },
  parc: { roof: '#2a2732', side: '#1c1a22' },
  sport: { roof: '#262231', side: '#1c1a22' },
  roata: { roof: '#2a2732', side: '#1c1a22' },
};

/** culorile standurilor mici pe categorie (CAT_COLOR, 09-harta §6) */
export const CAT_COLOR: Record<string, string> = {
  scena: '#ffa0d1', experienta: '#e9e6f2', sport: '#e9e6f2', music: '#c1a5fc', food: '#ffa0d1', cafe: '#c1a5fc', fashion: '#bce7ff', partener: '#7fd6c8',
};

/**
 * Standurile 3D (src/buildings/shops.ts), paleta de noapte pe grupul din legenda oficială.
 * Corpurile: roz pal / prună ca pe harta oficială, întunecate pentru noapte (material luminat de lună).
 * Accentele (tejghele, vitrine, firme, fațade pe rânduri) sunt valori HDR (× `glowBoost`) ca să prindă bloom-ul;
 * mov (familia #8e2388) = mâncare, cafenea, bar; magenta (familia #e6379f) = fashion, parteneri; lavandă = restul.
 * Copertinele și țiglele în dungi sunt neiluminate (culoare proprie, sub pragul de bloom): dungi = culoare × [1, `stripeDark`].
 * DIMENSIUNILE standurilor sunt ESTIMĂRI (docs/INALTIMI-ESTIMATE.md), nu date.
 */
export const SHOP_STYLE = {
  body: { food: '#a77a95', cafe: '#9a7fa6', bar: '#7c6690', fashion: '#b08aa6', partener: '#8e4f80', altele: '#7d7698' },
  roof: { food: '#8f3f7c', cafe: '#7a2f86', bar: '#5c2c66', fashion: '#a23a7e', partener: '#b3337f', altele: '#4d4570' },
  glow: { food: '#c24fc0', cafe: '#b25ad6', bar: '#b04fd8', fashion: '#e6379f', partener: '#ff4fb0', altele: '#9c86d8' },
  stripe: { food: '#d070b4', cafe: '#b46ac8', bar: '#9a64c8', fashion: '#e65aa8', partener: '#e6379f', altele: '#9d8bd0' },
  window: { food: '#ffd2ec', cafe: '#f2d0ff', bar: '#ecd6ff', fashion: '#ffd6ee', partener: '#ffe0f2', altele: '#e4dcff' },
  cup: '#f2dcff',
  stripeDark: 0.42,
  /** multiplicatorul accentelor (> 1 = HDR, prinde bloom-ul de la pragul STYLE.bloom.threshold) */
  glowBoost: 3,
  /** interiorul luminat (vitrine, ghișee): sub prag, ca să nu „ardă” */
  windowBoost: 0.8,
  cupBoost: 1.6,
  /** pata de lumină de pe sol din fața standului (aditivă) */
  spill: 0.45,
  /** „respirația” luminilor care trece încet peste festival (0 = static; oprită la reducedMotion) */
  wave: 0.12,
  /** evidențierea unui stand (highlightShop): multiplicator pe instanțe + inelul pulsatil */
  highlight: { glow: 2.2, body: 1.7, ring: '#ffd6f0' },
};

/**
 * Modul HARTĂ (vedere de sus, noaptea): terenul devine o hartă plată, fără lumini, ca o hartă tipărită pe fond
 * întunecat. Culorile sunt cele AFIȘATE pe ecran (sRGB, fără tone mapping). 3D-ul își păstrează culorile din STYLE.
 * Regula FLOW rămâne: verde/galben/roșu = DOAR starea zonelor (peluzele sunt verde-turcoaz închis, nu verde de stare).
 */
export const MAP_STYLE = {
  ground: {
    outside: '#0a0a10', // în afara incintei: estompat, ca festivalul să iasă în față
    venue: '#1e1c2a', // incinta, puțin ridicată față de împrejurimi
    venueEdge: '#5f587c', // conturul incintei
    lawn: '#163a33', // peluzele: verde-turcoaz închis
    tree: '#1f5245',
    plaza: '#383150', // piațetele, distincte de alei
    alley: '#8a7ea0', // aleile din incintă: rețea lavandă caldă (echivalentul de noapte al aleilor crem din harta oficială)
    alleyOut: '#26242f', // aleile din afara incintei: discrete
    alleyGlow: '#f3eaff', alleyGlowOpacity: 0.16,
    beach: '#2a261f',
    sea: '#0c2a40',
    seaEdge: '#4593c4', seaEdgeOpacity: 0.55, // liniile de val, mai vizibile pe hartă
    parking: '#121119',
    camping: '#0f1914',
    road: '#18171f',
    roadEdge: '#0c0c11',
    rail: '#1e1d26',
    pier: '#2c2a37',
    wreck: '#2a1c17',
    ruins: '#1b1a18',
    house: '#141319', // casele din oraș: turtite și estompate
    fence: '#a59ec0', fenceOpacity: 0.5,
    pathLightsOpacity: 0.35,
  },
  /**
   * clădirile festivalului rămân iluminate și pe hartă, dar mai clare: lumina ambientală (3D: STYLE.light.ambientIntensity)
   * și expunerea (3D: STYLE.exposure) cresc, altfel acoperișurile închise văzute de sus par găuri negre.
   * Terenul hărții nu e afectat (culorile lui sunt fixe).
   */
  ambient: 0.9,
  exposure: 1.8,
  /** umplerea zonelor pe hartă: culoarea = starea, opacitatea crește cu ocuparea (base + perPct × procent/100) */
  zoneFill: { base: 0.05, perPct: 0.17, max: 0.28 },
  /** banda luminoasă de pe interiorul conturului (peretele de lumină „culcat”), lățime în m */
  zoneGlow: { opacity: 0.5, minWidth: 4, maxWidth: 9 },
  /** particulele mulțimii, văzute de sus: mai mici și cu margine netă */
  crowdSize: 0.72,
  /** durata tranziției Hartă ↔ 3D (s), egală cu zborul camerei între moduri; instantanee la „mișcare redusă” */
  transition: 1.0,
};
