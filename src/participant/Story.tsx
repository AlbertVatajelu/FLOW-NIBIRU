// Pagina Povestea, /p/poveste (10c §4.6). Textul e în storyText.ts.
import { SimBadge } from '../components/Status';
import { Link, type Page } from './route';
import { useReveal, useScrollProgress } from './scroll';
import { CHAPTERS, REASONS, STORY_HEAD } from './storyText';

export function Story({ go }: { go: (p: Page) => void }) {
  useReveal();
  const spine = useScrollProgress();

  return (
    <div className="p-page story">
      <header className="story-head">
        <p className="eyebrow">{STORY_HEAD.eyebrow}</p>
        <h1 className="display h-story">
          Cum am ajuns <span className="wide">aici.</span>
        </h1>
        <p className="story-lead">{STORY_HEAD.lead}</p>
      </header>

      <div className="spine" ref={spine}>
        <span className="spine-fill" />
        {CHAPTERS.map((c, i) => (
          <section key={c.title} className="chapter" data-rv>
            <p className="eyebrow chapter-n">Capitolul {i + 1}</p>
            <h2 className="display h-chapter">{c.title}</h2>

            {c.text && <p>{c.text}</p>}

            {c.model && (
              <>
                <dl className="model">
                  {c.model.map((m) => (
                    <div key={m.value}>
                      <dd>{m.value}</dd>
                      <dt>
                        {m.label}
                        {!m.good && <em> · mai slab</em>}
                      </dt>
                    </div>
                  ))}
                </dl>
                <p className="muted small">
                  <SimBadge /> {c.modelNote}
                </p>
                {c.table && (
                  <div className="model-table">
                    <table>
                      <thead>
                        <tr>
                          {c.table.head.map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {c.table.rows.map((r) => (
                          <tr key={r[0]}>
                            <th>{r[0]}</th>
                            {r.slice(1).map((v, k) => (
                              <td key={k}>{v}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}

            {c.facts && (
              <ul className="facts">
                {c.facts.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      <section className="chapter" data-rv>
        <p className="eyebrow">De ce FLOW</p>
        <h2>
          Prima oară aici <span className="open-in">sau a zecea.</span>
        </h2>
        <ul className="reasons">
          {REASONS.map((r) => (
            <li key={r.title}>
              <strong>{r.title}</strong>
              {r.text}
            </li>
          ))}
        </ul>
      </section>

      <footer className="story-end" data-rv>
        <h2>
          Restul se scrie <span className="open-in">în stațiune.</span>
        </h2>
        <Link to="harta" go={go} className="btn btn-primary">
          Vezi harta
        </Link>
        <Link to="info" go={go} className="btn btn-secondary">
          Informații și siguranță
        </Link>
      </footer>
    </div>
  );
}
