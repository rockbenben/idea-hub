export type Route =
  | { view: 'submit' }
  | { view: 'detail'; id: number }
  | { view: 'gallery' }
  | { view: 'admin' };

export function route(path: string): Route {
  if (path === '/submit') return { view: 'submit' };
  if (path === '/admin') return { view: 'admin' };
  // /idea/:id is the legacy path (pre-Task-24), kept working alongside /item/:id.
  const m = path.match(/^\/(?:idea|item)\/(\d+)$/);
  if (m) return { view: 'detail', id: parseInt(m[1], 10) };
  return { view: 'gallery' };
}

export function navigate(path: string, state: unknown = null): void {
  // A shared ?lang= link should keep its language while the visitor moves around the SPA.
  const lang = new URLSearchParams(window.location.search).get('lang');
  if (lang && path.startsWith('/') && !/[?&]lang=/.test(path)) {
    path += `${path.includes('?') ? '&' : '?'}lang=${lang}`;
  }
  history.pushState(state, '', path);
  window.dispatchEvent(new Event('routechange'));
}

export function currentRoute(): Route {
  return route(window.location.pathname);
}

window.addEventListener('popstate', () => window.dispatchEvent(new Event('routechange')));
