import { h } from '../dom';
import { t, getLang } from '../i18n';
import { fetchItem, fetchMyVotes, postComment, vote, displayTitle, type Comment, type Item } from '../api';
import { navigate } from '../router';
import { registerView, setPageTitle, showToast } from '../main';
import { linkParts, statusBadge } from './gallery';
import { fmtDate, fmtDateTime } from '../time';
import { attachFormValidation, fieldError } from '../form-validation';
import './detail.css';

function record(label: string, value: string | HTMLElement): HTMLElement {
  return h('div', null, h('dt', null, label), h('dd', null, value));
}

function readerHeader(item: Item, title: string): HTMLElement {
  const delivered = item.status === 'delivered';
  const tagline = getLang() === 'en' ? item.tagline_en || item.tagline : item.tagline || item.tagline_en;
  const links = linkParts(item.demo_url, item.github_url);
  const cover = delivered && item.cover_url
    ? h('img', {
        class: 'reader-cover',
        src: item.cover_url,
        alt: t('detail.cover'),
        width: '1200',
        height: '630',
        fetchpriority: 'high',
        decoding: 'async',
      })
    : null;
  const lead = h(
    'div',
    { class: cover ? 'reader-lead has-cover' : 'reader-lead' },
    h(
      'div',
      { class: 'reader-summary' },
      h('div', { class: 'reader-identity' },
        h('span', { class: 'card-number' }, item.number ? `#${item.number}` : `ID.${item.id}`),
        h('span', null, t(`cat.${item.category}`)),
        statusBadge(item.status),
        item.rush_amount > 0 && !item.sponsor_name
          ? h('span', { class: 'card-sponsor' }, t('idea.paid_priority')) : null
      ),
      h('h1', { class: 'reader-title' }, title),
      delivered && tagline ? h('p', { class: 'reader-tagline' }, tagline) : null,
      links.length ? h('div', { class: 'reader-links' }, ...links) : null
    ),
    cover ? h('div', { class: 'reader-cover-frame' }, cover) : null
  );

  cover?.addEventListener('error', () => {
    cover.parentElement?.remove();
    lead.classList.remove('has-cover');
  });

  return h(
    'header',
    { class: 'reader-header' },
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
          showToast(t('idea.vote_error'), true);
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

// Keep unfinished comments in this tab, keyed by project across route and language changes.
const drafts = new Map<number, { content: string; author: string }>();

function discussion(item: Item, comments: Comment[], ownCount: number | undefined): HTMLElement {
  const count = h('span', { class: 'reader-count' }, String(comments.length));
  const empty = h('p', { class: 'reader-comment-empty' }, t('comment.empty'));
  const list = h('ul', { class: 'reader-comments', role: 'list', hidden: !comments.length }, ...comments.map(commentEl));
  const status = h('p', { class: 'reader-form-status', role: 'status' });
  const submit = h('button', { class: 'btn', type: 'submit' }, t('comment.post'));
  const content = h('textarea', {
    id: 'reader-comment-content',
    name: 'content',
    placeholder: t('comment.placeholder'),
    required: true,
    maxlength: 1000,
    'data-error': 'reader-comment-content-error',
  }) as HTMLTextAreaElement;
  const authorInput = h('input', {
    id: 'reader-comment-name',
    name: 'author_name',
    maxlength: 50,
    autocomplete: 'nickname',
  }) as HTMLInputElement;
  const draft = drafts.get(item.id);
  if (draft) {
    content.value = draft.content;
    authorInput.value = draft.author;
  }
  const form = h(
    'form',
    {
      class: 'reader-form',
      oninput: () => {
        if (content.value || authorInput.value) {
          drafts.set(item.id, { content: content.value, author: authorInput.value });
        } else {
          drafts.delete(item.id);
        }
        status.textContent = '';
      },
      onsubmit: async (event: Event) => {
        event.preventDefault();
        if (submit.hasAttribute('aria-disabled')) return;
        const message = content.value.trim();
        if (!message) {
          status.textContent = t('comment.required');
          content.focus();
          return;
        }
        status.textContent = '';
        submit.setAttribute('aria-disabled', 'true');
        submit.textContent = t('comment.posting');
        const author = authorInput.value;
        const submittedDraft = drafts.get(item.id);
        try {
          const res = await postComment(item.id, { content: message, author_name: author || undefined });
          if (res.success && res.comment) {
            empty.remove();
            list.hidden = false;
            list.appendChild(commentEl(res.comment));
            count.textContent = String(list.children.length);
            if (drafts.get(item.id) === submittedDraft) {
              drafts.delete(item.id);
              form.reset();
            }
            status.textContent = t('comment.posted');
          } else {
            status.textContent = res.error === 'rate limited' ? t('comment.rate_limited') : t('comment.error');
          }
        } catch {
          status.textContent = t('form.network_error');
        } finally {
          submit.textContent = t('comment.post');
          submit.removeAttribute('aria-disabled');
        }
      },
    },
    h('div', { class: 'field' },
      h('label', { for: content.id }, t('comment.content')),
      content,
      fieldError('reader-comment-content-error', t('comment.required'))
    ),
    h('div', { class: 'reader-form-actions' },
      h('div', { class: 'field' },
        h('label', { for: 'reader-comment-name' }, t('comment.name')),
        authorInput
      ),
      submit
    ),
    status
  ) as HTMLFormElement;
  attachFormValidation(form);

  return h(
    'section',
    { class: 'reader-section', 'aria-labelledby': 'reader-discussion' },
    h('div', { class: 'reader-discussion-head' },
      h('h2', { id: 'reader-discussion', tabindex: '-1' }, t('idea.comments'), ' ', count),
      voteButton(item, ownCount)
    ),
    form,
    comments.length ? null : empty,
    list
  );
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
        readerHeader(item, title),
        requestSection(item, title),
        feedback
      ));
      if (feedback && location.hash === '#reader-discussion') {
        feedback.querySelector('h2')?.focus({ preventScroll: true });
        feedback.scrollIntoView();
      }
    })
    .catch((err) => {
      if (!root.isConnected) return;
      const notFound = err instanceof Error && err.message === 'not found';
      setPageTitle(notFound ? t('detail.not_found') : undefined);
      loading.textContent = notFound ? t('detail.not_found') : t('list.error');
      loading.className = 'empty';
    });
});
