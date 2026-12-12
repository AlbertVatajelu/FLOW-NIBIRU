// „Găsește un prieten” pe /p: partajarea locației (opt-in), legarea prin cod, prietenul pe hartă și locul de
// întâlnire, același pe ambele telefoane.
import { useState } from 'react';
import { zoneById } from '../../shared/fixture';
import type { PublicState } from '../../shared/types';
import type { Participant } from './data';

export function FriendCard({ state, p }: { state: PublicState; p: Participant }) {
  const { share, code, paired, friend, meet } = state.friend;
  const [typed, setTyped] = useState('');

  if (!share) {
    return (
      <div className="meet">
        <span className="eyebrow eyebrow-friend">Găsește un prieten</span>
        <h2>Vă vedeți pe hartă tot timpul</h2>
        <p className="muted">
          Dacă vă pierdeți, FLOW alege un loc liber între voi și vă trimite pe amândoi acolo, fiecare cu drumul lui.
        </p>
        <button className="btn btn-primary" onClick={() => p.share(true)}>
          Partajează locația în NIBIRU
        </button>
        <p className="muted small">
          Merge doar dacă amândoi partajați locația. O vede doar prietenul legat, iar tu o oprești oricând. În prototip,
          locația ta e poziția omului tău din simulare.
        </p>
      </div>
    );
  }

  const stop = (
    <button className="btn btn-ghost" onClick={() => p.share(false)}>
      Oprește partajarea
    </button>
  );

  if (!paired) {
    return (
      <div className="meet">
        <span className="eyebrow eyebrow-friend">Găsește un prieten</span>
        <h2>
          Codul tău: <span className="code">{code}</span>
        </h2>
        <p className="muted">Dă-i codul prietenului sau scrie aici codul lui. Și el trebuie să partajeze locația.</p>
        <form
          className="fr-form"
          onSubmit={(e) => {
            e.preventDefault();
            void p.pair(typed);
          }}
        >
          <label className="pick-area">
            Codul prietenului
            <input
              value={typed}
              maxLength={4}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setTyped(e.target.value.toUpperCase())}
            />
          </label>
          <button className="btn btn-primary" type="submit" disabled={typed.trim().length !== 4}>
            Leagă
          </button>
        </form>
        {stop}
      </div>
    );
  }

  if (meet && !meet.found) {
    return (
      <div className="meet" aria-live="polite">
        <span className="eyebrow eyebrow-friend">
          {meet.why === 'auto' ? 'V-ați pierdut' : 'Ne-am pierdut'} · loc de întâlnire de la {meet.at}
        </span>
        <h2>{meet.venue}</h2>
        <p className="rec-meta">{zoneById(meet.zoneId).name} · zonă liberă când a fost aleasă</p>
        <dl className="times">
          <div>
            <dt>Tu</dt>
            <dd>{meet.arrived ? 'ai ajuns' : meet.mine !== null ? `${meet.mine} min` : '–'}</dd>
          </div>
          <div>
            <dt>Prietenul</dt>
            <dd>{meet.friendArrived ? 'a ajuns' : meet.theirs !== null ? `${meet.theirs} min` : '–'}</dd>
          </div>
        </dl>
        <div className="actions">
          <button className="btn btn-primary" disabled={meet.arrived} onClick={() => p.arrived('meet')}>
            {meet.arrived ? 'Îl aștepți pe prieten' : 'Am ajuns'}
          </button>
          {stop}
        </div>
        <p className="muted small">Același loc și aceeași oră apar și pe telefonul prietenului, cu drumul lui.</p>
      </div>
    );
  }

  return (
    <div className="meet" aria-live="polite">
      <span className="eyebrow eyebrow-friend">Găsește un prieten</span>
      {meet?.found && <p className="rec-note">V-ați găsit la {meet.venue}.</p>}
      <h2>
        {!friend
          ? 'Prietenul e legat'
          : friend.zoneId === state.me.zoneId
            ? 'Prietenul e în zona ta'
            : `Prietenul e la ${zoneById(friend.zoneId).name}`}
      </h2>
      <p className="muted">
        {!friend
          ? 'Îl vezi pe hartă după ce pornește simularea.'
          : friend.walkMin !== null
            ? `${friend.walkMin} min de mers până la el. Îl vezi pe hartă cu inelul auriu.`
            : 'Îl vezi pe hartă cu inelul auriu.'}
      </p>
      <div className="actions">
        {friend && (
          <button className="btn btn-primary" onClick={() => p.lost()}>
            Ne-am pierdut
          </button>
        )}
        {stop}
      </div>
      <p className="muted small">Dacă ajungeți departe unul de altul, FLOW vă propune singur un loc de întâlnire.</p>
    </div>
  );
}
