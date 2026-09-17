import { h } from '../dom';
import { t } from '../i18n';
import { submitItem } from '../api';
import { navigate } from '../router';
import { registerView, showToast } from '../main';

const CATS = ['web', 'extension', 'desktop', 'mobile', 'script_cli', 'game', 'other'];

registerView('submit', (root) => {
  const field = (label: string, input: HTMLElement) => h('div', { class: 'field' }, h('label', null, label), input);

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
  });
  const sponsorRadioYes = h('input', {
    type: 'radio',
    name: 'sponsor',
    value: 'yes',
    onchange: () => { sponsorBlock.style.display = ''; },
  });

  const sponsorChoice = h(
    'div',
    { class: 'sponsor-choice' },
    h('label', { class: 'radio-row' }, sponsorRadioNo, h('span', null, t('sponsor.no'))),
    h('label', { class: 'radio-row' }, sponsorRadioYes, h('span', null, t('sponsor.yes')))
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
        btn.disabled = true;
        btn.textContent = t('form.submitting');
        const data = Object.fromEntries(new FormData(f).entries()) as Record<string, string>;
        delete data.sponsor;
        for (const k of Object.keys(data)) if (!data[k]) delete data[k];
        try {
          const r = await submitItem(data);
          if (r.success) {
            showToast(t('form.success'));
            navigate('/');
          } else {
            showToast(r.error || t('form.error'), true);
          }
        } catch {
          showToast(t('form.network_error'), true);
        } finally {
          btn.disabled = false;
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
    field(t('sponsor.title'), sponsorChoice),
    sponsorBlock,
    // Honeypot — hidden from humans, bots fill it
    h('div', { class: 'hp', 'aria-hidden': 'true' }, h('input', { name: 'website', tabindex: '-1', autocomplete: 'off' })),
    h('button', { class: 'btn', type: 'submit' }, submitLabel())
  );

  root.appendChild(
    h(
      'div',
      { class: 'container' },
      formHead,
      form
    )
  );
});
