// Tipurile demo-ului live (05 §1). Numele câmpurilor ajung în JSON și în teste.

export type ZoneId = 'center' | 'arena' | 'beraria' | 'parc' | 'planete' | 'partners' | 'gate';
export type Status = 'liber' | 'aglomerat' | 'foarte';
export type Vibe = 'pop' | 'party' | 'relax' | 'adrenalina';
export type Phase = 'idle' | 'inflow' | 'redirect' | 'partners_busy' | 'results';
export type Decision = 'pending' | 'approved' | 'rejected';
export type Source = 'ai' | 'rules';
export type Trend = 'up' | 'flat' | 'down';
export type Point = [number, number];

export interface ZoneDef {
  id: ZoneId;
  name: string;
  short: string;
  x: number;
  y: number;
  r: number;
  cap: number;
  m2: number;
  labelDir: 'top' | 'bottom' | 'left' | 'right' | 'center';
}

export interface ZoneState {
  id: ZoneId;
  density: number;
  status: Status;
  trend: Trend;
  forecast10: number;
}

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
  claimedAt: string;
  scannedAt?: string;
}

export interface AlertFacts {
  zoneId: ZoneId;
  density: number;
  slope: number;
  forecast10: number;
  eventName: string;
  eventTime: string;
  minutesToEvent: number;
}

export interface RedirectPlan<Id = ZoneId> {
  move: number;
  notify: number;
  capped: 'aplicatie' | 'loc' | null;
  split: { id: Id; share: number }[];
}

export interface Alert {
  facts: AlertFacts;
  summary: string;
  source: Source;
  decision: Decision;
  publicMessage: string;
  plan: RedirectPlan;
}

export interface Rec {
  vibe: Vibe;
  optionId: string;
  explanation: string;
  source: Source;
}

export type OfferStatus = 'off' | 'active' | 'paused_auto';

export interface Offer {
  status: OfferStatus;
  pausedReason?: string;
}

export interface Results {
  decision: Decision;
  peakWith: number;
  peakWithout: number;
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
  zones: ZoneState[];
  me: { zoneId: ZoneId; vibe: Vibe | null; help: HelpView | null };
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
}

export interface OpsState {
  simulated: true;
  phase: Phase;
  clock: string;
  zones: ZoneState[];
  emergency: boolean;
  alert: Alert | null;
  ai: 'idle' | 'pending' | 'ai' | 'rules';
  aiNote: string | null;
  recs: Rec[];
  offer: Offer;
  claims: Claim[];
  participants: number;
  help: { pid: string; zoneId: ZoneId; at: string; ack: boolean; point: string }[];
  results: Results | null;
  log: SimEvent[];
  publicUrl: string;
}
