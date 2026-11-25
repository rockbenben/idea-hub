import './fonts.css';
import './styles.css';
import { h } from './dom';
import { t, getLang, setLang, syncLang } from './i18n';
import { currentRoute, followRoute, routeHref, type Route } from './router';

const app = document.getElementById('app')!;
const DEFAULT_TITLE = document.title;
const toastStatus = h('div', { class: 'visually-hidden', role: 'status' });
document.body.appendChild(toastStatus);
let toastTimer: ReturnType<typeof setTimeout>;

/** Route-specific tab title; omit the suffix to restore the bilingual site title. */
export function setPageTitle(suffix?: string): void {
  document.title = suffix ? `${suffix} · ${t('nav.brand')}` : DEFAULT_TITLE;
}

export function showToast(msg: string, isError = false) {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  toastStatus.textContent = '';
  const toast = h('div', { class: 'toast', 'aria-hidden': 'true' }, msg);
  if (isError) toast.classList.add('error');
  document.body.appendChild(toast);
  requestAnimationFrame(() => {
    if (!toast.isConnected) return;
    toast.classList.add('show');
    toastStatus.textContent = msg;
  });
  toastTimer = setTimeout(() => {
    toast.remove();
    toastStatus.textContent = '';
  }, 3000);
}

function nav(active: Route['view']): HTMLElement {
  const link = (view: string, path: string, label: string) =>
    h(
      'a',
      {
        class: `nav-link${active === view ? ' active' : ''}`,
        href: routeHref(path),
        'aria-current': active === view ? 'page' : undefined,
        onclick: (e: MouseEvent) => followRoute(e, path),
      },
      label
    );
  return h(
    'nav',
    { class: 'nav' },
    h(
      'a',
      {
        class: 'nav-brand',
        href: routeHref('/'),
        onclick: (e: MouseEvent) => followRoute(e, '/'),
      },
      h('span', { class: 'nav-brand-cn' }, t('nav.brand')),
      h('span', { class: 'serial nav-brand-serial' }, 'IDEA HUB')
    ),
    h('div', { class: 'nav-links' },
      link('gallery', '/', t('nav.projects')),
      link('submit', '/submit', t('nav.submit'))
    ),
    h('button', { class: 'lang-switch', 'aria-label': getLang() === 'zh' ? 'English' : '简体中文', onclick: () => setLang(getLang() === 'zh' ? 'en' : 'zh') },
      getLang() === 'zh' ? 'EN' : '中')
  );
}

// Views are registered here as they are built (Tasks 6-8).
type ViewRenderer = (root: HTMLElement, r: Route) => void;
const views: Partial<Record<Route['view'], ViewRenderer>> = {};

export function registerView(name: Route['view'], fn: ViewRenderer) {
  views[name] = fn;
}

function footer(): HTMLElement {
  return h(
    'footer',
    { class: 'footer' },
    h('a', { href: 'https://github.com/rockbenben/365opensource', target: '_blank', rel: 'noopener' }, t('footer.plan')),
    ' · ',
    h('span', null, t('footer.wechat')),
    ' · ',
    h('a', { href: 'https://github.com/rockbenben', target: '_blank', rel: 'noopener' }, '@rockbenben'),
    ' · ',
    h('span', null, 'MIT')
  );
}

// Views are dynamically imported so they can safely import registerView/showToast from this
// module despite the circular reference — and so a visitor only pays for the route they opened.
const loaders: Record<Route['view'], () => Promise<unknown>> = {
  gallery: () => import('./views/gallery'),
  submit: () => import('./views/submit'),
  detail: () => import('./views/detail'),
  admin: () => import('./views/admin'),
};
const pendingLoads = new Map<Route['view'], Promise<unknown>>();

export function render(event?: Event) {
  const r = currentRoute();
  if (event?.type === 'routechange') syncLang();
  document.documentElement.lang = getLang() === 'zh' ? 'zh-CN' : 'en';
  setPageTitle(r.view === 'submit' ? t('nav.submit') : r.view === 'admin' ? t('admin.title') : undefined);
  app.replaceChildren(nav(r.view));
  const root = h('main', { tabindex: '-1' });
  app.appendChild(root);
  const fn = views[r.view];
  if (fn) {
    fn(root, r);
  } else {
    const loading = h('div', { class: 'loading', role: 'status' }, t('list.loading'));
    root.appendChild(loading);
    const load = pendingLoads.get(r.view) ?? loaders[r.view]().finally(() => pendingLoads.delete(r.view));
    pendingLoads.set(r.view, load);
    void load.then(() => {
      if (!root.isConnected) return;
      const renderer = views[r.view];
      if (!renderer) throw new Error(`Unregistered view: ${r.view}`);
      loading.remove();
      renderer(root, r);
    }).catch(() => {
      if (root.isConnected) root.replaceChildren(h('p', { class: 'empty', role: 'alert' }, t('list.error')));
    });
  }
  app.appendChild(footer());
  if (event?.type === 'routechange') root.focus();
  if (event?.type === 'langchange') app.querySelector<HTMLButtonElement>('.lang-switch')?.focus();
}

window.addEventListener('routechange', render);
window.addEventListener('langchange', render);

render();
