import { h } from '../dom';
import { t } from '../i18n';
import { registerView } from '../main';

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

registerView('sponsor', (root) => {
  const header = h('div', { class: 'form-head' },
    h('h1', { class: 'sheet-title' }, t('sponsor.title')),
    h('p', { class: 'sheet-subtitle' }, t('sponsor.intro'))
  );
  const panel = h('section', { class: 'sponsor-panel ticket-form' },
    h('h2', null, t('sponsor.benefits_title')),
    h('ul', { class: 'benefit-grid' },
      ...['b1', 'b2', 'b3', 'b4'].map((key) => h('li', null, t(`sponsor.${key}`)))
    ),
    h('div', { class: 'qr-row' },
      h('div', null, qrCode('pay'), h('p', null, t('sponsor.memo'))),
      h('div', null, qrCode('contact'), h('p', null, t('sponsor.verify')))
    )
  );
  root.appendChild(h('div', { class: 'container' }, header, panel));
});
