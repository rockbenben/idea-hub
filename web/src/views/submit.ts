import { h } from '../dom';
import { t } from '../i18n';
import { submitItem } from '../api';
import { navigate } from '../router';
import { registerView, showToast } from '../main';
import { attachFormValidation, fieldError } from '../form-validation';

const CATS = ['web', 'extension', 'desktop', 'mobile', 'script_cli', 'game', 'other'];
const DRAFT_KEY = 'idea-hub-submit-draft';

function readDraft(): Record<string, string> {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || '{}') as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveDraft(form: HTMLFormElement): void {
  const data = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
  delete data.website;
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(data));
  } catch {}
}

function clearDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {}
}

function qrCode(kind: 'pay' | 'contact') {
  const label = t(`sponsor.${kind}`);
  const file = kind === 'pay' ? 'wechat-pay' : 'wechat-qun';
  const src = `https://img.newzone.top/qrcode/${file}.png?imageMogr2/format/webp`;
  const image = h('img', {
    alt: label,
    width: '200',
    height: '200',
    decoding: 'async',
    loading: 'lazy',
    fetchpriority: 'low',
  }) as HTMLImageElement;
  const retry = h('button', {
    type: 'button', class: 'btn-ghost', hidden: true,
    onclick: () => {
      retry.hidden = error.hidden = true;
      image.hidden = false;
      image.src = src;
    },
  }, t('list.retry'));
  const error = h('p', { role: 'alert', hidden: true }, t('sponsor.code_error'));
  image.onerror = () => {
    image.hidden = true;
    retry.hidden = error.hidden = false;
  };
  image.src = src;
  return h('div', { class: 'payment-code' }, image, error, retry, h('div', null, label));
}

const submissionErrors: Record<string, string> = {
  'rate limited': 'form.rate_limited',
  'request required (1-100 chars)': 'form.invalid_title',
  'reference_url must be http(s)': 'form.invalid_link',
  'invalid text encoding': 'form.invalid_text',
};

registerView('submit', (root) => {
  const field = (label: string, input: HTMLElement, errorMessage?: string) => {
    const name = input.getAttribute('name') || '';
    input.id = `submit-${name}`;
    let errEl: HTMLElement | null = null;
    if (errorMessage) {
      const errorId = `submit-${name}-error`;
      input.setAttribute('data-error', errorId);
      errEl = fieldError(errorId, errorMessage);
    }
    return h('div', { class: 'field' }, h('label', { for: input.id }, label), input, errEl);
  };

  const formHead = h(
    'div',
    { class: 'form-head' },
    h('h1', { class: 'sheet-title' }, t('form.sheet_title')),
    h('p', { class: 'sheet-subtitle' }, t('pitch.headline')),
    h('p', { class: 'sheet-subtitle-sm' }, t('pitch.line2'))
  );

  const sponsorRadioNo = h('input', {
    type: 'radio',
    name: 'sponsor',
    value: 'no',
    checked: true,
  }) as HTMLInputElement;
  const sponsorRadioYes = h('input', {
    type: 'radio',
    name: 'sponsor',
    value: 'yes',
    'aria-controls': 'sponsor-panel',
  }) as HTMLInputElement;

  const sponsorChoice = h(
    'fieldset',
    { class: 'field sponsor-group' },
    h('legend', null, t('sponsor.title')),
    h('div', { class: 'sponsor-choice' },
      h('label', { class: 'radio-row' }, sponsorRadioNo, h('span', null, t('sponsor.no'))),
      h('label', { class: 'radio-row' }, sponsorRadioYes, h('span', null, t('sponsor.yes')))
    )
  );

  const sponsorBlock = h(
    'div',
    { class: 'sponsor-panel', id: 'sponsor-panel' },
    h('p', null, t('sponsor.intro')),
    h('h2', null, t('sponsor.benefits_title')),
    h('ul', { class: 'benefit-grid' },
      ...['b1', 'b2', 'b3', 'b4'].map((key) => h('li', null, t(`sponsor.${key}`)))
    ),
    h('div', { class: 'qr-row' },
      h('div', null, qrCode('pay'), h('p', null, t('sponsor.memo'))),
      h('div', null, qrCode('contact'), h('p', null, t('sponsor.verify')))
    ),
    h('p', null, t('sponsor.notice'))
  );

  const error = h('p', { class: 'submit-error', role: 'alert' });
  const form = h(
    'form',
    {
      class: 'form ticket-form',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        const f = e.target as HTMLFormElement;
        const btn = f.querySelector('button[type=submit]') as HTMLButtonElement;
        if (btn.hasAttribute('aria-disabled')) return;
        error.textContent = '';
        btn.setAttribute('aria-disabled', 'true');
        btn.textContent = t('form.submitting');
        const entries = [...new FormData(f)];
        const data = Object.fromEntries(entries) as Record<string, string>;
        delete data.sponsor;
        const submittedDraft = JSON.stringify(entries);
        for (const k of Object.keys(data)) if (!data[k]) delete data[k];
        try {
          const r = await submitItem(data);
          // The visitor may have navigated away (or switched language) while the request was in
          // flight; do not clear or replace a newer form's draft with this older response.
          if (!form.isConnected) return;
          if (r.success) {
            // Preserve any new edits typed while the previous request was saving.
            if (JSON.stringify([...new FormData(f)]) !== submittedDraft) {
              showToast(t('form.received_title'));
              return;
            }
            clearDraft();
            const panel = h(
              'div',
              { class: 'form ticket-form success-panel' },
              h('h2', { class: 'success-title', tabindex: '-1' }, t('form.received_title')),
              h('p', { class: 'success-body' }, t('form.received_body')),
              h('p', { class: 'success-request' }, `${t('form.received_request')}${data.request}`),
              h('button', { type: 'button', class: 'btn', onclick: () => navigate('/') }, t('form.back_wall'))
            );
            form.replaceWith(panel);
            panel.querySelector('h2')?.focus();
          } else {
            error.textContent = t(submissionErrors[r.error ?? ''] ?? 'form.error');
          }
        } catch {
          error.textContent = t('form.network_error');
        } finally {
          btn.removeAttribute('aria-disabled');
          btn.textContent = t('form.submit');
        }
      },
    },
    sponsorChoice,
    sponsorBlock,
    h('p', { class: 'form-public' }, t('form.public')),
    field(
      t('form.title'),
      h('input', { name: 'request', required: true, maxlength: '100', placeholder: t('form.title_ph') }),
      t('form.invalid_title')
    ),
    field(
      t('form.description'),
      h('textarea', { name: 'request_detail', maxlength: '2000', placeholder: t('form.desc_ph') })
    ),
    h('div', { class: 'field-pair' },
      field(
        t('form.category'),
        h('select', { name: 'category' }, ...CATS.map((c) => h('option', { value: c }, t(`cat.${c}`))))
      ),
      field(
        t('form.reference_url'),
        h('input', { name: 'reference_url', type: 'url', placeholder: t('form.ref_ph') }),
        t('form.invalid_link')
      )
    ),
    h('div', { class: 'field-pair' },
      field(t('form.name'), h('input', { name: 'submitter', maxlength: '50', autocomplete: 'nickname', placeholder: t('form.name_ph') })),
      field(t('form.contact'), h('input', { name: 'contact', maxlength: '100', placeholder: t('form.contact_ph') }))
    ),
    field(t('form.extra'), h('textarea', { name: 'request_extra', maxlength: '2000' })),
    // Honeypot — hidden from humans, bots fill it
    h('div', { class: 'hp', inert: true }, h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' })),
    error,
    h('button', { class: 'btn', type: 'submit' }, t('form.submit'))
  ) as HTMLFormElement;

  // A half-written request should survive an accidental nav tap or a refresh.
  const draft = readDraft();
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) continue;
    if (!el.name || el.name === 'website' || draft[el.name] === undefined) continue;
    if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) {
      el.checked = el.value === draft[el.name];
    } else {
      el.value = draft[el.name];
    }
  }
  const url = new URL(location.href);
  if (url.searchParams.get('mode') === 'support') sponsorRadioYes.checked = true;
  const syncSponsorship = () => { sponsorBlock.hidden = !sponsorRadioYes.checked; };
  sponsorChoice.addEventListener('change', () => {
    syncSponsorship();
    if (sponsorRadioNo.checked && url.searchParams.get('mode') === 'support') {
      url.searchParams.delete('mode');
      history.replaceState(history.state, '', url);
    }
  });
  syncSponsorship();
  form.addEventListener('input', () => saveDraft(form));
  form.addEventListener('change', () => saveDraft(form));
  attachFormValidation(form);

  root.appendChild(
    h(
      'div',
      { class: 'container' },
      formHead,
      form
    )
  );
});
