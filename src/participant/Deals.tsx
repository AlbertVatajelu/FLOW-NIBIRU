// Pagina Oferte, /p/oferte, și fișa ofertei (10c §4.4; textele: 12 §6.6).
import { zoneById } from '../../shared/fixture';
import type { PublicState } from '../../shared/types';
import { QrCard } from '../components/Cards';
import { StatusChip } from '../components/Status';
import type { Participant } from './data';

// Aceeași fișă și pe hartă; acolo fără acțiunea spre hartă (toMap lipsește).
export function DealCard({ state, p, toMap }: { state: PublicState; p: Participant; toMap?: () => void }) {
  const { deal } = state;

  // Mod urgență: serverul nu trimite oferta, chiar dacă aveai cod.
  if (!deal) {
    return (
      <div className="deal">
        <span className="eyebrow">FLOW Deals</span>
        <p className="muted">Ofertele sunt suspendate. Urmează mesajul organizatorului.</p>
      </div>
    );
  }

  if (!deal.claim && !deal.canClaim) {
    return (
      <div className="deal">
        <span className="eyebrow eyebrow-offer">FLOW Deals</span>
        <h2>Nicio ofertă activă acum</h2>
        {deal.reason && deal.reason !== 'Nicio ofertă activă acum.' && <p>{deal.reason}</p>}
        <p className="muted">Când apare una, o vezi aici și pe hartă, iar tabul Oferte primește un punct.</p>
      </div>
    );
  }

  const stand = state.zones.find((z) => z.id === deal.zoneId)!;
  const there = state.me.zoneId === deal.zoneId;
  return (
    <div className="deal" aria-live="polite">
      <span className="eyebrow eyebrow-offer">Ofertă · sponsor demo</span>
      <h2>{deal.sponsor}</h2>
      <p className="rec-meta">
        {zoneById(deal.zoneId).name} <StatusChip status={stand.status} />
        {deal.route && <strong className="walk">{deal.route.walkMin} min pe alei</strong>}
      </p>
      <p className="deal-title">{deal.title}</p>

      {!deal.claim ? (
        <>
          <p className="muted small">Oferta este activă cât timp zona standului rămâne liberă.</p>
          <div className="actions">
            <button className="btn btn-primary" onClick={p.claim}>
              Revendică oferta
            </button>
            {toMap && (
              <button className="btn btn-secondary" onClick={toMap}>
                Vezi pe hartă
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <QrCard value={`FLOW-DEMO:${deal.claim.code}`} caption={deal.claim.code} size={132} />
          <p className="muted small center">Cod demonstrativ. Arată-l la stand.</p>
          {deal.claim.scannedAt ? (
            <p className="banner banner-ok">Cod scanat la {deal.claim.scannedAt}. Poftă bună!</p>
          ) : (
            <div className="actions">
              {toMap && !there && (
                <button className="btn btn-primary" onClick={toMap}>
                  Vezi traseul
                </button>
              )}
              <button
                className={`btn ${toMap && !there ? 'btn-secondary' : 'btn-primary'}`}
                onClick={() => p.arrived('deal')}
              >
                Am ajuns
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function Deals({ state, p, toMap }: { state: PublicState; p: Participant; toMap: () => void }) {
  return (
    <div className="p-page p-narrow">
      <h1 className="display h-page">Oferte</h1>
      <p className="muted">
        Doar la standuri din zone „Liber”, ca să te tragă spre locurile cu loc. Niciuna cât ești într-o zonă foarte
        aglomerată.
      </p>
      <section className="card">
        <DealCard state={state} p={p} toMap={toMap} />
      </section>
    </div>
  );
}
