import { h } from '../dom';
import { t, getLang } from '../i18n';
import { fetchItems, fetchStats, fetchMyVotes, vote, displayTitle, displayDesc, compareItems, type Item } from '../api';
import { followRoute, navigate, routeHref } from '../router';
import { registerView, showToast } from '../main';
import { fmtDate } from '../time';

const CATS = ['web', 'extension', 'desktop', 'mobile', 'script_cli', 'game', 'other'];
const STATUS_VALUES = ['', 'queued', 'in_progress', 'delivered', 'rejected'];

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
  if (item.status === 'delivered' && item.cover_url) {
    const image = h('img', { class: 'project-cover', alt: '', loading: 'lazy', decoding: 'async' });
    image.addEventListener('error', () =>
      image.replaceWith(h('div', { class: 'project-cover-fallback' }, serialText(item))), { once: true });
    image.setAttribute('src', item.cover_url);
    return image;
  }
  const label = item.status === 'delivered' || item.number ? serialText(item) : '🔨';
  return h('div', { class: 'project-cover-fallback' }, label);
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

/** Open a detail page and remember the current gallery URL (filters included) for its back button. */
function galleryState() {
  return { from: window.location.pathname + window.location.search };
}

function itemCard(item: Item, myVotes: Set<number>, voteCounts: Map<number, number>): HTMLElement {
  const rush = item.rush_amount > 0;
  const titlePath = `/item/${item.id}`;
  const titleHref = routeHref(titlePath);
  const title = displayTitle(item);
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
          voteBtn.querySelector('.n')!.textContent = r.votes_count > 0 ? String(r.votes_count) : '';
          voteBtn.classList.toggle('voted', r.voted);
          voteBtn.setAttribute('aria-pressed', String(r.voted));
        } catch {
          showToast(t('list.error'), true);
        } finally {
          voteBtn.removeAttribute('aria-disabled');
        }
      },
    },
    '👍',
    h('span', { class: 'n' }, shownCount > 0 ? String(shownCount) : '')
  );

  const commentsLink = h(
    'a',
    {
      href: titleHref,
      class: 'comment-link',
      'aria-label': `${t('idea.comments')} · ${title}`,
      onclick: (e: MouseEvent) => {
        e.stopPropagation();
        followRoute(e, titlePath, galleryState());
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
    'article',
    {
      class: `project-card clickable${rush ? ' rush' : ''}${item.featured ? ' featured' : ''}`,
      onclick: (event: MouseEvent) => {
        if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
          navigate(titlePath, galleryState());
        }
      },
    },
    ticketBand(item.status, serialText(item), item.category),
    coverWrap(itemCover(item), cardHead(item, rush)),
    h(
      'div',
      { class: 'project-info' },
      h('h2', { class: 'project-title' },
        h('a', {
          href: titleHref,
          onclick: (event: MouseEvent) => {
            event.stopPropagation();
            followRoute(event, titlePath, galleryState());
          },
        }, title)
      ),
      h('div', { class: 'project-desc' }, displayDesc(item)),
      dateRow(dateText),
      feedback
    )
  );
}

// Same shortlist as web-tools-by-ai's "other tools" nav, minus the 365 hub entry
// (that's this site). LearnData has no English UI, so it's zh-only.
const RECOMMENDED: { key: string; url: (lang: 'zh' | 'en') => string; zhOnly?: boolean }[] = [
  { key: 'aishort', url: (l) => (l === 'zh' ? 'https://www.aishort.top/' : 'https://www.aishort.top/en') },
  { key: 'legendtalk', url: (l) => `https://talk.newzone.top/${l}` },
  { key: 'imgprompt', url: (l) => `https://prompt.newzone.top/${l}` },
  { key: 'learndata', url: () => 'https://newzone.top/', zhOnly: true },
];

function productsSection(): HTMLElement {
  const lang = getLang();
  const cards = RECOMMENDED
    .filter((p) => !p.zhOnly || lang === 'zh')
    .map((p) =>
      h(
        'a',
        { class: 'rec-card', href: p.url(lang), target: '_blank', rel: 'noopener' },
        h('div', { class: 'rec-name' }, t(`rec.${p.key}.name`)),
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
    h('a', { class: 'btn hero-cta', href: routeHref('/submit'), onclick: (e: MouseEvent) => followRoute(e, '/submit') }, t('hero.cta'))
  );

  const grid = h('div', { class: 'project-grid' });
  const loading = h('div', { class: 'loading' }, t('list.loading'));
  const resultsLine = h('p', { class: 'results-count', role: 'status' });
  const statusChips = h('div', { class: 'filter-bar' });
  const chips = h('div', { class: 'filter-bar' });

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

  async function selectStatus(value: string) {
    const seq = ++reqSeq;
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
      class: `chip${activeStatus === value ? ' active' : ''}`,
      'aria-pressed': String(activeStatus === value),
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
    placeholder: t('filter.search'),
    'aria-label': t('filter.search'),
    value: searchQuery,
    oninput: (e: Event) => {
      const val = (e.target as HTMLInputElement).value;
      if (searchDebounce !== undefined) clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        if (!root.isConnected) return;
        searchQuery = val.trim();
        syncUrl();
        renderList();
      }, 300);
    },
  });

  function renderChips() {
    const { total, byCat } = categoryCounts();
    const focusedValue = (document.activeElement instanceof HTMLButtonElement && chips.contains(document.activeElement))
      ? document.activeElement.value : undefined;
    for (const chip of chips.querySelectorAll('button')) chip.remove();
    if (searchInput.parentElement !== chips) chips.appendChild(searchInput);
    const buttons = document.createDocumentFragment();
    for (const chip of [
      catChip('', t('filter.all_cats'), total),
      ...CATS.map((c) => catChip(c, t(`cat.${c}`), byCat[c] ?? 0)),
    ]) buttons.appendChild(chip);
    chips.insertBefore(buttons, searchInput);
    if (focusedValue !== undefined) {
      [...chips.querySelectorAll('button')].find((chip) => chip.value === focusedValue)?.focus();
    }
  }

  function renderList() {
    if (!loading.hidden) return;
    if (loadFailed) {
      resultsLine.textContent = '';
      grid.replaceChildren(h('div', { class: 'empty', style: 'grid-column:1/-1' }, t('list.error')));
      return;
    }

    const filters: Filters = { cat: activeCat, q: searchQuery };
    const items = currentSet.filter((it) => matches(it, filters));
    const count = (item: Item) => voteCounts.get(item.id) ?? item.votes_count;
    items.sort(sortByVotes ? (a, b) => count(b) - count(a) || compareItems(a, b) : compareItems);

    resultsLine.textContent = `${items.length} ${t('list.results')}`;

    if (!items.length) {
      const emptyText = currentSet.length
        ? t('list.no_match')
        : activeStatus
          ? t('list.status_empty')
          : t('projects.empty');
      grid.replaceChildren(h('div', { class: 'empty', style: 'grid-column:1/-1' }, emptyText));
      return;
    }
    grid.replaceChildren(...items.map((it) => itemCard(it, myVotes, voteCounts)));
  }

  renderStatusChips();
  renderChips();

  const voteSort = h('button', {
    type: 'button',
    class: `chip${sortByVotes ? ' active' : ''}`,
    'aria-pressed': String(sortByVotes),
    onclick: () => {
      sortByVotes = !sortByVotes;
      voteSort.classList.toggle('active', sortByVotes);
      voteSort.setAttribute('aria-pressed', String(sortByVotes));
      syncUrl();
      renderList();
    },
  }, t('filter.most_liked'));

  root.appendChild(
    h('div', { class: 'showcase' },
      hero,
      h('search', null, statusChips, chips),
      h('div', { class: 'gallery-results' }, resultsLine, voteSort),
      loading, grid,
      productsSection())
  );
  selectStatus(activeStatus);

  fetchStats()
    .then((s) => {
      for (const k of ['total', 'queued', 'in_progress', 'delivered'] as const) {
        const el = root.querySelector(`#stat-${k}`);
        if (el) el.textContent = String(s[k]);
      }
    })
    .catch(() => {});
});
