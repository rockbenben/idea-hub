import './admin.css';
import { h } from '../dom';
import { t } from '../i18n';
import { adminApi, type Item } from '../api';
import { registerView, showToast } from '../main';
import { fmtDate, fmtDateTime, ADMIN_TZ } from '../time';
import { attachFormValidation, fieldError } from '../form-validation';

/** Item row shape returned by the admin items list (public Item fields + contact + ip_hash). */
type AdminItem = Item & { contact: string | null; ip_hash: string | null };

const STATUSES = ['pending', 'queued', 'in_progress', 'delivered', 'rejected'];
const CATS = ['web', 'extension', 'desktop', 'mobile', 'script_cli', 'game', 'other'];

/** Selected items-tab status chip ('' = all). Module-level so it survives tab switches within the session. */
let itemStatusFilter = '';

type ApiResult = { success: boolean; error?: string };

/** Toasts based on {success, error} from a mutating admin API call; returns whether it succeeded. */
function reportResult(r: ApiResult, successMsg: string): boolean {
  if (r.success) {
    showToast(successMsg);
    return true;
  }
  showToast(r.error || t('admin.failed'), true);
  return false;
}

function isAuthError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg === 'unauthorized' || msg === 'HTTP 401';
}

/** Maps an item status to the status-dot modifier class (delivered/in_progress/pending, else default). */
function statusDotClass(status: string): string {
  if (status === 'delivered' || status === 'in_progress' || status === 'pending') return status;
  return '';
}

let nextFieldId = 0;

function field(label: string, el: HTMLElement | HTMLSelectElement, control = el, errEl?: HTMLElement): HTMLElement {
  control.id = `admin-field-${++nextFieldId}`;
  return h('div', { class: 'field' }, h('label', { for: control.id }, label), el, errEl);
}

function adminTable(label: string, headers: string[]) {
  const captionId = `admin-table-caption-${++nextFieldId}`;
  const body = h('tbody');
  const table = h(
    'table',
    { class: 'admin-table' },
    h('caption', { id: captionId, class: 'visually-hidden' }, label),
    h('thead', null, h('tr', null, ...headers.map((text) => h('th', { scope: 'col' }, text)))),
    body
  );
  return {
    appendRow(row: HTMLElement) {
      headers.forEach((header, index) => row.children[index].setAttribute('data-label', header));
      body.appendChild(row);
    },
    region: h('div', { class: 'admin-table-scroll', role: 'region', 'aria-labelledby': captionId, tabindex: '0' }, table),
  };
}

function sectionTitle(text: string): HTMLElement {
  return h('div', { class: 'notes-title admin-section-title' }, text);
}

/** Accessible native modal confirmation dialog using <dialog>, <form method="dialog">, and closedby fallback. */
function confirmDelete(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    const titleId = `admin-confirm-title-${++nextFieldId}`;
    const dialog = h(
      'dialog',
      { class: 'admin-confirm', 'aria-labelledby': titleId, closedby: 'any' },
      h('h1', { id: titleId, class: 'admin-confirm-title' }, t('admin.confirm_title')),
      h('p', { class: 'admin-confirm-body' }, message),
      h(
        'form',
        { method: 'dialog', class: 'admin-confirm-actions' },
        h('button', { type: 'submit', value: 'cancel', class: 'btn-ghost-sm', autofocus: true }, t('admin.cancel')),
        h('button', { type: 'submit', value: 'confirm', class: 'btn-del' }, t('admin.del'))
      )
    ) as HTMLDialogElement;

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e)) dialog.close();
      });
    }

    dialog.addEventListener(
      'close',
      () => {
        const confirmed = dialog.returnValue === 'confirm';
        dialog.returnValue = '';
        setTimeout(() => dialog.remove(), 260);
        resolve(confirmed);
      },
      { once: true }
    );

    document.body.appendChild(dialog);
    dialog.showModal();
  });
}

registerView('admin', (root) => {
  const container = h('div', { class: 'container admin' });
  root.appendChild(container);

  const token = sessionStorage.getItem('admin_token');
  if (!token) return renderLogin(container);
  renderPanel(container, token);
});

function renderLogin(container: HTMLElement) {
  const errorId = `admin-token-error-${++nextFieldId}`;
  const tokenInput = h('input', {
    type: 'password',
    required: true,
    autocomplete: 'current-password',
    'data-error': errorId,
  });
  const form = h(
    'form',
    {
      class: 'form',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        const f = e.currentTarget as HTMLFormElement;
        const input = f.querySelector('input')!;
        const button = f.querySelector('button')!;
        if (button.disabled) return;
        button.disabled = true;
        const token = input.value;
        try {
          await adminApi(token).listItems();
          if (!container.isConnected) return;
          sessionStorage.setItem('admin_token', token);
          container.replaceChildren();
          renderPanel(container, token);
        } catch (err) {
          if (container.isConnected) showToast(t(isAuthError(err) ? 'admin.invalid_token' : 'list.error'), true);
        } finally {
          button.disabled = false;
        }
      },
    },
    h('h1', { class: 'sheet-title' }, t('admin.title')),
    field(t('admin.token_ph'), tokenInput, tokenInput, fieldError(errorId, t('form.required_field'))),
    h('button', { class: 'btn', type: 'submit' }, t('admin.login'))
  ) as HTMLFormElement;
  attachFormValidation(form);
  container.appendChild(h('div', { class: 'admin-login' }, form));
}

function renderPanel(container: HTMLElement, token: string) {
  const api = adminApi(token);
  const content = h('div');
  let active: 'items' | 'comments' = 'items';
  let requestId = 0;

  const tabs = h('div', { class: 'admin-tabs' });
  const tab = (key: typeof active, label: string) =>
    h(
      'button',
      {
        type: 'button',
        class: `chip${active === key ? ' active' : ''}`,
        value: key,
        'aria-pressed': String(active === key),
        onclick: () => {
          active = key;
          syncTabs();
          show();
        },
      },
      label
    );
  tabs.appendChild(tab('items', t('admin.tab_items')));
  tabs.appendChild(tab('comments', t('admin.tab_comments')));
  function syncTabs() {
    for (const button of tabs.querySelectorAll('button')) {
      const selected = button.value === active;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    }
  }

  const pendingCount = h('button', { class: 'admin-pending-count', type: 'button', hidden: true });
  pendingCount.onclick = () => {
    itemStatusFilter = 'pending';
    active = 'items';
    syncTabs();
    show();
  };
  const logout = h(
    'button',
    {
      class: 'btn-ghost',
      type: 'button',
      onclick: () => {
        sessionStorage.removeItem('admin_token');
        itemStatusFilter = '';
        container.replaceChildren();
        renderLogin(container);
        container.querySelector('input')?.focus();
      },
    },
    t('admin.logout')
  );
  const head = h('div', { class: 'admin-head' }, h('h1', { class: 'sheet-title' }, t('admin.title')), pendingCount, logout);

  container.replaceChildren(head, tabs, content);

  async function show() {
    if (!content.isConnected) return;
    const id = ++requestId;
    content.replaceChildren(h('div', { class: 'loading', role: 'status' }, t('list.loading')));
    try {
      if (active === 'items') await showItems(id);
      else await showComments(id);
    } catch (err) {
      if (!isCurrent(id)) return;
      if (isAuthError(err)) {
        sessionStorage.removeItem('admin_token');
        showToast(t('admin.session_expired'), true);
        container.replaceChildren();
        renderLogin(container);
        return;
      }
      showToast(t('list.error'), true);
      content.replaceChildren(h('div', { class: 'empty' }, t('list.error')));
    }
  }

  function isCurrent(id: number): boolean {
    return content.isConnected && id === requestId;
  }

  /** Full inline edit form for one item (every field, in three sections), rendered as a <tr>
   *  inserted below its compact row. */
  function itemEditRow(item: AdminItem, onClose: () => void): HTMLElement {
    // 登记组 — 访客提交
    const requestInput = h('input', { value: item.request }) as HTMLInputElement;
    const requestDetailTextarea = h('textarea', { rows: '3' }, item.request_detail ?? '') as HTMLTextAreaElement;
    const requestExtraTextarea = h('textarea', { rows: '2' }, item.request_extra ?? '') as HTMLTextAreaElement;
    const referenceInput = h('input', { value: item.reference_url ?? '', placeholder: 'https://…' }) as HTMLInputElement;
    const submitterInput = h('input', { value: item.submitter ?? '' }) as HTMLInputElement;
    const contactInput = h('input', { value: item.contact ?? '' }) as HTMLInputElement;
    const catSel = h(
      'select',
      null,
      ...CATS.map((c) => h('option', { value: c, selected: c === item.category }, t(`cat.${c}`)))
    ) as unknown as HTMLSelectElement;

    // 流程组
    const dot = h('span', { class: `status-dot ${statusDotClass(item.status)}` });
    const rejectReasonTextarea = h('textarea', { rows: '2' }, item.reject_reason ?? '') as HTMLTextAreaElement;
    const rejectReasonField = field(t('admin.f_reject_reason'), rejectReasonTextarea);
    const syncRejectHighlight = () => {
      rejectReasonField.classList.toggle('is-rejected', statusSel.value === 'rejected');
    };
    const statusSel = h(
      'select',
      {
        onchange: () => {
          dot.className = `status-dot ${statusDotClass(statusSel.value)}`;
          syncRejectHighlight();
        },
      },
      ...STATUSES.map((s) => h('option', { value: s, selected: s === item.status }, t(`status.${s}`)))
    ) as unknown as HTMLSelectElement;
    syncRejectHighlight();
    const priorityInput = h('input', { type: 'number', value: String(item.priority) }) as HTMLInputElement;
    const rushAmountInput = h('input', { type: 'number', value: String(item.rush_amount) }) as HTMLInputElement;
    const sponsorInput = h('input', { value: item.sponsor_name ?? '' }) as HTMLInputElement;
    const numberInput = h('input', { value: item.number ?? '' }) as HTMLInputElement;

    // 交付组
    const productNameInput = h('input', { value: item.product_name ?? '' }) as HTMLInputElement;
    const productNameEnInput = h('input', { value: item.product_name_en ?? '' }) as HTMLInputElement;
    const taglineInput = h('input', { value: item.tagline ?? '' }) as HTMLInputElement;
    const taglineEnInput = h('input', { value: item.tagline_en ?? '' }) as HTMLInputElement;
    const coverInput = h('input', { value: item.cover_url ?? '', placeholder: t('admin.f_cover') }) as HTMLInputElement;
    const coverPreview = h('img', { alt: '', class: 'admin-cover-preview', decoding: 'async' }) as HTMLImageElement;
    const syncPreview = () => {
      if (coverInput.value) {
        coverPreview.src = coverInput.value;
        coverPreview.hidden = false;
      } else {
        coverPreview.hidden = true;
      }
    };
    syncPreview();
    coverInput.addEventListener('input', syncPreview);
    const githubInput = h('input', { value: item.github_url ?? '', placeholder: t('admin.f_github') }) as HTMLInputElement;
    const demoInput = h('input', { value: item.demo_url ?? '', placeholder: t('admin.f_demo') }) as HTMLInputElement;
    const deliveredAtInput = h('input', { value: item.delivered_at ?? '', placeholder: 'YYYY-MM-DD' }) as HTMLInputElement;
    const featuredInput = h('input', { type: 'checkbox' }) as HTMLInputElement;
    featuredInput.checked = !!item.featured;

    const fetchOgBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn-ghost',
        onclick: async () => {
          const url = demoInput.value || githubInput.value;
          if (!url || fetchOgBtn.hasAttribute('aria-disabled')) return;
          fetchOgBtn.setAttribute('aria-disabled', 'true');
          const previousCover = coverInput.value;
          fetchOgBtn.textContent = '…';
          try {
            const r = await api.fetchOg(url);
            if (!fetchOgBtn.isConnected || previousCover !== coverInput.value || url !== (demoInput.value || githubInput.value)) return;
            if (r.image) coverInput.value = r.image;
            syncPreview();
            showToast(r.image ? t('admin.og_fetched') : t('admin.og_none'));
          } catch {
            showToast(t('admin.fetch_failed'), true);
          } finally {
            fetchOgBtn.removeAttribute('aria-disabled');
            fetchOgBtn.textContent = t('admin.fetch_og');
          }
        },
      },
      t('admin.fetch_og')
    );

    const saveBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn-save',
        onclick: async () => {
          if (saveBtn.hasAttribute('aria-disabled')) return;
          saveBtn.setAttribute('aria-disabled', 'true');
          try {
            const priority = parseInt(priorityInput.value, 10);
            const rushAmount = parseInt(rushAmountInput.value, 10) || 0;
            const r = await api.patchItem(item.id, {
              request: requestInput.value,
              request_detail: requestDetailTextarea.value || null,
              request_extra: requestExtraTextarea.value || null,
              reference_url: referenceInput.value || null,
              submitter: submitterInput.value || null,
              contact: contactInput.value || null,
              category: catSel.value,
              status: statusSel.value,
              reject_reason: rejectReasonTextarea.value || null,
              priority: Number.isFinite(priority) ? priority : 0,
              rush_amount: rushAmount,
              sponsor_name: sponsorInput.value || null,
              number: numberInput.value || null,
              product_name: productNameInput.value || null,
              product_name_en: productNameEnInput.value || null,
              tagline: taglineInput.value || null,
              tagline_en: taglineEnInput.value || null,
              cover_url: coverInput.value || null,
              github_url: githubInput.value || null,
              demo_url: demoInput.value || null,
              ...(deliveredAtInput.value !== (item.delivered_at ?? '')
                ? { delivered_at: deliveredAtInput.value || null }
                : {}),
              featured: featuredInput.checked ? 1 : 0,
            });
            if (saveBtn.isConnected && reportResult(r, t('admin.saved'))) {
              onClose();
              show();
            }
          } catch {
            if (saveBtn.isConnected) showToast(t('admin.save_failed'), true);
          } finally {
            saveBtn.removeAttribute('aria-disabled');
          }
        },
      },
      t('admin.save')
    );

    const cancelBtn = h('button', { type: 'button', class: 'btn-ghost-sm', onclick: () => onClose() }, t('admin.cancel'));

    const formBody = h(
      'div',
      { class: 'admin-edit-row' },
      sectionTitle(t('admin.section_request')),
      h('div', { class: 'field-row' }, field(t('admin.f_request'), requestInput), field(t('admin.col_cat'), catSel)),
      h(
        'div',
        { class: 'field-row' },
        field(t('admin.f_request_detail'), requestDetailTextarea),
        field(t('admin.f_request_extra'), requestExtraTextarea)
      ),
      h(
        'div',
        { class: 'field-row' },
        field(t('admin.f_reference'), referenceInput),
        field(t('admin.f_submitter'), submitterInput),
        field(t('admin.f_contact'), contactInput)
      ),

      sectionTitle(t('admin.section_process')),
      h(
        'div',
        { class: 'field-row' },
        field(t('admin.col_status'), h('div', { class: 'status-dot-row' }, dot, statusSel), statusSel),
        field(t('admin.f_number'), numberInput),
        field(t('admin.f_priority'), priorityInput),
        field(t('admin.f_rush_amount'), rushAmountInput),
        field(t('admin.f_sponsor'), sponsorInput)
      ),
      rejectReasonField,

      sectionTitle(t('admin.section_delivery')),
      h(
        'div',
        { class: 'field-row' },
        field(t('admin.f_product_name'), productNameInput),
        field(t('admin.f_product_name_en'), productNameEnInput)
      ),
      h(
        'div',
        { class: 'field-row' },
        field(t('admin.f_tagline'), taglineInput),
        field(t('admin.f_tagline_en'), taglineEnInput)
      ),
      h(
        'div',
        null,
        field(t('admin.f_cover'), h('div', { class: 'admin-cover-row' }, coverInput, fetchOgBtn), coverInput),
        coverPreview
      ),
      h('div', { class: 'field-row' }, field(t('admin.f_github'), githubInput), field(t('admin.f_demo'), demoInput)),
      h(
        'div',
        { class: 'field-row' },
        field(t('admin.f_delivered_at'), deliveredAtInput),
        h('div', { class: 'field' }, t('admin.f_created_at'), h('div', { class: 'field-readonly' }, fmtDateTime(item.created_at, ADMIN_TZ))),
        h('label', { class: 'check-row' }, featuredInput, t('admin.featured'))
      ),

      h('div', { class: 'admin-actions' }, saveBtn, cancelBtn)
    );

    return h('tr', null, h('td', { colspan: '7' }, formBody));
  }

  async function showItems(id: number) {
    const { items } = await api.listItems();
    if (!isCurrent(id)) return;
    const statusCounts: Record<string, number> = {};
    for (const item of items) statusCounts[item.status] = (statusCounts[item.status] ?? 0) + 1;
    function refreshPendingCount() {
      const count = statusCounts.pending ?? 0;
      pendingCount.textContent = `${t('admin.pending_n')} ${count}`;
      pendingCount.hidden = false;
      pendingCount.classList.toggle('has-pending', count > 0);
    }
    refreshPendingCount();

    const itemChip = (value: string, label: string, count: number) =>
      h(
        'button',
        {
          type: 'button',
          class: `chip${itemStatusFilter === value ? ' active' : ''}`,
          value,
          'aria-pressed': String(itemStatusFilter === value),
          onclick: () => {
            itemStatusFilter = value;
            renderItemsContent();
            chips.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
          },
        },
        label,
        ' ',
        h('span', { class: 'chip-count' }, String(count))
      );

    const chips = h('div', { class: 'filter-bar' });

    function renderItemsContent() {
      chips.replaceChildren(
        itemChip('', t('filter.all'), items.length),
        ...STATUSES.map((s) => itemChip(s, t(`status.${s}`), statusCounts[s] ?? 0))
      );

      const filtered = itemStatusFilter ? items.filter((i) => i.status === itemStatusFilter) : items;
      if (!filtered.length) {
        content.replaceChildren(chips, h('p', { class: 'empty', role: 'status' }, t('admin.no_items')));
        return;
      }
      const headers = ['#', t('admin.col_content'), t('admin.col_cat'), t('admin.col_status'), t('admin.col_number'), t('admin.col_rush'), t('admin.col_actions')];
      const { appendRow, region } = adminTable(t('admin.tab_items'), headers);
      for (const item of filtered) {
        const itemLabel = `#${item.id} ${item.request}`;
        const dot = h('span', { class: `status-dot ${statusDotClass(item.status)}` });
        const statusSel = h(
          'select',
          {
            'aria-label': `${t('admin.col_status')} · ${itemLabel}`,
            onchange: () => {
              dot.className = `status-dot ${statusDotClass(statusSel.value)}`;
            },
          },
          ...STATUSES.map((s) => h('option', { value: s, selected: s === item.status }, t(`status.${s}`)))
        ) as unknown as HTMLSelectElement;
        const numInput = h('input', {
          'aria-label': `${t('admin.col_number')} · ${itemLabel}`,
          value: item.number ?? '',
          class: 'compact-number',
        }) as HTMLInputElement;
        const rushInput = h('input', {
          'aria-label': `${t('admin.col_rush')} · ${itemLabel}`,
          value: String(item.rush_amount),
          class: 'compact-number',
          type: 'number',
        }) as HTMLInputElement;

        const metaParts = [`${t('meta.submitted')} ${fmtDate(item.created_at, ADMIN_TZ)}`];
        if (item.delivered_at) metaParts.push(`${t('meta.delivered')} ${fmtDate(item.delivered_at, ADMIN_TZ)}`);
        metaParts.push(`▲${item.votes_count}`);
        if (item.contact) metaParts.push(`${t('admin.f_contact')}: ${item.contact}`);

        const save = h(
          'button',
          {
            type: 'button',
            class: 'btn-save',
            'aria-label': `${t('admin.save')} · ${itemLabel}`,
            onclick: async () => {
              if (save.hasAttribute('aria-disabled') || editRow) return;
              save.setAttribute('aria-disabled', 'true');
              editBtn.setAttribute('aria-disabled', 'true');
              try {
                const changes = {
                  status: statusSel.value,
                  number: numInput.value || null,
                  rush_amount: parseInt(rushInput.value, 10) || 0,
                };
                const r = await api.patchItem(item.id, changes);
                if (save.isConnected && reportResult(r, t('admin.saved'))) {
                  const previousStatus = item.status;
                  Object.assign(item, changes);
                  if (changes.status !== previousStatus) {
                    statusCounts[previousStatus]--;
                    statusCounts[changes.status] = (statusCounts[changes.status] ?? 0) + 1;
                    for (const chip of chips.querySelectorAll('button')) {
                      if (chip.value) chip.querySelector('.chip-count')!.textContent = String(statusCounts[chip.value] ?? 0);
                    }
                    refreshPendingCount();
                  }
                  row.classList.toggle('row-pending', item.status === 'pending');
                  if (itemStatusFilter && item.status !== itemStatusFilter) {
                    row.remove();
                    if (!statusCounts[itemStatusFilter]) renderItemsContent();
                    chips.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
                  }
                }
              } catch {
                showToast(t('admin.save_failed'), true);
              } finally {
                save.removeAttribute('aria-disabled');
                editBtn.removeAttribute('aria-disabled');
              }
            },
          },
          t('admin.save')
        );
        const del = h(
          'button',
          {
            type: 'button',
            class: 'btn-del',
            'aria-label': `${t('admin.del')} · ${itemLabel}`,
            onclick: async () => {
              if (!(await confirmDelete(`${t('admin.confirm_del')} ${item.request}`))) return;
              try {
                const r = await api.deleteItem(item.id);
                if (reportResult(r, t('admin.deleted'))) show();
              } catch {
                showToast(t('admin.delete_failed'), true);
              }
            },
          },
          t('admin.del')
        );

        let row: HTMLElement;
        let editRow: HTMLElement | null = null;
        let editBtn: HTMLElement;
        editBtn = h(
          'button',
          {
            type: 'button',
            class: 'btn-ghost-sm',
            'aria-expanded': 'false',
            'aria-label': `${t('admin.edit')} · ${itemLabel}`,
            onclick: () => {
              if (editBtn.hasAttribute('aria-disabled')) return;
              if (editRow) {
                editRow.remove();
                editRow = null;
                save.removeAttribute('aria-disabled');
                editBtn.setAttribute('aria-expanded', 'false');
                editBtn.textContent = t('admin.edit');
                editBtn.setAttribute('aria-label', `${t('admin.edit')} · ${itemLabel}`);
                return;
              }
              editRow = itemEditRow(item, () => {
                editRow?.remove();
                editRow = null;
                save.removeAttribute('aria-disabled');
                editBtn.setAttribute('aria-expanded', 'false');
                editBtn.textContent = t('admin.edit');
                editBtn.setAttribute('aria-label', `${t('admin.edit')} · ${itemLabel}`);
                editBtn.focus();
              });
              save.setAttribute('aria-disabled', 'true');
              editBtn.setAttribute('aria-expanded', 'true');
              editBtn.textContent = t('admin.cancel');
              editBtn.setAttribute('aria-label', `${t('admin.cancel')} · ${itemLabel}`);
              row.insertAdjacentElement('afterend', editRow);
              editRow.querySelector('input')?.focus();
            },
          },
          t('admin.edit')
        );

        row = h(
          'tr',
          { class: item.status === 'pending' ? 'row-pending' : '' },
          h('td', null, String(item.id)),
          h(
            'td',
            null,
            h('div', { class: 'admin-item-title' }, item.request),
            item.status === 'delivered' && item.product_name
              ? h('div', { class: 'admin-item-product' }, item.product_name)
              : null,
            h('div', { class: 'admin-item-meta' }, metaParts.join(' · '))
          ),
          h('td', null, t(`cat.${item.category}`)),
          h('td', null, h('div', { class: 'status-dot-row' }, dot, statusSel)),
          h('td', null, numInput),
          h('td', null, rushInput),
          h('td', null, h('div', { class: 'admin-actions' }, save, editBtn, del))
        );
        appendRow(row);
      }
      content.replaceChildren(chips, region);
    }

    renderItemsContent();
  }

  async function showComments(id: number) {
    const { comments } = await api.listComments();
    if (!isCurrent(id)) return;
    if (!comments.length) {
      content.replaceChildren(h('p', { class: 'empty', role: 'status' }, t('admin.no_comments')));
      return;
    }
    const headers = ['#', t('admin.col_item'), t('admin.col_author'), t('admin.col_content'), t('admin.col_status'), t('admin.col_actions')];
    const { appendRow, region } = adminTable(t('admin.tab_comments'), headers);
    for (const c of comments) {
      const commentLabel = `#${c.id}`;
      const toggleText = c.status === 'visible' ? t('admin.hide') : t('admin.show');
      const toggle = h(
        'button',
        {
          type: 'button',
          class: 'btn-ghost-sm',
          'aria-label': `${toggleText} · ${commentLabel}`,
          onclick: async () => {
            try {
              const r = await api.patchComment(c.id, c.status === 'visible' ? 'hidden' : 'visible');
              if (reportResult(r, t('admin.saved'))) show();
            } catch {
              showToast(t('admin.update_failed'), true);
            }
          },
        },
        toggleText
      );
      const del = h(
        'button',
        {
          type: 'button',
          class: 'btn-del',
          'aria-label': `${t('admin.del')} · ${commentLabel}`,
          onclick: async () => {
            if (!(await confirmDelete(t('admin.confirm_del')))) return;
            try {
              const r = await api.deleteComment(c.id);
              if (reportResult(r, t('admin.deleted'))) show();
            } catch {
              showToast(t('admin.delete_failed'), true);
            }
          },
        },
        t('admin.del')
      );
      appendRow(
        h(
          'tr',
          null,
          h('td', null, String(c.id)),
          h('td', null, String(c.item_id)),
          h('td', null, c.author_name || t('idea.anonymous')),
          h('td', null, c.content),
          h('td', null, t(c.status === 'visible' ? 'admin.visible' : 'admin.hidden')),
          h('td', null, h('div', { class: 'admin-actions' }, toggle, del))
        )
      );
    }
    content.replaceChildren(region);
  }

  show();
}
