import { h } from '../dom';
import { t, getLang } from '../i18n';
import { fetchItem, fetchMyVotes, postComment, vote, displayTitle, displayDesc, type Comment, type Item } from '../api';
import { currentRoute, navigate, type Route } from '../router';
import { registerView, setPageTitle, showToast } from '../main';
import { ticketBand, coverWrap, stampOverlay, statusStamp, linkParts, stampClass } from './gallery';
import { fmtDate, fmtDateTime } from '../time';

function commentEl(c: Comment): HTMLElement {
  return h(
    'div',
    { class: 'comment' },
    h('div', { class: 'comment-meta' }, `${c.author_name || t('idea.anonymous')} · ${fmtDateTime(c.created_at)}`),
    h('div', { class: 'comment-body' }, c.content)
  );
}

function ticketHead(item: Item): HTMLElement {
  const stamps: HTMLElement[] = [h('span', { class: `stamp ${stampClass(item.status)}` }, t(`status.${item.status}`))];
  if (item.rush_amount > 0) stamps.push(h('span', { class: 'stamp rush' }, t('idea.paid_priority')));

  return h(
    'div',
    { class: 'ticket-head' },
    h(
      'div',
      { class: 'ticket-head-left' },
      h('span', { class: 'serial ticket-serial' }, item.number ? `NO.${item.number}` : `ID.${item.id}`),
      h('h1', { class: 'ticket-title' }, displayTitle(item))
    ),
    h('div', { class: 'ticket-head-stamps' }, ...stamps)
  );
}

function fieldBlock(label: string, content: HTMLElement | string): HTMLElement {
  return h(
    'div',
    { class: 'reg-field' },
    h('div', { class: 'reg-label' }, label),
    typeof content === 'string' ? h('p', { class: 'reg-value' }, content) : content
  );
}

/** 需求 field: always shows the original one-liner (`item.request`) first, bold, since delivered
 *  items' header instead shows the shipped product name — this is the only place the raw ask survives.
 *  `item.request_detail` (the longer description) follows below when present. */
function requestField(item: Item): HTMLElement {
  return fieldBlock(
    t('detail.field_request'),
    h(
      'div',
      { class: 'reg-value' },
      h('div', { class: 'reg-value-request' }, item.request),
      item.request_detail ? h('div', { class: 'reg-value-detail' }, item.request_detail) : null
    )
  );
}

/**
 * Submitted/delivered dates + category badge (badge moved here from the actions row so that
 * row only holds the vote button). `showLinks` is false once the delivered-work block already
 * renders these same demo/source links, to avoid showing them twice.
 */
function recordsRow(item: Item, showLinks: boolean): HTMLElement {
  const dateParts = [`${t('meta.submitted')} ${fmtDate(item.created_at)}`];
  if (item.delivered_at) dateParts.push(`${t('meta.delivered')} ${fmtDate(item.delivered_at)}`);

  const links: HTMLElement[] = [];
  if (showLinks && item.demo_url)
    links.push(h('a', { class: 'link-demo', href: item.demo_url, target: '_blank', rel: 'noopener' }, t('link.demo')));
  if (showLinks && item.github_url)
    links.push(h('a', { class: 'link-src', href: item.github_url, target: '_blank', rel: 'noopener' }, t('link.src')));

  return h(
    'div',
    { class: 'ticket-records' },
    h('div', { class: 'ticket-records-dates' }, `${dateParts.join(' · ')} · `, h('span', { class: 'badge' }, t(`cat.${item.category}`))),
    links.length ? h('div', { class: 'ticket-records-links' }, ...links) : null
  );
}

/** Delivered-lead hero: the shipped product presented as the page's head (replaces the old
 *  ticket-head + separate "交付成品" block for delivered items that have a product name or
 *  cover). Reuses the gallery card visual pieces (band/cover/stamp) at a larger, page-header
 *  scale. The delivered stamp appears exactly once — overlaid on the cover when present, else
 *  on the info block itself (same `coverWrap`/`stampOverlay` mechanism either way). */
function deliveredHero(item: Item): HTMLElement {
  const lang = getLang();
  const title = displayTitle(item);
  const tagline = lang === 'zh' ? item.tagline : item.tagline_en;
  const serialText = item.number ? `NO.${item.number}` : `ID.${item.id}`;
  const links = linkParts(item.demo_url, item.github_url);

  const info = h(
    'div',
    { class: 'project-info hero-info' },
    h('div', { class: 'hero-product-title' }, title),
    tagline ? h('div', { class: 'project-desc' }, tagline) : null,
    links.length ? h('div', { class: 'project-links' }, ...links) : null,
    item.delivered_at ? h('div', { class: 'hero-delivered-date' }, `${t('meta.delivered')} ${fmtDate(item.delivered_at)}`) : null
  );

  const stamp = stampOverlay(statusStamp('delivered'));

  const body = item.cover_url
    ? [coverWrap(h('img', { class: 'project-cover', src: item.cover_url, alt: title, loading: 'lazy' }), stamp), info]
    : [coverWrap(info, stamp)];

  return h('div', { class: 'project-card delivered-hero' }, ticketBand('delivered', serialText, item.category), ...body);
}

/** Origin-request stub meta row: submitted date + sponsor (if any) — the delivered date,
 *  category badge and demo/source links have all moved up into the hero, so this row only
 *  carries the two facts that don't appear anywhere else on the page. */
function originMetaRow(item: Item): HTMLElement {
  const parts = [`${t('meta.submitted')} ${fmtDate(item.created_at)}`];
  if (item.sponsor_name) parts.push(`${t('detail.sponsor')}: ${item.sponsor_name}`);
  return h('div', { class: 'ticket-records' }, h('div', { class: 'ticket-records-dates' }, parts.join(' · ')));
}

/** Origin-request stub: the raw ask, reusing `.detail-card`/`.ticket-body` but with no head —
 *  serial, big title, category and delivered-status stamp are all owned by the hero now. */
function originStub(item: Item, ticketActions: HTMLElement | null): HTMLElement {
  return h(
    'div',
    { class: 'detail-card' },
    h(
      'div',
      { class: 'ticket-body' },
      requestField(item),
      item.request_extra ? fieldBlock(t('detail.field_extra'), item.request_extra) : null,
      item.reference_url
        ? fieldBlock(
            t('detail.field_ref'),
            /^https?:\/\//i.test(item.reference_url)
              ? h('a', { href: item.reference_url, target: '_blank', rel: 'noopener' }, item.reference_url)
              : item.reference_url
          )
        : null
    ),
    originMetaRow(item),
    ticketActions
  );
}

/** "交付成品" block: reuses the gallery card visual pieces (non-clickable) to show the
 *  delivered artifact — cover, band, stamp, bilingual title/desc, demo/source links.
 *  Used only for the fallback (non-lead) path — delivered items with neither a product
 *  name nor a cover, which don't have enough to headline the page. */
function deliveredWork(item: Item): HTMLElement {
  const lang = getLang();
  const title = displayTitle(item);
  const desc = lang === 'zh' ? item.tagline : item.tagline_en;
  const serialText = item.number ? `NO.${item.number}` : `ID.${item.id}`;

  const links = linkParts(item.demo_url, item.github_url);

  // Detail-only: a coverless delivered card skips the whole cover/fallback billboard (band + info
  // is enough here). Gallery cards always keep the fallback — grid rhythm needs a uniform tile size.
  const coverBlock = item.cover_url
    ? coverWrap(
        h('img', { class: 'project-cover', src: item.cover_url, alt: title, loading: 'lazy' }),
        stampOverlay(statusStamp('delivered'))
      )
    : null;

  return h(
    'div',
    { class: 'project-card delivered-card' },
    ticketBand('delivered', serialText, item.category),
    coverBlock,
    h(
      'div',
      { class: 'project-info' },
      h('div', { class: 'project-title' }, title),
      desc ? h('div', { class: 'project-desc' }, desc) : null,
      links.length ? h('div', { class: 'project-links' }, ...links) : null
    )
  );
}

registerView('detail', (root, r: Route) => {
  if (r.view !== 'detail') return;
  const from = (history.state as { from?: unknown } | null)?.from;
  const cameFromList = typeof from === 'string' && from.startsWith('/');
  const isCurrent = () => {
    const now = currentRoute();
    return now.view === 'detail' && now.id === r.id;
  };
  const container = h('div', { class: 'container' });
  container.appendChild(
    h('div', { style: 'margin-top:20px' },
      h('button', {
        class: 'btn-ghost',
        onclick: () => { if (cameFromList) history.back(); else navigate('/'); },
      }, `← ${t('detail.back')}`))
  );
  const body = h('div', { class: 'loading' }, t('list.loading'));
  container.appendChild(body);
  root.appendChild(container);

  Promise.all([fetchItem(r.id), fetchMyVotes().catch(() => new Map<number, number>())])
    .then(([{ item, comments }, myVotes]) => {
      if (!isCurrent()) return;
      setPageTitle(displayTitle(item));
      // Rejected items are readable but not votable/commentable (engagement.ts 404s those writes) —
      // so the whole engagement block (vote button, comment list, comment form) is omitted for them.
      const engagementAllowed = item.status !== 'rejected';

      let ticketActions: HTMLElement | null = null;
      let commentList: HTMLElement | null = null;
      let commentForm: HTMLElement | null = null;

      if (engagementAllowed) {
        commentList = h('div', { class: 'comments' },
          ...(comments.length ? comments.map(commentEl) : [h('div', { class: 'empty' }, t('comment.empty'))]));

        commentForm = h(
          'form',
          {
            class: 'form ticket-form detail-form',
            onsubmit: async (e: Event) => {
              e.preventDefault();
              const f = e.target as HTMLFormElement;
              const data = Object.fromEntries(new FormData(f).entries()) as Record<string, string>;
              if (!data.content?.trim()) return;
              try {
                const res = await postComment(item.id, {
                  content: data.content,
                  author_name: data.author_name || undefined,
                });
                if (res.success && res.comment) {
                  if (comments.length === 0) commentList!.replaceChildren();
                  commentList!.appendChild(commentEl(res.comment));
                  comments.push(res.comment);
                  f.reset();
                } else {
                  showToast(res.error === 'rate limited' ? t('comment.rate_limited') : res.error || t('form.error'), true);
                }
              } catch {
                showToast(t('form.network_error'), true);
              }
            },
          },
          h('textarea', { name: 'content', placeholder: t('comment.placeholder'), required: 'true', maxlength: '1000' }),
          h('input', { name: 'author_name', placeholder: t('comment.name'), maxlength: '50' }),
          h('button', { class: 'btn', type: 'submit' }, t('comment.post'))
        );

        const ownCount = myVotes.get(item.id);
        const shownCount = ownCount ?? item.votes_count;
        let voteBtn: HTMLElement;
        voteBtn = h(
          'button',
          {
            class: `vote-btn${ownCount !== undefined ? ' voted' : ''}`,
            'aria-pressed': String(ownCount !== undefined),
            onclick: async (e: Event) => {
              e.stopPropagation();
              try {
                const res = await vote(item.id);
                voteBtn.querySelector('.n')!.textContent = res.votes_count > 0 ? String(res.votes_count) : '';
                voteBtn.classList.toggle('voted', res.voted);
                voteBtn.setAttribute('aria-pressed', String(res.voted));
              } catch {
                showToast(t('list.error'), true);
              }
            },
          },
          h('span', { class: 'n' }, shownCount > 0 ? String(shownCount) : ''),
          h('span', null, `▲ ${t('idea.vote')}`)
        );

        ticketActions = h('div', { class: 'ticket-actions' }, voteBtn);
      }

      // Delivered items with a product name or cover lead with the shipped product (hero) and
      // demote the original ask to a plain stub below it — see task-25 brief §A. Delivered items
      // with neither (nothing to headline) fall back to the old ticket-head + registration layout.
      const isDeliveredLead = item.status === 'delivered' && !!(item.product_name || item.cover_url);

      let main: HTMLElement;

      if (isDeliveredLead) {
        main = h(
          'div',
          null,
          deliveredHero(item),
          h('h3', { class: 'notes-title' }, t('detail.origin')),
          originStub(item, ticketActions)
        );
      } else {
        const rejectBlock =
          item.status === 'rejected' && item.reject_reason
            ? fieldBlock(t('detail.reject_reason'), item.reject_reason)
            : null;

        const delivered = item.status === 'delivered'
          ? h('div', null, h('h3', { class: 'notes-title' }, t('detail.delivered')), deliveredWork(item))
          : null;

        const sponsorBlock = item.sponsor_name
          ? h('p', { class: 'reg-value' }, `${t('detail.sponsor')}: ${item.sponsor_name}`)
          : null;

        const detail = h(
          'div',
          { class: 'detail-card' },
          ticketHead(item),
          h(
            'div',
            { class: 'ticket-body' },
            requestField(item),
            item.request_extra ? fieldBlock(t('detail.field_extra'), item.request_extra) : null,
            item.reference_url
              ? fieldBlock(
                  t('detail.field_ref'),
                  /^https?:\/\//i.test(item.reference_url)
                    ? h('a', { href: item.reference_url, target: '_blank', rel: 'noopener' }, item.reference_url)
                    : item.reference_url
                )
              : null,
            rejectBlock,
            sponsorBlock
          ),
          recordsRow(item, item.status !== 'delivered'),
          ticketActions
        );

        main = h('div', null, detail, delivered);
      }

      body.replaceWith(
        engagementAllowed
          ? h('div', null, main, h('h3', { class: 'notes-title' }, t('idea.comments')), commentList!, commentForm!)
          : h('div', null, main)
      );
    })
    .catch((err) => {
      if (!isCurrent()) return;
      const notFound = err instanceof Error && err.message === 'not found';
      setPageTitle(notFound ? t('detail.not_found') : undefined);
      body.replaceWith(h('div', { class: 'empty' }, notFound ? t('detail.not_found') : t('list.error')));
    });
});
