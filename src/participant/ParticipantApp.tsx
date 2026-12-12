// Rama aplicației de telefon (10c §3; textele: 12 §6.3).
import { useEffect, useState } from 'react';
import { zoneById } from '../../shared/fixture';
import type { Cat } from '../../shared/world';
import { TabBar, type Tab } from '../components/Phone';
import { useParticipant } from './data';
import { Deals } from './Deals';
import { Home } from './Home';
import { Info } from './Info';
import { MapPage } from './MapPage';
import { Story } from './Story';
import { Link, usePage, type Page } from './route';

// Ce arată fișa hărții: nimic, un stand (indexul lui), oferta sau „Ne întâlnim?”.
export type Sel = number | 'offer' | 'meet' | null;

type TabId = Exclude<Page, 'poveste'>;

// Sigla e desenată, nu scrisă, ca să arate la fel înainte să se încarce fonturile.
export function Logo() {
  return (
    <svg className="logo" viewBox="5 1 127 38" role="img" aria-label="FLOW">
      <g transform="skewX(-10) translate(8 0)">
        <path d="M8 34 L8 6 L23 6 M8 20 L20 20" />
        <path d="M36 6 L36 34 L49 34" />
        <ellipse cx="71" cy="20" rx="11.5" ry="14" />
        <path d="M94 6 L100 34 L107 14 L114 34 L120 6" />
        <path
          className="logo-wave"
          d="M64 17 C66.5 14.5 68.5 14.5 71 17 C73.5 19.5 75.5 19.5 78 17 M64 24 C66.5 21.5 68.5 21.5 71 24 C73.5 26.5 75.5 26.5 78 24"
        />
      </g>
    </svg>
  );
}

// Plusul din „Urgență” (și din al doilea buton, .btn-sos).
export function Plus() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 3 L15 3 L15 9 L21 9 L21 15 L15 15 L15 21 L9 21 L9 15 L3 15 L3 9 L9 9 Z" />
    </svg>
  );
}

const NAV: { to: Page; label: string }[] = [
  { to: 'acasa', label: 'Acasă' },
  { to: 'harta', label: 'Hartă' },
  { to: 'oferte', label: 'Oferte' },
  { to: 'poveste', label: 'Poveste' },
  { to: 'info', label: 'Info' },
];

export function ParticipantApp() {
  const p = useParticipant();
  const { page, go } = usePage();
  // Stările de mai jos sunt în memorie: un refresh le pierde.
  const [asking, setAsking] = useState(false);
  const [sel, setSel] = useState<Sel>(null);
  const [cat, setCat] = useState<Cat | null>(null);
  const [recRoute, setRecRoute] = useState(false);
  const [pickingVibe, setPickingVibe] = useState(false);

  const { state, error, notice } = p;
  // Traseul deschis aparține unei singure recomandări. Reset păstrează preferința.
  useEffect(() => {
    setRecRoute(false);
  }, [state?.rec?.option.id]);

  if (!state) {
    return (
      <main className="p-loading">
        <Logo />
        <p className="muted">{error ? `Nu pot ajunge la FLOW: ${error.message}` : 'Se încarcă…'}</p>
      </main>
    );
  }

  // Pune selecția, apoi schimbă pagina; nu pune intrare de istoric pentru fișă.
  const openMap = (s: Sel = null) => {
    setSel(s);
    go('harta');
  };

  const { me } = state;
  const zoneName = zoneById(me.zoneId).name;
  const hasMsg = !state.emergency && !!state.message && (!!state.rec || state.noAlternative || !me.vibe);
  const msgInSheet = page === 'harta' && sel === null && !me.help && !!me.vibe;

  const tabs: Tab<TabId>[] = [
    { id: 'acasa', label: 'Acasă', icon: 'home' },
    { id: 'harta', label: 'Hartă', icon: 'map' },
    { id: 'oferte', label: 'Oferte', icon: 'deals', dot: !!state.deal?.canClaim },
    { id: 'info', label: 'Info', icon: 'info' },
  ];

  return (
    <div className={`p-shell page-${page}`}>
      {/* tot ce e aici apare pe loc, fără animație, și rămâne pe ecran când derulezi */}
      <div className="p-top">
        <header className="p-bar">
          <div className="brand">
            <Link to="acasa" go={go}>
              <Logo />
            </Link>
            <span className="brand-note" title="Toate valorile sunt simulate pentru demo">
              simulat
            </span>
          </div>
          <nav className="p-nav" aria-label="Pagini">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} go={go} current={page === n.to}>
                {n.label}
              </Link>
            ))}
          </nav>
          <button
            className="sos-fab"
            aria-label="Urgență: cerere de ajutor către operator"
            disabled={!!me.help}
            onClick={() => setAsking(true)}
          >
            <Plus />
            Urgență
          </button>
        </header>

        <div className="p-live">
          {error && <p className="banner banner-warn">Conexiune întreruptă. Reîncerc…</p>}

          {state.emergency && (
            <section className="banner banner-emergency" role="alert">
              <h2>Mesaj de la organizator</h2>
              <p>{state.emergency}</p>
            </section>
          )}

          {asking && !me.help && (
            <section className="banner banner-emergency" role="alertdialog" aria-label="Cerere de ajutor">
              <h2>Ai nevoie de ajutor?</h2>
              <p>
                Trimitem operatorului zona în care ești ({zoneName}) și îți arătăm drumul spre cel mai apropiat punct de
                ajutor. Pentru o urgență gravă sună la 112.
              </p>
              <div className="actions">
                <button
                  className="btn btn-danger"
                  onClick={async () => {
                    await p.help(true);
                    setAsking(false);
                    go('harta');
                  }}
                >
                  Trimite cererea
                </button>
                <button className="btn btn-secondary" onClick={() => setAsking(false)}>
                  Renunță
                </button>
              </div>
            </section>
          )}

          {me.help && (
            <section className="banner banner-emergency" role="alert">
              <h2>Cerere de ajutor trimisă · {me.help.at}</h2>
              <p>
                {me.help.ack ? (
                  <>
                    Operatorul a preluat cererea și știe că ești în <strong>{zoneName}</strong>.
                  </>
                ) : (
                  <>
                    Operatorul a primit zona ta: <strong>{zoneName}</strong>.
                  </>
                )}{' '}
                Mergi la <strong>{me.help.point}</strong>, la {me.help.route.walkMin} min pe alei: drumul e pe hartă.
                Pentru o urgență gravă sună la 112.
              </p>
              <p className="muted small">Demonstrativ: locația este zona simulată, nu poziția reală a telefonului.</p>
              <div className="actions">
                {page !== 'harta' && (
                  <button className="btn btn-primary" onClick={() => go('harta')}>
                    Vezi drumul
                  </button>
                )}
                <button className="btn btn-secondary" onClick={() => p.help(false)}>
                  Anulează cererea
                </button>
              </div>
            </section>
          )}

          {hasMsg && !msgInSheet && (
            <section className="banner banner-msg" role="status">
              <h2>Mesaj de la organizator</h2>
              <p>{state.message}</p>
              {(state.rec || !me.vibe) && (
                <div className="actions">
                  {state.rec && (
                    <button
                      className="btn btn-primary"
                      onClick={() => {
                        setRecRoute(true);
                        openMap();
                      }}
                    >
                      Vezi alternativa
                    </button>
                  )}
                  {!me.vibe && (
                    <button
                      className="btn btn-primary"
                      onClick={() => {
                        setPickingVibe(true);
                        openMap();
                      }}
                    >
                      Alege un vibe
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {notice && (
            <p className="banner banner-warn" role="status">
              {notice}
            </p>
          )}
        </div>
      </div>

      <main className="p-main">
        {page === 'acasa' ? (
          <Home
            state={state}
            go={go}
            openMap={openMap}
            pickCat={(c) => {
              setCat(c);
              openMap();
            }}
            askHelp={() => setAsking(true)}
          />
        ) : page === 'oferte' ? (
          <Deals state={state} p={p} toMap={() => openMap('offer')} />
        ) : page === 'info' ? (
          <Info
            state={state}
            go={go}
            askHelp={() => setAsking(true)}
            pickVibe={() => {
              setPickingVibe(true);
              openMap();
            }}
          />
        ) : page === 'poveste' ? (
          <Story go={go} />
        ) : (
          <MapPage
            state={state}
            p={p}
            sel={sel}
            setSel={setSel}
            cat={cat}
            setCat={setCat}
            recRoute={recRoute}
            setRecRoute={setRecRoute}
            pickingVibe={pickingVibe}
            setPickingVibe={setPickingVibe}
          />
        )}
      </main>

      <TabBar tabs={tabs} current={page === 'poveste' ? null : page} onPick={go} />
    </div>
  );
}
