import { h } from '../dom';
import { t, getLang } from '../i18n';
import { fetchItem, fetchMyVotes, postComment, vote, displayTitle, type Comment, type Item } from '../api';
import { navigate } from '../router';
import { registerView, setPageTitle, showToast } from '../main';
import { linkParts, stampClass, statusStamp } from './gallery';
import { fmtDate, fmtDateTime } from '../time';
import './detail.css';

function record(label: string, value: string | HTMLElement): HTMLElement {
  return h('div', null, h('dt', null, label), h('dd', null, value));
}

function readerHeader(item: Item, title: string, feedback: HTMLElement | null): HTMLElement {
  const delivered = item.status === 'delivered';
  const tagline = getLang() === 'en' ? item.tagline_en || item.tagline : item.tagline || item.tagline_en;
  const links = linkParts(item.demo_url, item.github_url);
  const cover = delivered && item.cover_url
    ? h('img', { class: 'reader-cover', src: item.cover_url, alt: t('detail.cover'), decoding: 'async' })
    : null;
  const lead = h(
    'div',
    { class: cover ? 'reader-lead has-cover' : 'reader-lead' },
    h(
      'div',
      { class: 'reader-summary' },
      h('div', { class: 'reader-identity' },
        h('span', { class: 'serial' }, item.number ? `NO.${item.number}` : `ID.${item.id}`),
        h('span', null, t(`cat.${item.category}`)),
        statusStamp(item.status),
        item.rush_amount > 0 && !item.sponsor_name
          ? h('span', { class: 'reader-sponsored' }, t('idea.paid_priority')) : null
      ),
      h('h1', { class: 'reader-title' }, title),
      delivered && tagline ? h('p', { class: 'reader-tagline' }, tagline) : null,
      links.length ? h('div', { class: 'reader-links' }, ...links) : null,
      feedback
    ),
    cover ? h('div', { class: 'reader-cover-frame' }, cover) : null
  );

  cover?.addEventListener('error', () => {
    cover.parentElement?.remove();
    lead.classList.remove('has-cover');
  });

  return h(
    'header',
    { class: `reader-header ${stampClass(item.status)}` },
    lead,
    h(
      'dl',
      { class: 'reader-records' },
      record(t('meta.submitted'), fmtDate(item.created_at)),
      item.delivered_at ? record(t('meta.delivered'), fmtDate(item.delivered_at)) : null,
      item.sponsor_name ? record(t('detail.sponsor'), item.sponsor_name) : null
    )
  );
}

function readerField(label: string, value: string | HTMLElement): HTMLElement {
  return h('div', { class: 'reader-field' }, h('h3', null, label), h('p', null, value));
}

function requestSection(item: Item, title: string): HTMLElement | null {
  const original = title !== item.request ? h('p', { class: 'reader-original' }, item.request) : null;
  const description = item.request_detail ? h('p', { class: 'reader-copy' }, item.request_detail) : null;
  const extra = item.request_extra ? readerField(t('detail.field_extra'), item.request_extra) : null;
  const reference = item.reference_url
    ? readerField(
        t('detail.field_ref'),
        /^https?:\/\//i.test(item.reference_url)
          ? h('a', { href: item.reference_url, target: '_blank', rel: 'noopener' }, item.reference_url)
          : item.reference_url
      )
    : null;
  const reason = item.status === 'rejected' && item.reject_reason
    ? readerField(t('detail.reject_reason'), item.reject_reason)
    : null;

  if (!original && !description && !extra && !reference && !reason) return null;
  return h(
    'section',
    { class: 'reader-section', 'aria-labelledby': 'reader-request' },
    h('h2', { id: 'reader-request' }, t(item.status === 'delivered' ? 'detail.origin' : 'detail.field_request')),
    original,
    description,
    extra,
    reference,
    reason
  );
}

function voteButton(item: Item, ownCount: number | undefined): HTMLElement {
  const count = h('span', { class: 'reader-count' }, String(ownCount ?? item.votes_count));
  const button = h(
    'button',
    {
      class: 'reader-control',
      type: 'button',
      'aria-pressed': String(ownCount !== undefined),
      onclick: async () => {
        if (button.hasAttribute('aria-disabled')) return;
        button.setAttribute('aria-disabled', 'true');
        try {
          const res = await vote(item.id);
          count.textContent = String(res.votes_count);
          button.setAttribute('aria-pressed', String(res.voted));
        } catch {
          showToast(t('list.error'), true);
        } finally {
          button.removeAttribute('aria-disabled');
        }
      },
    },
    h('span', { 'aria-hidden': 'true' }, '▲'),
    t('idea.vote'),
    count
  );
  return button;
}

function commentEl(comment: Comment): HTMLElement {
  return h(
    'li',
    { class: 'reader-comment' },
    h('div', { class: 'reader-comment-meta' },
      h('strong', null, comment.author_name || t('idea.anonymous')),
      h('span', null, fmtDateTime(comment.created_at))
    ),
    h('p', null, comment.content)
  );
}

function discussion(item: Item, comments: Comment[], ownCount: number | undefined) {
  const heading = h('h2', { id: 'reader-discussion', tabindex: '-1' }, t('idea.comments'));
  const count = h('span', { class: 'reader-count' }, String(comments.length));
  const empty = h('p', { class: 'reader-comment-empty' }, t('comment.empty'));
  const list = h('ul', { class: 'reader-comments', role: 'list', hidden: !comments.length }, ...comments.map(commentEl));
  const status = h('p', { class: 'reader-form-status', role: 'status' });
  const submit = h('button', { class: 'btn', type: 'submit' }, t('comment.post'));
  const content = h('textarea', {
    id: 'reader-comment-content', name: 'content', placeholder: t('comment.placeholder'), required: true, maxlength: 1000,
  }) as HTMLTextAreaElement;
  const form = h(
    'form',
    {
      class: 'reader-form',
      onsubmit: async (event: Event) => {
        event.preventDefault();
        if (submit.hasAttribute('aria-disabled')) return;
        const formData = new FormData(form);
        const message = content.value.trim();
        if (!message) {
          status.textContent = t('comment.required');
          content.focus();
          return;
        }
        status.textContent = '';
        submit.setAttribute('aria-disabled', 'true');
        const author = String(formData.get('author_name') ?? '');
        try {
          const res = await postComment(item.id, { content: message, author_name: author || undefined });
          if (res.success && res.comment) {
            empty.remove();
            list.hidden = false;
            list.appendChild(commentEl(res.comment));
            count.textContent = String(list.children.length);
            if (content.value.trim() === message && new FormData(form).get('author_name') === author) form.reset();
            status.textContent = t('comment.posted');
          } else {
            status.textContent = res.error === 'rate limited' ? t('comment.rate_limited') : t('form.error');
          }
        } catch {
          status.textContent = t('form.network_error');
        } finally {
          submit.removeAttribute('aria-disabled');
        }
      },
    },
    h('div', { class: 'field' }, h('label', { for: content.id }, t('comment.content')), content),
    h('div', { class: 'reader-form-actions' },
      h('div', { class: 'field' },
        h('label', { for: 'reader-comment-name' }, t('comment.name')),
        h('input', { id: 'reader-comment-name', name: 'author_name', maxlength: 50 })
      ),
      submit
    ),
    status
  ) as HTMLFormElement;

  const controls = h(
    'div',
    { class: 'reader-feedback' },
    voteButton(item, ownCount),
    h('button', {
      class: 'reader-control',
      type: 'button',
      onclick: () => {
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: 'start' });
      },
    }, t('idea.comments'), count)
  );
  const section = h(
    'section',
    { class: 'reader-section', 'aria-labelledby': heading.id },
    heading,
    form,
    comments.length ? null : empty,
    list
  );
  return { controls, section };
}

registerView('detail', (root, route) => {
  if (route.view !== 'detail') return;
  const from = (history.state as { from?: unknown } | null)?.from;
  const cameFromList = typeof from === 'string' && from.startsWith('/');
  const loading = h('p', { class: 'loading', role: 'status' }, t('list.loading'));
  const container = h(
    'div',
    { class: 'reader' },
    h('button', {
      class: 'reader-back',
      type: 'button',
      onclick: () => { if (cameFromList) history.back(); else navigate('/'); },
    }, h('span', { 'aria-hidden': 'true' }, '←'), t('detail.back')),
    loading
  );
  root.appendChild(container);

  Promise.all([fetchItem(route.id), fetchMyVotes().catch(() => new Map<number, number>())])
    .then(([{ item, comments }, myVotes]) => {
      if (!root.isConnected) return;
      const title = displayTitle(item);
      const feedback = item.status === 'rejected' ? null : discussion(item, comments, myVotes.get(item.id));
      setPageTitle(title);
      loading.replaceWith(h(
        'article',
        { class: 'reader-article' },
        readerHeader(item, title, feedback?.controls ?? null),
        requestSection(item, title),
        feedback?.section
      ));
    })
    .catch((err) => {
      if (!root.isConnected) return;
      const notFound = err instanceof Error && err.message === 'not found';
      setPageTitle(notFound ? t('detail.not_found') : undefined);
      loading.textContent = notFound ? t('detail.not_found') : t('list.error');
      loading.className = 'empty';
    });
});
