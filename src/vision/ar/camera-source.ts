/**
 * Camera: pornită doar la cererea explicită a utilizatorului, camera din spate implicit, comutare între camere,
 * oprire completă la ieșire. Erorile sunt clasificate pentru mesaje clare în română.
 * Imaginile rămân în browser: nu se înregistrează, nu se încarcă nicăieri.
 */

export type CameraErrorKind = 'insecure' | 'unsupported' | 'denied' | 'notfound' | 'busy' | 'overconstrained' | 'ended' | 'unknown';

export class CameraError extends Error {
  constructor(readonly kind: CameraErrorKind, message: string) { super(message); this.name = 'CameraError'; }
}

export const CAMERA_MESSAGES: Record<CameraErrorKind, { title: string; help: string }> = {
  insecure: { title: 'Camera are nevoie de o conexiune securizată', help: 'Browserul dă acces la cameră doar pe HTTPS sau pe localhost. Pe telefon, deschide adresa https://… din instrucțiunile AR (nu http://).' },
  unsupported: { title: 'Browserul nu oferă acces la cameră', help: 'Încearcă Chrome (Android) sau Safari (iPhone), în versiune recentă. Modul 3D funcționează și fără cameră.' },
  denied: { title: 'Permisiunea pentru cameră a fost refuzată', help: 'Deschide setările site-ului în browser (iconița de lângă adresă) → Cameră → Permite, apoi apasă „Reîncearcă”.' },
  notfound: { title: 'Nu am găsit nicio cameră', help: 'Verifică dacă dispozitivul are cameră și dacă nu e dezactivată din setările sistemului.' },
  busy: { title: 'Camera e folosită de altă aplicație', help: 'Închide aplicațiile care folosesc camera (apel video, altă filă) și reîncearcă.' },
  overconstrained: { title: 'Camera nu acceptă setările cerute', help: 'Reîncearcă: aplicația va cere o rezoluție mai mică.' },
  ended: { title: 'Camera s-a oprit', help: 'Fluxul camerei s-a întrerupt (cameră deconectată sau preluată de altă aplicație). Reîncearcă.' },
  unknown: { title: 'Camera nu a putut porni', help: 'Reîncearcă. Dacă problema persistă, deschide diagnosticul camerei.' },
};

export function cameraSupport() {
  const secure = typeof window !== 'undefined' && window.isSecureContext === true;
  const md = typeof navigator !== 'undefined' && !!navigator.mediaDevices;
  const gum = md && typeof navigator.mediaDevices.getUserMedia === 'function';
  return { secure, mediaDevices: md, getUserMedia: gum };
}

function classify(e: unknown): CameraError {
  const name = (e as { name?: string })?.name ?? '';
  const msg = (e as Error)?.message ?? String(e);
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return new CameraError('denied', msg);
  if (name === 'SecurityError') return new CameraError(window.isSecureContext ? 'denied' : 'insecure', msg);
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return new CameraError('notfound', msg);
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return new CameraError('busy', msg);
  if (name === 'OverconstrainedError') return new CameraError('overconstrained', msg);
  return new CameraError('unknown', msg);
}

export interface CameraInfo { label: string; width: number; height: number; facing: string; deviceId: string }

export class CameraSource {
  readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private deviceId: string | null = null;
  onEnded: (() => void) | null = null;

  constructor(video?: HTMLVideoElement) {
    this.video = video ?? document.createElement('video');
    this.video.playsInline = true; this.video.muted = true; this.video.autoplay = true;
    this.video.setAttribute('playsinline', ''); this.video.setAttribute('muted', '');
  }

  get active() { return !!this.stream; }

  /** pornește camera; implicit cea din spate („environment”) */
  async start(opts: { deviceId?: string | null; lowRes?: boolean } = {}): Promise<CameraInfo> {
    const sup = cameraSupport();
    if (!sup.secure) throw new CameraError('insecure', 'context nesecurizat');
    if (!sup.getUserMedia) throw new CameraError('unsupported', 'getUserMedia lipsește');
    this.stop();
    const size = opts.lowRes ? { width: { ideal: 640 }, height: { ideal: 480 } } : { width: { ideal: 1280 }, height: { ideal: 720 } };
    const video: MediaTrackConstraints = opts.deviceId ? { deviceId: { exact: opts.deviceId }, ...size } : { facingMode: { ideal: 'environment' }, ...size };
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video, audio: false }); }
    catch (e) {
      const err = classify(e);
      if (err.kind === 'overconstrained' && !opts.lowRes) return this.start({ ...opts, lowRes: true });
      throw err;
    }
    this.stream = stream;
    const track = stream.getVideoTracks()[0];
    track.addEventListener('ended', () => { if (this.stream === stream) this.onEnded?.(); });
    this.video.srcObject = stream;
    try { await this.video.play(); } catch { /* unele browsere pornesc redarea singure */ }
    await new Promise<void>((res) => { if (this.video.videoWidth) res(); else this.video.addEventListener('loadedmetadata', () => res(), { once: true }); });
    const s = track.getSettings();
    this.deviceId = s.deviceId ?? null;
    return { label: track.label || 'cameră', width: this.video.videoWidth, height: this.video.videoHeight, facing: s.facingMode ?? '—', deviceId: this.deviceId ?? '' };
  }

  /** camerele disponibile (etichetele apar doar după acordarea permisiunii) */
  async list(): Promise<MediaDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch { return []; }
  }

  /** trece la următoarea cameră (dacă există mai multe) */
  async next(): Promise<CameraInfo | null> {
    const cams = await this.list();
    if (cams.length < 2) return null;
    const i = cams.findIndex((c) => c.deviceId === this.deviceId);
    const nextCam = cams[(i + 1) % cams.length];
    return this.start({ deviceId: nextCam.deviceId });
  }

  /** oprește complet camera (indicatorul de cameră al sistemului se stinge) */
  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.pause();
    this.video.srcObject = null;
  }
}
