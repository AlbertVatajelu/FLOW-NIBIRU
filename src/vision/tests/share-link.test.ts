import { describe, expect, it } from 'vitest';
import { buildShareUrl, decodeLayers, encodeLayers, isLocalHost, parseShareParams, shareParams } from '../core/share-link';
import { initialState } from '../core/state';
import { DEFAULT_LAYERS } from '../core/types';
import { qrSvg } from '../ui/share-qr';

describe('linkul „deschide pe telefon” (butonul QR)', () => {
  const base = initialState({ seed: 2030, step: 76, variant: 'B' });

  it('dus-întors: telefonul pornește la același moment', () => {
    const st = initialState({ seed: 2031, step: 91, variant: 'A', selectedZone: 'sport', layers: { ...DEFAULT_LAYERS, movement: true, labels: false } });
    const back = parseShareParams(shareParams(st, 'ar').toString());
    expect(back).toEqual({ initialSeed: 2031, initialStep: 91, initialVariant: 'A', initialMode: 'ar', initialZone: 'sport', initialLayers: { movement: true, labels: false } });
  });

  it('starea implicită dă un link scurt (fără zonă și fără straturi)', () => {
    expect(shareParams(base, 'ar').toString()).toBe('mode=ar&seed=2030&step=76&v=B');
    expect(shareParams(base, '3d').get('mode')).toBe('3d');
  });

  it('zona deselectată se transmite ca „none”', () => {
    const p = shareParams({ ...base, selectedZone: null });
    expect(p.get('zone')).toBe('none');
    expect(parseShareParams(p).initialZone).toBeNull();
  });

  it('straturile: doar diferențele; prognoza nu se transmite', () => {
    expect(encodeLayers(DEFAULT_LAYERS)).toBe('');
    expect(encodeLayers({ ...DEFAULT_LAYERS, heatmap: true, crowd: false, forecast: true })).toBe('~crowd,heatmap');
    expect(decodeLayers('heatmap,~crowd,forecast,nimic')).toEqual({ heatmap: true, crowd: false });
    expect(decodeLayers('')).toBeUndefined();
  });

  it('valorile greșite sunt ignorate', () => {
    expect(parseShareParams('seed=abc&step=-3&v=C&mode=vr&zone=<script>&L=x')).toEqual({});
    expect(parseShareParams('step=12.5').initialStep).toBeUndefined();
    expect(parseShareParams('mode=map').initialMode).toBe('map');
  });

  it('pe localhost QR-ul arată spre serverul din rețea, altfel spre pagina însăși', () => {
    const p = shareParams(base);
    expect(isLocalHost('localhost')).toBe(true);
    expect(isLocalHost('127.0.0.1')).toBe(true);
    expect(isLocalHost('[::1]')).toBe(true);
    expect(isLocalHost('192.168.1.20')).toBe(false);
    const vercel = buildShareUrl({ origin: 'https://flow-vision-sigma.vercel.app', pathname: '/', hostname: 'flow-vision-sigma.vercel.app' }, p);
    expect(vercel).toEqual({ url: 'https://flow-vision-sigma.vercel.app/?mode=ar&seed=2030&step=76&v=B', via: 'page' });
    const local = { origin: 'http://localhost:5188', pathname: '/', hostname: 'localhost' };
    expect(buildShareUrl(local, p, 'https://192.168.1.20:5189/')).toEqual({ url: 'https://192.168.1.20:5189/?mode=ar&seed=2030&step=76&v=B', via: 'lan' });
    expect(buildShareUrl(local, p, null)).toEqual({ url: null, via: 'none' });
  });

  it('codul QR: SVG pătrat, alb-negru, cu zonă de liniște', async () => {
    const { svg, modules } = await qrSvg('https://flow-vision-sigma.vercel.app/?mode=ar&seed=2030&step=76&v=B&zone=sport&L=movement,~labels');
    expect(modules).toBeGreaterThanOrEqual(25);
    expect(modules).toBeLessThanOrEqual(57);
    expect(svg).toContain(`viewBox="0 0 ${modules + 6} ${modules + 6}"`);
    expect(svg).toMatch(/<path d="M\d/);
  });
});
