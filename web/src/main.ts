import './fonts.css';
import './styles.css';
import { h } from './dom';
import { t, getLang, setLang } from './i18n';
import { currentRoute, navigate, type Route } from './router';

const app = document.getElementById('app')!;
const DEFAULT_TITLE = document.title;

/** Route-specific tab title; omit the suffix to restore the bilingual site title. */
export function setPageTitle(suffix?: string): void {
  document.title = suffix ? `${suffix} · ${t('nav.brand')}` : DEFAULT_TITLE;
}

export function showToast(msg: string, isError = false) {
  document.querySelector('.toast')?.remove();
  const toast = h('div', { class: 'toast' }, msg);
  if (isError) toast.classList.add('error');
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('show'));
  setTimeout(() => toast.remove(), 3000);
}

function nav(active: Route['view']): HTMLElement {
  const link = (view: string, path: string, label: string) =>
    h(
      'a',
      {
        class: `nav-link${active === view ? ' active' : ''}`,
        href: path,
        onclick: (e: Event) => {
          e.preventDefault();
          navigate(path);
        },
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
        href: '/',
        onclick: (e: Event) => {
          e.preventDefault();
          navigate('/');
        },
      },
      h('span', { class: 'nav-brand-cn' }, t('nav.brand')),
      h('span', { class: 'serial nav-brand-serial' }, 'IDEA HUB')
    ),
    h('div', { class: 'nav-links' },
      link('gallery', '/', t('nav.projects')),
      link('submit', '/submit', t('nav.submit'))
    ),
    h('button', { class: 'lang-switch', onclick: () => setLang(getLang() === 'zh' ? 'en' : 'zh') },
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
const requested = new Set<Route['view']>();

export function render() {
  const r = currentRoute();
  document.documentElement.lang = getLang() === 'zh' ? 'zh-CN' : 'en';
  // Detail sets its own title once the item arrives; every other view can settle immediately.
  if (r.view === 'submit') setPageTitle(t('nav.submit'));
  else if (r.view !== 'detail') setPageTitle();
  app.replaceChildren(nav(r.view));
  const root = h('main');
  app.appendChild(root);
  const fn = views[r.view];
  if (fn) {
    fn(root, r);
  } else {
    root.appendChild(h('div', { class: 'loading' }, t('list.loading')));
    // Guarded so a chunk that loads but fails to register leaves the spinner up rather than looping.
    if (!requested.has(r.view)) {
      requested.add(r.view);
      loaders[r.view]().then(render);
    }
  }
  app.appendChild(footer());
}

window.addEventListener('routechange', render);
window.addEventListener('langchange', render);

render();
