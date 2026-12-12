// Tipurile demo-ului live (05 §1). Numele câmpurilor ajung în JSON și în teste.

// Id-urile celor 14 zone din simularea pe zile (AREAS, shared/world.ts).
export type ZoneId = string;
export type Status = 'liber' | 'aglomerat' | 'foarte';
export type Vibe = 'pop' | 'party' | 'relax' | 'adrenalina';
export type Phase = 'idle' | 'running' | 'results';
export type Source = 'ai' | 'rules';
export type Trend = 'up' | 'flat' | 'down';
export type Point = [number, number];
export type OfferStatus = 'off' | 'active' | 'paused_auto';

// O zonă pe harta demo-ului: dreptunghiul din AREAS (centrul x, y; w, h), cu r = jumătate din latura mică.
export interface ZoneDef {
  id: ZoneId;
  name: string;
  short: string;
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  cap: number;
  m2: number;
  labelDir: 'top' | 'bottom' | 'left' | 'right' | 'center';
}

// density = estimarea văzută de FLOW (%); people = oamenii simulați; forecast = prognoza pe 15 minute (%).
export interface ZoneState {
  id: ZoneId;
  density: number;
  people: number;
  status: Status;
  trend: Trend;
  forecast: number;
}

// Un loc din simulare, ca recomandare pe telefon.
export interface Option {
  id: string;
  name: string;
  kind: 'artist' | 'activity';
  zoneId: ZoneId;
  genre: string;
  vibes: Vibe[];
  time: string;
  note?: string;
}

export interface RouteView {
  from: ZoneId;
  to: ZoneId;
  points: Point[];
  walkMin: number;
}

export interface Claim {
  code: string;
  participantId: string;
  venue: string;
  claimedAt: string;
  scannedAt?: string;
}

// Datele unei alerte, la momentul în care așteaptă operatorul.
export interface AlertFacts {
  zoneId: ZoneId;
  density: number;
  slope: number;
  forecast: number;
  eventName: string | null;
  eventTime: string | null;
  minutesToEvent: number | null;
}

export interface RedirectPlan<Id = ZoneId> {
  move: number;
  notify: number;
  capped: 'aplicatie' | 'loc' | null;
  split: { id: Id; share: number }[];
}

// O alertă care așteaptă decizia. queued: decizia dată, aplicată la pasul următor al simulării.
export interface PendingAlert {
  facts: AlertFacts;
  since: string;
  summary: string;
  source: Source;
  queued: 'approve' | 'reject' | null;
}

// O alertă aprobată, cu planul calculat de motor și ce s-a întâmplat.
export interface SentAlert {
  zoneId: ZoneId;
  at: string;
  plan: RedirectPlan;
  notified: number;
  followers: number;
  open: boolean;
}

export interface Rec {
  vibe: Vibe;
  optionId: string;
  explanation: string;
  source: Source;
}

// Vârfurile din zonele cu alertă, de la preluare: rularea live față de aceeași zi fără FLOW (același motor).
export interface Results {
  from: string;
  to: string;
  rows: { zoneId: ZoneId; with: number; without: number }[];
  approved: number;
  rejected: number;
  claimed: number;
  scanned: number;
  followed: number;
}

export interface SimEvent {
  clock: string;
  text: string;
}

export interface HelpView {
  at: string;
  ack: boolean;
  point: string;
  route: RouteView;
}

export interface PublicState {
  simulated: true;
  phase: Phase;
  clock: string;
  scenario: number;
  zones: ZoneState[];
  // linked: telefonul are deja omul lui din simulare; arrived: locul recomandării la care a ajuns.
  me: { zoneId: ZoneId; vibe: Vibe | null; help: HelpView | null; linked: boolean; arrived: string | null };
  emergency: string | null;
  message: string | null;
  rec: { option: Option; explanation: string; source: Source; route: RouteView } | null;
  noAlternative: boolean;
  deal: {
    sponsor: string;
    title: string;
    zoneId: ZoneId;
    canClaim: boolean;
    reason: string | null;
    claim: Claim | null;
    route: RouteView | null;
  } | null;
  results: Results | null;
  friend: FriendState;
}

// „Găsește un prieten”: merge doar cu partajarea locației pornită (opt-in) la amândoi. Prietenul se vede doar ca zonă
// și minute de mers, niciodată prin identitatea lui. Locul de întâlnire e același pe ambele telefoane.
export interface FriendState {
  share: boolean;
  code: string | null; // codul meu, cât timp partajez
  paired: boolean;
  friend: { zoneId: ZoneId; walkMin: number | null } | null;
  meet: {
    venue: string;
    zoneId: ZoneId;
    at: string;
    why: 'auto' | 'button';
    route: RouteView;
    mine: number | null;
    theirs: number | null;
    arrived: boolean;
    friendArrived: boolean;
    found: boolean;
  } | null;
}

export interface OpsState {
  simulated: true;
  phase: Phase;
  clock: string;
  scenario: number;
  handover: string;
  zones: ZoneState[];
  emergency: boolean;
  offers: boolean;
  pending: PendingAlert[];
  sent: SentAlert[];
  ai: 'idle' | 'pending' | 'ai' | 'rules';
  aiNote: string | null;
  deals: { venue: string; zoneId: ZoneId; codes: number }[];
  claims: Claim[];
  participants: number;
  phones: number;
  help: { pid: string; zoneId: ZoneId; at: string; ack: boolean; point: string }[];
  results: Results | null;
  log: SimEvent[];
  publicUrl: string;
}
