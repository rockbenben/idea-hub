import { h } from './dom';
import { t } from './i18n';

type ValidatableControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

let announcer: HTMLElement | null = null;
let announceTimer: ReturnType<typeof setTimeout> | undefined;
let announcedField: ValidatableControl | null = null;

function getAnnouncer(): HTMLElement {
  if (!announcer || !announcer.isConnected) {
    announcer = h('div', { class: 'visually-hidden', 'aria-live': 'polite' });
    document.body.appendChild(announcer);
  }
  return announcer;
}

function linkError(el: ValidatableControl, shown: boolean): void {
  const errorId = el.dataset.error;
  if (!errorId) return;
  const ids = (el.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter((id) => id && id !== errorId);
  if (shown) ids.push(errorId);
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
  else el.removeAttribute('aria-describedby');
}

function spokenText(node: HTMLElement): string {
  const copy = node.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => {
    n.replaceWith(`${n.getAttribute('aria-label')}: `);
  });
  return (copy.textContent || '').replace(/\s+/g, ' ').trim();
}

function announceError(el: ValidatableControl): void {
  const errorId = el.dataset.error;
  if (!errorId) return;
  const error = document.getElementById(errorId);
  if (!error) return;
  const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
  const live = getAnnouncer();
  clearTimeout(announceTimer);
  live.textContent = '';
  announcedField = el;
  announceTimer = setTimeout(() => {
    if (!el.isConnected) return;
    live.textContent = label + spokenText(error);
  }, 500);
}

/** Build an inline field error element with a non-color indicator, revealed via :user-invalid. */
export function fieldError(id: string, message: string): HTMLElement {
  return h(
    'div',
    { id, class: 'field-error' },
    h('span', { class: 'field-error-icon', role: 'img', 'aria-label': t('form.error_prefix') }, '!'),
    ' ',
    message
  );
}

/** Synchronize aria-invalid, aria-describedby, and polite live announcements with :user-invalid
 *  (with a WeakMap fallback when :user-invalid is unsupported). */
export function attachFormValidation(form: HTMLFormElement): void {
  const supportsUserInvalid = typeof CSS !== 'undefined' && CSS.supports('selector(:user-invalid)');
  const flagged = new WeakSet<ValidatableControl>();
  const announced = new WeakSet<ValidatableControl>();
  const fallbackDirty = new WeakMap<ValidatableControl, { interacted: boolean; blurred: boolean }>();

  const isValidatable = (target: EventTarget | null): target is ValidatableControl => {
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)) {
      return false;
    }
    return !target.closest('[inert]');
  };

  const isUserInvalid = (el: ValidatableControl): boolean => {
    if (supportsUserInvalid) return el.matches(':user-invalid');
    const state = fallbackDirty.get(el);
    return Boolean(state?.interacted && state.blurred && !el.validity.valid);
  };

  const syncAria = (el: ValidatableControl, announce = false): void => {
    const invalid = isUserInvalid(el);
    if (!supportsUserInvalid) {
      const state = fallbackDirty.get(el);
      const showFallback = Boolean(state?.interacted && state.blurred);
      el.classList.toggle('user-invalid-fallback', showFallback && !el.validity.valid);
      el.classList.toggle('user-valid-fallback', showFallback && el.validity.valid);
    }

    if (invalid) {
      if (announce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el && announcer) {
        clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  for (const el of Array.from(form.elements)) {
    if (isValidatable(el)) syncAria(el);
  }

  form.addEventListener('blur', (e) => {
    if (!isValidatable(e.target)) return;
    if (!supportsUserInvalid) {
      const state = fallbackDirty.get(e.target) ?? { interacted: false, blurred: false };
      state.blurred = true;
      fallbackDirty.set(e.target, state);
    }
    syncAria(e.target, true);
  }, true);

  form.addEventListener('input', (e) => {
    if (!isValidatable(e.target)) return;
    if (!supportsUserInvalid) {
      const state = fallbackDirty.get(e.target) ?? { interacted: false, blurred: false };
      state.interacted = true;
      fallbackDirty.set(e.target, state);
    }
    if (e.target.hasAttribute('aria-invalid')) syncAria(e.target);
  });

  form.addEventListener('change', (e) => {
    if (!isValidatable(e.target)) return;
    if (!supportsUserInvalid) {
      const state = fallbackDirty.get(e.target) ?? { interacted: false, blurred: false };
      state.interacted = true;
      fallbackDirty.set(e.target, state);
    }
    syncAria(e.target, true);
  }, true);

  form.addEventListener('invalid', (e) => {
    if (!isValidatable(e.target)) return;
    if (!supportsUserInvalid) {
      fallbackDirty.set(e.target, { interacted: true, blurred: true });
    }
    announced.add(e.target);
    syncAria(e.target);
  }, true);

  form.addEventListener('reset', () => {
    setTimeout(() => {
      for (const el of Array.from(form.elements)) {
        if (!isValidatable(el)) continue;
        fallbackDirty.delete(el);
        el.classList.remove('user-invalid-fallback', 'user-valid-fallback');
        syncAria(el);
      }
    });
  });
}
