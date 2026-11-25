import { h } from '../dom';
import { t } from '../i18n';
import { submitItem } from '../api';
import { navigate } from '../router';
import { registerView, showToast } from '../main';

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

registerView('submit', (root) => {
  const field = (label: string, input: HTMLElement) => {
    input.id = `submit-${input.getAttribute('name')}`;
    return h('div', { class: 'field' }, h('label', { for: input.id }, label), input);
  };

  const formHead = h(
    'div',
    { class: 'form-head' },
    h(
      'div',
      { class: 'form-head-top' },
      h('h1', { class: 'sheet-title' }, t('form.sheet_title')),
      h('span', { class: 'serial sheet-serial' }, 'NO.____')
    ),
    h('p', { class: 'sheet-subtitle' }, t('pitch.headline')),
    h('p', { class: 'sheet-subtitle-sm' }, t('pitch.line2'))
  );

  let sponsorBlock: HTMLElement;

  const sponsorRadioNo = h('input', {
    type: 'radio',
    name: 'sponsor',
    value: 'no',
    checked: 'true',
    onchange: () => { sponsorBlock.style.display = 'none'; },
  }) as HTMLInputElement;
  const sponsorRadioYes = h('input', {
    type: 'radio',
    name: 'sponsor',
    value: 'yes',
    onchange: () => { sponsorBlock.style.display = ''; },
  }) as HTMLInputElement;

  const sponsorChoice = h(
    'fieldset',
    { class: 'field sponsor-group' },
    h('legend', null, t('sponsor.title')),
    h('div', { class: 'sponsor-choice' },
    h('label', { class: 'radio-row' }, sponsorRadioNo, h('span', null, t('sponsor.no'))),
    h('label', { class: 'radio-row' }, sponsorRadioYes, h('span', null, t('sponsor.yes'))))
  );

  const benefit = (label: string) => h('div', { class: 'benefit' }, label);
  const benefitGrid = h(
    'div',
    { class: 'benefit-grid' },
    benefit(t('sponsor.b1')),
    benefit(t('sponsor.b2')),
    benefit(t('sponsor.b3')),
    benefit(t('sponsor.b4'))
  );

  const step = (glyph: string, label: string) => h('span', { class: 'step' }, `${glyph} ${label}`);
  const sep = () => h('span', { class: 'step-sep' }, '→');
  const stepRow = h(
    'div',
    { class: 'step-row' },
    step('①', t('sponsor.s1')),
    sep(),
    step('②', t('sponsor.s2')),
    sep(),
    step('③', t('sponsor.s3'))
  );

  sponsorBlock = h(
    'div',
    { class: 'info-card', style: 'display:none' },
    h('div', { class: 'reg-label' }, t('sponsor.benefits_title')),
    benefitGrid,
    h('div', { class: 'reg-label' }, t('sponsor.flow_title')),
    stepRow,
    h(
      'div',
      { class: 'qr-row' },
      h(
        'div',
        null,
        h('img', { src: 'https://img.newzone.top/qrcode/wechat-pay.png?imageMogr2/format/webp', alt: t('sponsor.pay') }),
        h('div', null, t('sponsor.pay'))
      ),
      h(
        'div',
        null,
        h('img', { src: 'https://img.newzone.top/qrcode/wechat-qun.png?imageMogr2/format/webp', alt: t('sponsor.contact') }),
        h('div', null, t('sponsor.contact'))
      )
    )
  );

  const submitLabel = () => `${t('form.submit')} →`;

  const form = h(
    'form',
    {
      class: 'form ticket-form',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        const f = e.target as HTMLFormElement;
        const btn = f.querySelector('button[type=submit]') as HTMLButtonElement;
        if (btn.hasAttribute('aria-disabled')) return;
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
              h('button', { class: 'btn', onclick: () => navigate('/') }, t('form.back_wall'))
            );
            form.replaceWith(panel);
            panel.querySelector('h2')?.focus();
          } else {
            showToast(r.error === 'rate limited' ? t('form.rate_limited') : r.error || t('form.error'), true);
          }
        } catch {
          if (form.isConnected) showToast(t('form.network_error'), true);
        } finally {
          btn.removeAttribute('aria-disabled');
          btn.textContent = submitLabel();
        }
      },
    },
    field(t('form.title'), h('input', { name: 'request', required: 'true', maxlength: '100', placeholder: t('form.title_ph') })),
    field(
      t('form.description'),
      h('textarea', { name: 'request_detail', maxlength: '2000', placeholder: t('form.desc_ph') })
    ),
    field(
      t('form.category'),
      h('select', { name: 'category' }, ...CATS.map((c) => h('option', { value: c }, t(`cat.${c}`))))
    ),
    field(
      t('form.reference_url'),
      h('input', { name: 'reference_url', type: 'url', placeholder: t('form.ref_ph') })
    ),
    field(t('form.name'), h('input', { name: 'submitter', maxlength: '50', placeholder: t('form.name_ph') })),
    field(t('form.contact'), h('input', { name: 'contact', maxlength: '100', placeholder: t('form.contact_ph') })),
    field(t('form.extra'), h('textarea', { name: 'request_extra', maxlength: '2000' })),
    sponsorChoice,
    sponsorBlock,
    // Honeypot — hidden from humans, bots fill it
    h('div', { class: 'hp', inert: true }, h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' })),
    h('button', { class: 'btn', type: 'submit' }, submitLabel())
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
  sponsorBlock.style.display = sponsorRadioYes.checked ? '' : 'none';
  form.addEventListener('input', () => saveDraft(form));
  form.addEventListener('change', () => saveDraft(form));

  root.appendChild(
    h(
      'div',
      { class: 'container' },
      formHead,
      form
    )
  );
});
