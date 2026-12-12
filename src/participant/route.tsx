// Rutarea aplicației de telefon, fără bibliotecă: History API (10b §1.2).
import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react';

export type Page = 'acasa' | 'harta' | 'oferte' | 'info' | 'poveste';

export const PATH: Record<Page, string> = {
  acasa: '/p',
  harta: '/p/harta',
  oferte: '/p/oferte',
  info: '/p/info',
  poveste: '/p/poveste',
};

export const TITLE: Record<Page, string> = {
  acasa: 'FLOW · NIBIRU, Costinești',
  harta: 'Harta și standurile · FLOW',
  oferte: 'Oferte · FLOW',
  info: 'Informații și siguranță · FLOW',
  poveste: 'Povestea FLOW',
};

// Din adresă în pagină: fără bara finală; orice drum necunoscut sub /p/ arată Acasă.
export function pageOf(pathname: string): Page {
  const p = pathname.replace(/\/$/, '');
  return (Object.keys(PATH) as Page[]).find((k) => PATH[k] === p) ?? 'acasa';
}

// ?pid=… rămâne lipit la fiecare navigare.
export const hrefOf = (page: Page) => PATH[page] + location.search;

// Cu ?pid= în adresă (telefoanele de probă) ultimul tab nu se citește și nu se scrie.
const own = () => !new URLSearchParams(location.search).has('pid');
const TAB_KEY = 'flow-tab';

function firstPage(): Page {
  if (location.pathname === '/p' && own()) {
    const saved = localStorage.getItem(TAB_KEY);
    if (saved === 'harta' || saved === 'oferte' || saved === 'info') {
      history.replaceState(history.state, '', hrefOf(saved));
      return saved;
    }
  }
  return pageOf(location.pathname);
}

export function usePage() {
  const [page, setPage] = useState<Page>(firstPage);

  useEffect(() => {
    const onPop = () => setPage(pageOf(location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    document.title = TITLE[page];
    if (own() && page !== 'poveste') localStorage.setItem(TAB_KEY, page);
  }, [page]);

  const go = useCallback((to: Page) => {
    if (pageOf(location.pathname) !== to) history.pushState(null, '', hrefOf(to));
    setPage(to);
    window.scrollTo(0, 0);
  }, []);

  return { page, go };
}

// Un element „a” adevărat. Primește doar to, go, className, current, children:
// orice alt atribut (de exemplu aria-label) se pierde (comportament cerut, 10c §3.4).
export function Link({
  to,
  go,
  className,
  current,
  children,
}: {
  to: Page;
  go: (p: Page) => void;
  className?: string;
  current?: boolean;
  children: ReactNode;
}) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    go(to);
  };
  return (
    <a href={hrefOf(to)} className={className} aria-current={current ? 'page' : undefined} onClick={onClick}>
      {children}
    </a>
  );
}
