import { h } from '../dom';
import { t, getLang } from '../i18n';
import { fetchItems, fetchStats, fetchMyVotes, vote, displayTitle, displayDesc, compareItems, type Item } from '../api';
import { navigate, routeHref } from '../router';
import { registerView, showToast } from '../main';
import { fmtDate } from '../time';

const CATEGORY_PATHS: Record<string, string> = {
  web: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20Z',
  extension: 'M4 4h6a3 3 0 1 1 6 0h4v6a3 3 0 1 1 0 6v4h-6a3 3 0 1 0-6 0H4v-6a3 3 0 1 0 0-6Z',
  desktop: 'M2 4h20v13H2zM12 17v4M7 21h10',
  mobile: 'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2zM11 18h2',
  script_cli: 'm4 5 7 7-7 7m9 0h8',
  game: 'M8 6h8q4 0 5 6l1 6q-1 4-6-2H8q-5 6-6 2l1-6q1-6 5-6ZM6 11h4M8 9v4m7-1h.1M18 10h.1',
  other: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
};
const CATS = Object.keys(CATEGORY_PATHS);
const STATUS_VALUES = ['', 'delivered', 'in_progress', 'queued', 'rejected'];

function icon(d: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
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
    // Include everything the card actually shows, including the shipped product's tagline.
    const hay = `${item.request} ${item.request_detail ?? ''} ${item.product_name ?? ''} ${item.product_name_en ?? ''} ${item.tagline ?? ''} ${item.tagline_en ?? ''}`;
    if (!hay.toLowerCase().includes(q)) return false;
  }

  return true;
}

export function statusBadge(status: string): HTMLElement {
  return h('span', { class: `card-status ${status}` }, t(`status.${status}`));
}

/** Demo/Source links shared by gallery cards and the detail page (demo first, then source). */
export function linkParts(demoUrl: string | null, githubUrl: string | null, title?: string): HTMLElement[] {
  const suffix = () => (title ? h('span', { class: 'visually-hidden' }, ` · ${title}`) : null);
  const parts: HTMLElement[] = [];
  if (demoUrl)
    parts.push(
      h(
        'a',
        { class: 'link-demo', href: demoUrl, target: '_blank', rel: 'noopener', onclick: (e: Event) => e.stopPropagation() },
        t('link.demo'),
        suffix()
      )
    );
  if (githubUrl)
    parts.push(
      h(
        'a',
        { class: 'link-src', href: githubUrl, target: '_blank', rel: 'noopener', onclick: (e: Event) => e.stopPropagation() },
        t('link.src'),
        suffix()
      )
    );
  return parts;
}

function itemCover(item: Item, index: number): HTMLElement | null {
  if (item.status !== 'delivered' || !item.cover_url) return null;
  const image = h('img', {
    class: 'project-cover',
    alt: '',
    width: '1200',
    height: '630',
    loading: index >= 6 ? 'lazy' : undefined,
    fetchpriority: index === 0 ? 'high' : undefined,
    decoding: 'async',
  });
  image.addEventListener('error', () => image.remove(), { once: true });
  image.setAttribute('src', item.cover_url);
  return image;
}

function itemCard(item: Item, index: number, myVotes: Set<number>, voteCounts: Map<number, number>): HTMLElement {
  const rush = item.rush_amount > 0;
  const titlePath = `/item/${item.id}`;
  const titleHref = routeHref(titlePath);
  const title = displayTitle(item);
  function openDetail(event: MouseEvent, comments = false) {
    event.stopPropagation();
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // The list only exists again after its asynchronous fetch, too late for native scroll restoration.
    history.replaceState({ ...history.state, returnTo: { id: item.id, comments } }, '');
    navigate(comments ? `${titlePath}#reader-discussion` : titlePath, { from: location.pathname + location.search });
  }

  // Voting/commenting are only open on queued/in_progress/delivered items (engagement.ts 404s
  // rejected/pending) — rejected cards are still clickable through to the read-only detail page.
  const interactive = item.status !== 'rejected';
  // The cached list can lag a just-made vote; the visitor's own fresh count wins.
  const voted = myVotes.has(item.id);
  const shownCount = voteCounts.get(item.id) ?? item.votes_count;

  let voteBtn: HTMLElement;
  voteBtn = h(
    'button',
    {
      type: 'button',
      class: `feedback-btn${voted ? ' voted' : ''}`,
      'aria-pressed': String(voted),
      'aria-label': `${t('idea.vote')} · ${title}`,
      onclick: async (e: Event) => {
        e.stopPropagation();
        if (voteBtn.hasAttribute('aria-disabled')) return;
        voteBtn.setAttribute('aria-disabled', 'true');
        try {
          const r = await vote(item.id);
          voteCounts.set(item.id, r.votes_count);
          if (r.voted) myVotes.add(item.id);
          else myVotes.delete(item.id);
          voteBtn.querySelector('.n')!.textContent = String(r.votes_count);
          voteBtn.classList.toggle('voted', r.voted);
          voteBtn.setAttribute('aria-pressed', String(r.voted));
        } catch {
          showToast(t('idea.vote_error'), true);
        } finally {
          voteBtn.removeAttribute('aria-disabled');
        }
      },
    },
    icon('M7 10v11H3V10zM7 10l5-8q3 0 3 3l-1 4h5q3 0 2 4l-2 7q0 1-2 1H7'),
    h('span', { class: 'n' }, String(shownCount))
  );

  const commentsLink = h(
    'a',
    {
      href: `${titleHref}#reader-discussion`,
      class: 'comment-link',
      'aria-label': `${t('idea.comments')} · ${title}`,
      onclick: (event: MouseEvent) => openDetail(event, true),
    },
    icon('M4 17a10 9 0 1 1 4 3l-6 2z')
  );

  const feedback = h(
    'div',
    { class: 'project-links' },
    ...(interactive ? [voteBtn, commentsLink] : []),
    ...linkParts(item.demo_url, item.github_url, title)
  );

  const dateText =
    item.status === 'delivered' && item.delivered_at
      ? `${t('meta.delivered')} ${fmtDate(item.delivered_at)}`
      : `${t('meta.submitted')} ${fmtDate(item.created_at)}`;

  return h(
    'article',
    {
      id: `project-${item.id}`,
      class: `project-card clickable${rush ? ' rush' : ''}${item.featured ? ' featured' : ''}${index >= 6 ? ' deferred' : ''}`,
      onclick: openDetail,
    },
    h('div', { class: 'card-meta' },
      h('span', { class: 'card-category' }, icon(CATEGORY_PATHS[item.category] ?? CATEGORY_PATHS.other), t(`cat.${item.category}`)),
      item.number ? h('span', { class: 'card-number' }, `#${item.number}`) : null,
      rush ? h('span', { class: 'card-sponsor' }, t('idea.paid_priority')) : null,
      statusBadge(item.status)
    ),
    itemCover(item, index),
    h(
      'div',
      { class: 'project-info' },
      h('h2', { class: 'project-title' },
        h('a', { href: titleHref }, title)
      ),
      h('div', { class: 'project-desc' }, displayDesc(item)),
      h('div', { class: 'card-dates' }, dateText),
      feedback
    )
  );
}

// Same shortlist as web-tools-by-ai's "other tools" nav, minus the 365 hub entry
// (that's this site). LearnData has no English UI, so it's zh-only.
const RECOMMENDED: { key: string; iconPath: string; url: (lang: 'zh' | 'en') => string; zhOnly?: boolean }[] = [
  {
    key: 'aishort', iconPath: 'M13 2 4 14h7l-1 8 10-13h-8z',
    url: (l) => (l === 'zh' ? 'https://www.aishort.top/' : 'https://www.aishort.top/en')
  },
  {
    key: 'legendtalk', iconPath: 'M4 16a8 8 0 1 1 5 3L3 21zM9 9v3l-1 1m6-4v3l-1 1',
    url: (l) => `https://talk.newzone.top/${l}`
  },
  {
    key: 'imgprompt', iconPath: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 5-6 4 5M11 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
    url: (l) => `https://prompt.newzone.top/${l}`
  },
  {
    key: 'learndata', iconPath: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    url: () => 'https://newzone.top/', zhOnly: true
  },
];

function productsSection(): HTMLElement {
  const lang = getLang();
  const cards = RECOMMENDED
    .filter((p) => !p.zhOnly || lang === 'zh')
    .map((p) =>
      h(
        'a',
        { class: 'rec-card', href: p.url(lang), target: '_blank', rel: 'noopener' },
        h('span', { class: `rec-icon ${p.key}` }, icon(p.iconPath)),
        h('span', { class: 'rec-arrow' }, icon('M6 18 18 6M6 6h12v12')),
        h('h3', { class: 'rec-name' }, t(`rec.${p.key}.name`)),
        h('div', { class: 'rec-desc' }, t(`rec.${p.key}.desc`))
      )
    );
  return h(
    'section',
    { class: 'products' },
    h('h2', { class: 'products-title' }, t('rec.title')),
    h('div', { class: 'products-grid' }, ...cards)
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
      { class: 'hero-main' },
      h('h1', { class: 'hero-title' }, t('hero.brand')),
      h('p', { class: 'hero-tagline' }, t('site.tagline')),
      h('div', { class: 'stats' }, heroStat('delivered'), heroStat('in_progress'), heroStat('queued'), heroStat('total'))
    )
  );

  const grid = h('div', { class: 'project-grid' });
  const loading = h('div', { class: 'loading' }, t('list.loading'));
  const resultsLine = h('p', { class: 'results-count', role: 'status' });
  const statusChips = h('div', { class: 'filter-bar status-tabs', role: 'group', 'aria-label': t('filter.status') });
  const chips = h('div', { class: 'filter-bar categories', role: 'group', 'aria-label': t('filter.category') });

  const returnTo = history.state?.returnTo;
  if (returnTo) history.replaceState({ ...history.state, returnTo: null }, '');
  const initParams = new URLSearchParams(window.location.search);
  const readOption = (key: string, options: string[]) => options.find((value) => value === initParams.get(key)) ?? '';
  let activeStatus = readOption('status', STATUS_VALUES);
  let activeCat = readOption('cat', CATS);
  let sortByVotes = initParams.get('sort') === 'votes';
  let searchQuery = initParams.get('q') ?? '';

  // Cache of fetched item sets, keyed by status value ('' = all). Each status is a separate
  // server-side query (the backend does the status filtering) — switching chips re-uses the cache.
  const cache = new Map<string, Item[]>();
  let currentSet: Item[] = [];
  let loadFailed = false;
  let myVotes = new Set<number>();
  let voteCounts = new Map<number, number>();
  let searchDebounce: ReturnType<typeof setTimeout> | undefined;
  let reqSeq = 0;

  // Restore which cards the visitor already liked. Kept separate from the cached item payload
  // so the public list can stay cacheable; a failure here only loses the highlight, not the list.
  const votesReady = fetchMyVotes()
    .then((votes) => {
      myVotes = new Set(votes.keys());
      voteCounts = votes;
    })
    .catch(() => {});

  async function loadStatus(status: string): Promise<Item[]> {
    if (cache.has(status)) return cache.get(status)!;
    const params: Record<string, string> = { limit: '100' };
    if (status) params.status = status;
    const first = await fetchItems({ ...params, page: '1' });
    // The API caps a page at 100; keep paging so search/category counts see every item,
    // not just the newest page. Four pages max in flight; a failure falls into the existing
    // load-error state.
    const pageCount = Math.ceil(first.total / first.limit);
    const pages = [first];
    const pageNumbers = Array.from({ length: Math.max(0, pageCount - 1) }, (_, i) => i + 2);
    for (let i = 0; i < pageNumbers.length; i += 4) {
      const batch = pageNumbers.slice(i, i + 4).map((page) =>
        fetchItems({ ...params, page: String(page) })
      );
      pages.push(...(await Promise.all(batch)));
    }
    const items = pages.flatMap((page) => page.items);
    cache.set(status, items);
    return items;
  }

  /** Preserve other query params (e.g. lang) and omit default options. */
  function syncUrl() {
    reset.hidden = !(activeStatus || activeCat || searchQuery || sortByVotes);
    const p = new URLSearchParams(window.location.search);
    const setOrDelete = (k: string, v: string) => {
      if (v) p.set(k, v);
      else p.delete(k);
    };
    setOrDelete('status', activeStatus);
    setOrDelete('cat', activeCat);
    setOrDelete('sort', sortByVotes ? 'votes' : '');
    setOrDelete('q', searchQuery);
    const qs = p.toString();
    history.replaceState(history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
  }

  // A sticky search can be used several screens down. Show the first result after filtering.
  function revealFilters() {
    const bottom = hero.getBoundingClientRect().bottom;
    if (bottom < 0) window.scrollBy(0, bottom);
  }

  async function selectStatus(value: string) {
    const seq = ++reqSeq;
    if (seq > 1) revealFilters();
    activeStatus = value;
    syncUrl();
    const hadFocus = statusChips.contains(document.activeElement);
    renderStatusChips();
    if (hadFocus) statusChips.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    grid.replaceChildren();
    resultsLine.textContent = '';
    loading.hidden = false;
    try {
      const [items] = await Promise.all([loadStatus(value), votesReady]);
      if (!root.isConnected || seq !== reqSeq) return;
      currentSet = items;
      loadFailed = false;
    } catch {
      if (!root.isConnected || seq !== reqSeq) return;
      currentSet = [];
      loadFailed = true;
    }
    loading.hidden = true;
    // A failed fetch must not look like an empty category set; hide facets until a retry succeeds.
    chips.style.display = loadFailed ? 'none' : '';
    if (!loadFailed) renderChips();
    renderList();
  }

  const statusChip = (value: string, label: string) =>
    h('button', {
      type: 'button',
      class: `chip${activeStatus === value ? ' active' : ''}`,
      'aria-pressed': String(activeStatus === value),
      onclick: () => { selectStatus(value); },
    }, label);

  function renderStatusChips() {
    statusChips.replaceChildren(
      ...STATUS_VALUES.map((value) => statusChip(value, t(value ? `status.${value}` : 'filter.all')))
    );
  }

  /** Category counts under the current status filter only. */
  function categoryCounts(): { total: number; byCat: Record<string, number> } {
    const byCat: Record<string, number> = {};
    let total = 0;
    for (const item of currentSet) {
      total++;
      byCat[item.category] = (byCat[item.category] ?? 0) + 1;
    }
    return { total, byCat };
  }

  const catChip = (value: string, label: string, count: number) =>
    h(
      'button',
      {
        type: 'button',
        class: `chip${activeCat === value ? ' active' : ''}`,
        'aria-pressed': String(activeCat === value),
        onclick: () => {
          activeCat = value;
          syncUrl();
          for (const chip of chips.querySelectorAll('button')) {
            const selected = chip.value === value;
            chip.classList.toggle('active', selected);
            chip.setAttribute('aria-pressed', String(selected));
          }
          renderList();
        },
        value,
      },
      label,
      ' ',
      h('span', { class: 'chip-count' }, String(count))
    );

  const searchInput = h('input', {
    class: 'search-input',
    type: 'search',
    placeholder: t('filter.placeholder'),
    'aria-label': t('filter.search'),
    value: searchQuery,
    oninput: (e: Event) => {
      const val = (e.target as HTMLInputElement).value;
      if (searchDebounce !== undefined) clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        if (!root.isConnected) return;
        revealFilters();
        searchQuery = val.trim();
        syncUrl();
        renderList();
      }, 300);
    },
  }) as HTMLInputElement;

  function renderChips() {
    const { total, byCat } = categoryCounts();
    const focusedValue = (document.activeElement instanceof HTMLButtonElement && chips.contains(document.activeElement))
      ? document.activeElement.value : undefined;
    chips.replaceChildren(
      catChip('', t('filter.all_cats'), total),
      ...CATS.map((c) => catChip(c, t(`cat.${c}`), byCat[c] ?? 0))
    );
    if (focusedValue !== undefined) {
      [...chips.querySelectorAll('button')].find((chip) => chip.value === focusedValue)?.focus();
    }
  }

  function renderList() {
    if (!loading.hidden) return;
    if (loadFailed) {
      resultsLine.textContent = '';
      grid.replaceChildren(h('div', { class: 'empty', role: 'alert' },
        t('list.unavailable'),
        h('button', { type: 'button', class: 'btn-ghost', onclick: () => selectStatus(activeStatus) }, t('list.retry'))
      ));
      return;
    }

    const filters: Filters = { cat: activeCat, q: searchQuery };
    const items = currentSet.filter((it) => matches(it, filters));
    const count = (item: Item) => voteCounts.get(item.id) ?? item.votes_count;
    items.sort(sortByVotes ? (a, b) => count(b) - count(a) || compareItems(a, b) : compareItems);

    resultsLine.textContent = `${items.length} ${t(items.length === 1 ? 'list.result' : 'list.results')}`;

    if (!items.length) {
      const emptyText = currentSet.length
        ? t('list.no_match')
        : activeStatus
          ? t('list.status_empty')
          : t('projects.empty');
      grid.replaceChildren(h('div', { class: 'empty' }, emptyText));
      return;
    }
    grid.replaceChildren(...items.map((it, idx) => itemCard(it, idx, myVotes, voteCounts)));
  }

  renderChips();

  const voteSort = h('button', {
    type: 'button',
    class: `chip vote-sort${sortByVotes ? ' active' : ''}`,
    'aria-pressed': String(sortByVotes),
    onclick: () => {
      revealFilters();
      sortByVotes = !sortByVotes;
      voteSort.classList.toggle('active', sortByVotes);
      voteSort.setAttribute('aria-pressed', String(sortByVotes));
      syncUrl();
      renderList();
    },
  }, t('filter.most_liked'));

  const reset = h('button', {
    type: 'button',
    class: 'reset-filters',
    onclick: () => {
      clearTimeout(searchDebounce);
      searchQuery = '';
      searchInput.value = '';
      activeCat = '';
      sortByVotes = false;
      voteSort.classList.remove('active');
      voteSort.setAttribute('aria-pressed', 'false');
      searchInput.focus();
      selectStatus('');
    },
  }, t('filter.reset'));

  root.appendChild(
    h('div', { class: 'showcase' },
      hero,
      h('search', { class: 'gallery-tools' }, statusChips, searchInput, voteSort),
      chips,
      h('div', { class: 'gallery-results' }, resultsLine, reset),
      loading, grid,
      productsSection())
  );
  void selectStatus(activeStatus).then(() => {
    if (!root.isConnected || !returnTo || reqSeq !== 1) return;
    const card = document.getElementById(`project-${returnTo.id}`);
    const link = card?.querySelector<HTMLElement>(returnTo.comments ? '.comment-link' : '.project-title a');
    link?.focus({ preventScroll: true });
    link?.scrollIntoView({ block: 'center' });
  });

  fetchStats()
    .then((s) => {
      for (const k of ['total', 'queued', 'in_progress', 'delivered'] as const) {
        const el = root.querySelector(`#stat-${k}`);
        if (el) el.textContent = String(s[k]);
      }
    })
    .catch(() => root.querySelector('.stats')?.remove());
});
