export type Route =
  | { view: 'submit' }
  | { view: 'sponsor' }
  | { view: 'detail'; id: number }
  | { view: 'gallery' }
  | { view: 'admin' };

export function route(path: string, search = ''): Route {
  // Older README links opened sponsorship inside the request form.
  if (path === '/sponsor' || (path === '/submit' && new URLSearchParams(search).get('mode') === 'support')) {
    return { view: 'sponsor' };
  }
  if (path === '/submit') return { view: 'submit' };
  if (path === '/admin') return { view: 'admin' };
  // /idea/:id is the legacy path (pre-Task-24), kept working alongside /item/:id.
  const m = path.match(/^\/(?:idea|item)\/(\d+)$/);
  if (m) return { view: 'detail', id: parseInt(m[1], 10) };
  return { view: 'gallery' };
}

export function routeHref(path: string): string {
  const target = new URL(path, window.location.origin);
  const lang = new URLSearchParams(window.location.search).get('lang');
  if ((lang === 'zh' || lang === 'en') && !target.searchParams.has('lang')) {
    target.searchParams.set('lang', lang);
  }
  return target.pathname + target.search + target.hash;
}

export function navigate(path: string, state: unknown = null): void {
  history.pushState(state, '', routeHref(path));
  window.dispatchEvent(new Event('routechange'));
}

export function followRoute(event: MouseEvent, path: string, state?: unknown): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(path, state);
}

export function currentRoute(): Route {
  return route(window.location.pathname, window.location.search);
}

window.addEventListener('popstate', () => window.dispatchEvent(new Event('routechange')));
