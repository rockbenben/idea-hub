import './fonts.css';
import './styles.css';
import { h } from './dom';
import { t, getLang, setLang, syncLang } from './i18n';
import { currentRoute, followRoute, routeHref, type Route } from './router';

const app = document.getElementById('app')!;
const DEFAULT_TITLE = document.title;

const supportsPopover = 'showPopover' in HTMLElement.prototype;
const supportsScrollState = typeof CSS !== 'undefined' && CSS.supports('container-type', 'scroll-state');

const toastRegion = h('div', { class: 'toast-region', role: 'region', 'aria-label': t('nav.notifications') });
const toastStatus = h('div', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
document.body.appendChild(toastRegion);
document.body.appendChild(toastStatus);

let activeToast: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let priorFocus: HTMLElement | null = null;
let scrollObserver: IntersectionObserver | null = null;

/** Route-specific tab title; omit the suffix to restore the bilingual site title. */
export function setPageTitle(suffix?: string): void {
  document.title = suffix ? `${suffix} · ${t('nav.brand')}` : DEFAULT_TITLE;
}

function announceToast(msg: string, isError: boolean): void {
  const doc = document as Document & { ariaNotify?: (text: string, options?: { priority?: 'normal' | 'high' }) => void };
  if (typeof doc.ariaNotify === 'function') {
    doc.ariaNotify(msg, { priority: isError ? 'high' : 'normal' });
    return;
  }
  toastStatus.setAttribute('aria-live', isError ? 'assertive' : 'polite');
  toastStatus.textContent = '';
  requestAnimationFrame(() => {
    toastStatus.textContent = msg;
  });
}

function removeToast(toast: HTMLElement, restoreFocus = false): void {
  if (toast === activeToast) {
    clearTimeout(toastTimer);
    activeToast = null;
  }
  const returnTo = restoreFocus && toast.contains(document.activeElement) ? priorFocus : null;
  if (supportsPopover && toast.matches(':popover-open')) {
    try {
      toast.hidePopover();
    } catch {}
  } else {
    toast.classList.remove('is-open');
  }
  setTimeout(() => toast.remove(), 260);
  if (returnTo?.isConnected) returnTo.focus();
}

export function showToast(msg: string, isError = false) {
  if (activeToast) {
    clearTimeout(toastTimer);
    if (supportsPopover && activeToast.matches(':popover-open')) {
      try {
        activeToast.hidePopover();
      } catch {}
    }
    activeToast.remove();
    activeToast = null;
  }

  priorFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const toast = h(
    'div',
    {
      class: `toast${isError ? ' error' : ''}`,
      ...(supportsPopover ? { popover: 'manual' } : {}),
    },
    h('span', { class: 'toast-msg' }, msg),
    h(
      'button',
      {
        type: 'button',
        class: 'toast-close',
        'aria-label': t('nav.close_toast'),
        onclick: () => removeToast(toast, true),
      },
      '×'
    )
  );

  const scheduleDismiss = () => {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toast.contains(document.activeElement)) return;
      removeToast(toast);
    }, isError ? 5000 : 3500);
  };

  toast.addEventListener('focusin', () => clearTimeout(toastTimer));
  toast.addEventListener('focusout', (e) => {
    if (!toast.contains(e.relatedTarget as Node | null)) scheduleDismiss();
  });

  toastRegion.appendChild(toast);
  activeToast = toast;

  if (supportsPopover) {
    toast.showPopover();
  } else {
    requestAnimationFrame(() => {
      if (toast.isConnected) toast.classList.add('is-open');
    });
  }

  announceToast(msg, isError);
  scheduleDismiss();
}

function header(active: Route['view']): HTMLElement {
  const link = (view: string, path: string, label: string) =>
    h(
      'a',
      {
        class: `nav-link nav-${view}${active === view ? ' active' : ''}`,
        href: routeHref(path),
        'aria-current': active === view ? 'page' : undefined,
        onclick: (e: MouseEvent) => followRoute(e, path),
      },
      label
    );
  return h(
    'header',
    { class: 'site-header' },
    h('a', { class: 'skip-link visually-hidden', href: '#main-content' }, t('nav.skip')),
    h(
      'nav',
      { class: 'nav' },
      h(
        'a',
        {
          class: 'nav-brand',
          href: routeHref('/'),
          onclick: (e: MouseEvent) => followRoute(e, '/'),
        },
        h('img', { src: '/mark.svg', alt: '', width: '34', height: '34' }),
        'Idea Hub'
      ),
      h(
        'div',
        { class: 'nav-links' },
        link('gallery', '/', t('nav.projects')),
        link('sponsor', '/sponsor', t('nav.sponsor')),
        active === 'submit' ? null : link('submit', '/submit', t('nav.submit'))
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'lang-switch',
          'aria-label': getLang() === 'zh' ? 'English' : '简体中文',
          onclick: () => setLang(getLang() === 'zh' ? 'en' : 'zh'),
        },
        getLang() === 'zh' ? 'EN' : '中'
      )
    )
  );
}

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
    h('span', null, t('footer.wechat')),
    h('a', { href: 'https://github.com/rockbenben', target: '_blank', rel: 'noopener' }, '@rockbenben'),
    h('span', null, 'MIT')
  );
}

// Views are dynamically imported so they can safely import registerView/showToast from this
// module despite the circular reference — and so a visitor only pays for the route they opened.
const loaders: Record<Route['view'], () => Promise<unknown>> = {
  gallery: () => import('./views/gallery'),
  sponsor: () => import('./views/sponsor'),
  submit: () => import('./views/submit'),
  detail: () => import('./views/detail'),
  admin: () => import('./views/admin'),
};
const pendingLoads = new Map<Route['view'], Promise<unknown>>();

function setupScrollObserver(sentinel: HTMLElement): void {
  scrollObserver?.disconnect();
  scrollObserver = null;
  document.documentElement.classList.remove('is-scrolled');
  if (supportsScrollState || typeof IntersectionObserver === 'undefined') return;
  scrollObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      document.documentElement.classList.toggle('is-scrolled', !entry.isIntersecting);
    }
  });
  scrollObserver.observe(sentinel);
}

export function render(event?: Event) {
  const r = currentRoute();
  if (event?.type === 'routechange') syncLang();
  document.documentElement.lang = getLang() === 'zh' ? 'zh-CN' : 'en';
  toastRegion.setAttribute('aria-label', t('nav.notifications'));
  const titles: Partial<Record<Route['view'], string>> = {
    submit: 'form.sheet_title',
    sponsor: 'nav.sponsor',
    admin: 'admin.title',
  };
  const title = titles[r.view];
  setPageTitle(title ? t(title) : undefined);
  app.replaceChildren(header(r.view));
  const root = h('main', { id: 'main-content', tabindex: '-1' });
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

  if (r.view === 'gallery' || r.view === 'detail') {
    const sentinel = h('div', { class: 'scroll-sentinel', 'aria-hidden': 'true' });
    const backToTop = h(
      'button',
      {
        id: 'back-to-top',
        type: 'button',
        class: 'back-to-top',
        'aria-label': t('nav.top'),
        onclick: () => {
          window.scrollTo(0, 0);
          app.querySelector<HTMLElement>('.nav-brand')?.focus({ preventScroll: true });
        },
      },
      h('span', { 'aria-hidden': 'true' }, '↑')
    );
    backToTop.addEventListener('focusout', (e) => {
      if (e.relatedTarget === null && getComputedStyle(backToTop).visibility === 'hidden') {
        root.focus({ preventScroll: true });
      }
    });
    app.insertBefore(sentinel, app.firstChild);
    app.appendChild(backToTop);
    setupScrollObserver(sentinel);
  } else {
    scrollObserver?.disconnect();
    scrollObserver = null;
    document.documentElement.classList.remove('is-scrolled');
  }

  if (event?.type === 'routechange') root.focus();
  if (event?.type === 'langchange') app.querySelector<HTMLButtonElement>('.lang-switch')?.focus();
}

window.addEventListener('routechange', render);
window.addEventListener('langchange', render);

render();
