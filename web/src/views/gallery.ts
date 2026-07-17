import { h } from '../dom';
import { t } from '../i18n';
import { fetchItems, fetchStats, vote, displayTitle, displayDesc, type Item } from '../api';
import { navigate } from '../router';
import { registerView, showToast } from '../main';

const CATS = ['web', 'extension', 'desktop', 'script_cli', 'game', 'other'];
// '' = all (queued+in_progress+delivered), or a single literal status ('queued'|'in_progress'|'delivered'|'rejected').
let activeStatus = '';
let activeCat = '';
let searchQuery = '';

export function fmtDate(s: string): string {
  return s.slice(0, 10);
}

interface Filters {
  cat: string;
  q: string;
}

/** Single source of truth for whether an item survives the current category/search filters
 *  (status filtering happens server-side, via which cached set is currently loaded). */
function matches(item: Item, filters: Filters): boolean {
  if (filters.cat && item.category !== filters.cat) return false;

  if (filters.q) {
    const q = filters.q.toLowerCase();
    const hay = `${item.request} ${item.request_detail ?? ''} ${item.product_name ?? ''} ${item.product_name_en ?? ''}`;
    if (!hay.toLowerCase().includes(q)) return false;
  }

  return true;
}

/** Status → signature stamp mapping (delivered=seal, in_progress=blue, everything else=gray). */
export function stampClass(status: string): 'seal' | 'blue' | 'gray' {
  if (status === 'delivered') return 'seal';
  if (status === 'in_progress') return 'blue';
  return 'gray';
}

export function statusStamp(status: string): HTMLElement {
  return h('span', { class: `stamp ${stampClass(status)}` }, t(`status.${status}`));
}

/** Status stamp, optionally paired with a second rush stamp — overlaid on the card cover (top-right). */
export function stampOverlay(stampEl: HTMLElement, rush = false): HTMLElement {
  const content = rush
    ? h('div', { class: 'card-stamps' }, stampEl, h('span', { class: 'stamp rush' }, t('idea.paid_priority')))
    : stampEl;
  return h('div', { class: 'card-head' }, content);
}

export function coverWrap(cover: HTMLElement, head: HTMLElement): HTMLElement {
  return h('div', { class: 'card-cover-wrap' }, cover, head);
}

/** Ticket-head band above the cover: serial plate on the left, category code on the right. */
export function ticketBand(status: string, serialText: string, category: string): HTMLElement {
  return h(
    'div',
    { class: `card-band ${stampClass(status)}` },
    h('span', { class: 'serial' }, serialText),
    h('span', { class: 'card-band-cat' }, category.toUpperCase())
  );
}

function dateRow(text: string): HTMLElement {
  return h('div', { class: 'card-dates' }, text);
}

/** Demo/Source links shared by gallery cards and the detail page (demo first, then source). */
export function linkParts(demoUrl: string | null, githubUrl: string | null): HTMLElement[] {
  const parts: HTMLElement[] = [];
  if (demoUrl)
    parts.push(
      h(
        'a',
        { class: 'link-demo', href: demoUrl, target: '_blank', rel: 'noopener', onclick: (e: Event) => e.stopPropagation() },
        t('link.demo')
      )
    );
  if (githubUrl)
    parts.push(
      h(
        'a',
        { class: 'link-src', href: githubUrl, target: '_blank', rel: 'noopener', onclick: (e: Event) => e.stopPropagation() },
        t('link.src')
      )
    );
  return parts;
}

function serialText(item: Item): string {
  return item.number ? `NO.${item.number}` : 'NO.——';
}

function itemCover(item: Item): HTMLElement {
  if (item.status === 'rejected') return h('div', { class: 'project-cover-fallback cover-rejected' }, '✕');
  if (item.status === 'delivered') {
    return item.cover_url
      ? h('img', { class: 'project-cover', src: item.cover_url, alt: displayTitle(item), loading: 'lazy' })
      : h('div', { class: 'project-cover-fallback' }, serialText(item));
  }
  return h('div', { class: 'project-cover-fallback' }, item.number ? `NO.${item.number}` : '🔨');
}

/** Card head: status stamp + optional rush stamp overlay. Stamps mark exception states;
 *  delivered cards (majority state) carry no status stamp, only rush if rush_amount > 0. */
function cardHead(item: Item, rush: boolean): HTMLElement {
  if (item.status === 'delivered') {
    // Delivered cards: red band + date + demo links already encode the state.
    // Only show rush stamp if applicable.
    if (rush) {
      return h('div', { class: 'card-head' }, h('span', { class: 'stamp rush' }, t('idea.paid_priority')));
    }
    return h('div', { class: 'card-head' });
  }
  // Non-delivered cards: show status stamp + optional rush stamp.
  return stampOverlay(statusStamp(item.status), rush);
}

function itemCard(item: Item): HTMLElement {
  const rush = item.rush_amount > 0;
  // Voting/commenting are only open on queued/in_progress/delivered items (engagement.ts 404s
  // rejected/pending) — rejected cards are still clickable through to the read-only detail page.
  const interactive = item.status !== 'rejected';

  let voteBtn: HTMLElement;
  voteBtn = h(
    'button',
    {
      class: 'feedback-btn',
      onclick: async (e: Event) => {
        e.stopPropagation();
        try {
          const r = await vote(item.id);
          voteBtn.querySelector('.n')!.textContent = r.votes_count > 0 ? String(r.votes_count) : '';
          voteBtn.classList.toggle('voted', r.voted);
        } catch {
          showToast(t('list.error'), true);
        }
      },
    },
    '👍',
    h('span', { class: 'n' }, item.votes_count > 0 ? String(item.votes_count) : '')
  );

  const commentsLink = h(
    'a',
    {
      href: `/item/${item.id}`,
      onclick: (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        navigate(`/item/${item.id}`);
      },
    },
    '💬'
  );

  const feedback = h(
    'div',
    { class: 'project-links' },
    ...(interactive ? [voteBtn, commentsLink] : []),
    ...linkParts(item.demo_url, item.github_url)
  );

  const dateText =
    item.status === 'delivered' && item.delivered_at
      ? `${t('meta.delivered')} ${fmtDate(item.delivered_at)}`
      : `${t('meta.submitted')} ${fmtDate(item.created_at)}`;

  return h(
    'div',
    {
      class: `project-card clickable${rush ? ' rush' : ''}${item.featured ? ' featured' : ''}`,
      onclick: () => navigate(`/item/${item.id}`),
    },
    ticketBand(item.status, serialText(item), item.category),
    coverWrap(itemCover(item), cardHead(item, rush)),
    h(
      'div',
      { class: 'project-info' },
      h('div', { class: 'project-title' }, displayTitle(item)),
      h('div', { class: 'project-desc' }, displayDesc(item)),
      dateRow(dateText),
      feedback
    )
  );
}

registerView('gallery', (root) => {
  const heroStat = (key: 'total' | 'queued' | 'in_progress' | 'delivered') =>
    h(
      'div',
      { class: 'stat' },
      h('div', { class: 'stat-num', id: `stat-${key}` }, '–'),
      h('div', { class: 'stat-label' }, t(`stats.${key}`))
    );

  const hero = h(
    'div',
    { class: 'hero' },
    h(
      'div',
      { class: 'hero-top' },
      h(
        'div',
        { class: 'hero-main' },
        h('div', { class: 'hero-eyebrow' }, t('hero.eyebrow')),
        h('h1', { class: 'hero-title' }, t('hero.brand')),
        h('p', { class: 'hero-tagline' }, t('site.tagline'))
      ),
      h('div', { class: 'stats' }, heroStat('delivered'), heroStat('in_progress'), heroStat('queued'), heroStat('total'))
    ),
    h('button', { class: 'btn hero-cta', onclick: () => navigate('/submit') }, t('hero.cta'))
  );

  const grid = h('div', { class: 'project-grid' });
  const loading = h('div', { class: 'loading' }, t('list.loading'));
  const resultsLine = h('div', { class: 'results-count' });
  const statusChips = h('div', { class: 'filter-bar' });
  const chips = h('div', { class: 'filter-bar' });

  const STATUS_VALUES = ['', 'queued', 'in_progress', 'delivered', 'rejected'];

  // Restore filter state from the URL (query params coexist with the existing ?lang=).
  const initParams = new URLSearchParams(window.location.search);
  const initStatus = initParams.get('status') ?? '';
  activeStatus = STATUS_VALUES.includes(initStatus) ? initStatus : '';
  const initCat = initParams.get('cat') ?? '';
  activeCat = CATS.includes(initCat) ? initCat : '';
  searchQuery = initParams.get('q') ?? '';

  // Cache of fetched item sets, keyed by status value ('' = all). Each status is a separate
  // server-side query (the backend does the status filtering) — switching chips re-uses the cache.
  const cache = new Map<string, Item[]>();
  let currentSet: Item[] = [];
  let searchDebounce: ReturnType<typeof setTimeout> | undefined;
  let reqSeq = 0;

  async function loadStatus(status: string): Promise<Item[]> {
    if (cache.has(status)) return cache.get(status)!;
    const params: Record<string, string> = { limit: status === 'rejected' ? '50' : '100' };
    if (status) params.status = status;
    const items = await fetchItems(params).then((r) => r.items).catch(() => []);
    cache.set(status, items);
    return items;
  }

  /** Writes status/cat/q into the URL via replaceState, preserving other params (e.g. lang), omitting empty values. */
  function syncUrl() {
    const p = new URLSearchParams(window.location.search);
    const setOrDelete = (k: string, v: string) => {
      if (v) p.set(k, v);
      else p.delete(k);
    };
    setOrDelete('status', activeStatus);
    setOrDelete('cat', activeCat);
    setOrDelete('q', searchQuery);
    const qs = p.toString();
    history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }

  async function selectStatus(value: string) {
    const seq = ++reqSeq;
    activeStatus = value;
    syncUrl();
    renderStatusChips();
    grid.replaceChildren();
    loading.style.display = '';
    const items = await loadStatus(value);
    if (seq !== reqSeq) return; // user switched status again before this resolved
    currentSet = items;
    loading.style.display = 'none';
    renderChips();
    renderList();
  }

  const statusChip = (value: string, label: string) =>
    h('button', {
      class: `chip${activeStatus === value ? ' active' : ''}`,
      onclick: () => { selectStatus(value); },
    }, label);

  function renderStatusChips() {
    statusChips.replaceChildren(
      statusChip('', t('filter.all')),
      statusChip('queued', t('status.queued')),
      statusChip('in_progress', t('status.in_progress')),
      statusChip('delivered', t('status.delivered')),
      statusChip('rejected', t('filter.rejected'))
    );
  }

  /** Category counts under the current status filter only (not category/search — avoids count flicker). */
  function categoryCounts(): { total: number; byCat: Record<string, number> } {
    const byCat: Record<string, number> = {};
    let total = 0;
    for (const item of currentSet) {
      if (!matches(item, { cat: '', q: '' })) continue;
      total++;
      byCat[item.category] = (byCat[item.category] ?? 0) + 1;
    }
    return { total, byCat };
  }

  const catChip = (value: string, label: string, count: number) =>
    h(
      'button',
      {
        class: `chip${activeCat === value ? ' active' : ''}`,
        onclick: () => { activeCat = value; syncUrl(); renderChips(); renderList(); },
      },
      label,
      ' ',
      h('span', { class: 'chip-count' }, String(count))
    );

  const searchInput = h('input', {
    class: 'search-input',
    type: 'search',
    placeholder: t('filter.search'),
    value: searchQuery,
    oninput: (e: Event) => {
      const val = (e.target as HTMLInputElement).value;
      if (searchDebounce !== undefined) clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        searchQuery = val.trim();
        syncUrl();
        renderList();
      }, 300);
    },
  });

  function renderChips() {
    const { total, byCat } = categoryCounts();
    chips.replaceChildren(
      catChip('', t('filter.all'), total),
      ...CATS.map((c) => catChip(c, t(`cat.${c}`), byCat[c] ?? 0)),
      searchInput
    );
  }

  /** Fixed comparator: status rank first (in_progress=0, queued=1, delivered=2), then by number/id descending. */
  function compareItems(a: Item, b: Item): number {
    const statusRank = (status: string) => {
      if (status === 'in_progress') return 0;
      if (status === 'queued') return 1;
      return 2; // delivered or other
    };
    const rankA = statusRank(a.status);
    const rankB = statusRank(b.status);
    if (rankA !== rankB) return rankA - rankB;

    // Within same rank: by number (descending) when present, else id (descending)
    const numA = a.number ? parseInt(String(a.number), 10) : -Infinity;
    const numB = b.number ? parseInt(String(b.number), 10) : -Infinity;
    const sortKeyA = Math.max(numA, -parseInt(String(a.id), 10)); // prefer number, fall back to negative id for desc order
    const sortKeyB = Math.max(numB, -parseInt(String(b.id), 10));
    return sortKeyB - sortKeyA; // descending
  }

  function renderList() {
    const filters: Filters = { cat: activeCat, q: searchQuery };
    let items = currentSet.filter((it) => matches(it, filters));
    items.sort(compareItems);

    resultsLine.textContent = `${items.length} ${t('list.results')}`;

    if (!items.length) {
      grid.replaceChildren(
        h(
          'div',
          { class: 'empty', style: 'grid-column:1/-1' },
          currentSet.length ? t('list.no_match') : t('projects.empty')
        )
      );
      return;
    }
    grid.replaceChildren(...items.map(itemCard));
  }

  renderStatusChips();
  renderChips();

  root.appendChild(
    h('div', { class: 'showcase' },
      hero,
      statusChips, chips, resultsLine, loading, grid)
  );
  selectStatus(activeStatus);

  fetchStats()
    .then((s) => {
      for (const k of ['total', 'queued', 'in_progress', 'delivered'] as const) {
        const el = document.getElementById(`stat-${k}`);
        if (el) el.textContent = String(s[k]);
      }
    })
    .catch(() => {});
});
