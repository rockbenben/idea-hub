import { h } from '../dom';
import { t } from '../i18n';
import { adminApi, type Item } from '../api';
import { registerView, showToast } from '../main';

/** Item row shape returned by the admin items list (public Item fields + contact + ip_hash). */
type AdminItem = Item & { contact: string | null; ip_hash: string | null };

const STATUSES = ['pending', 'queued', 'in_progress', 'delivered', 'rejected'];
const CATS = ['web', 'extension', 'desktop', 'script_cli', 'game', 'other'];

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

/** Extracts the date portion of a 'YYYY-MM-DD HH:MM:SS' SQLite timestamp. */
function datePart(s: string): string {
  return s.split(' ')[0] ?? s;
}

/** Maps an item status to the status-dot modifier class (delivered/in_progress/pending, else default). */
function statusDotClass(status: string): string {
  if (status === 'delivered' || status === 'in_progress' || status === 'pending') return status;
  return '';
}

/** Labeled field wrapper for the full-field admin-edit-row editors. */
function field(label: string | null, el: Node): HTMLElement {
  return h('div', { class: 'field' }, label ? h('label', null, label) : null, el);
}

function sectionTitle(text: string): HTMLElement {
  return h('div', { class: 'notes-title', style: 'margin-top:4px' }, text);
}

registerView('admin', (root) => {
  const container = h('div', { class: 'container' });
  root.appendChild(container);

  const token = sessionStorage.getItem('admin_token');
  if (!token) return renderLogin(container);
  renderPanel(container, token);
});

function renderLogin(container: HTMLElement) {
  container.appendChild(
    h('div', { class: 'info-card', style: 'margin-top:32px' },
      h('form', {
        class: 'form',
        onsubmit: async (e: Event) => {
          e.preventDefault();
          const input = (e.target as HTMLFormElement).querySelector('input') as HTMLInputElement;
          const api = adminApi(input.value);
          try {
            await api.listItems(); // auth probe
            sessionStorage.setItem('admin_token', input.value);
            container.replaceChildren();
            renderPanel(container, input.value);
          } catch {
            showToast(t('admin.invalid_token'), true);
          }
        },
      },
        h('h2', { class: 'sheet-title', style: 'font-size:22px' }, t('admin.title')),
        h('input', { type: 'password', placeholder: t('admin.token_ph'), required: 'true', style: 'margin-top:16px' }),
        h('button', { class: 'btn', type: 'submit', style: 'margin-top:12px' }, t('admin.login'))))
  );
}

function renderPanel(container: HTMLElement, token: string) {
  const api = adminApi(token);
  const content = h('div');
  let active = 'items';

  const tabs = h('div', { class: 'admin-tabs' });
  const tab = (key: string, label: string) =>
    h('button', {
      class: `chip${active === key ? ' active' : ''}`,
      onclick: () => { active = key; renderTabs(); show(); },
    }, label);
  function renderTabs() {
    tabs.replaceChildren(
      tab('items', t('admin.tab_items')),
      tab('comments', t('admin.tab_comments')));
  }
  renderTabs();

  const pendingCount = h('span', { class: 'admin-pending-count', style: 'cursor:pointer' });
  pendingCount.onclick = () => {
    itemStatusFilter = 'pending';
    active = 'items';
    renderTabs();
    show();
  };
  const head = h('div', { class: 'admin-head' },
    h('h2', { class: 'sheet-title', style: 'margin-top:24px;font-size:26px' }, t('admin.title')),
    pendingCount);

  container.replaceChildren(head, tabs, content);

  async function show() {
    content.replaceChildren(h('div', { class: 'loading' }, t('list.loading')));
    try {
      if (active === 'items') await showItems();
      else await showComments();
    } catch (err) {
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
    const catSel = h('select', null,
      ...CATS.map((c) => {
        const o = h('option', { value: c }, t(`cat.${c}`));
        if (c === item.category) o.setAttribute('selected', 'true');
        return o;
      })) as unknown as HTMLSelectElement;

    // 流程组
    const dot = h('span', { class: `status-dot ${statusDotClass(item.status)}` });
    const rejectReasonTextarea = h('textarea', { rows: '2' }, item.reject_reason ?? '') as HTMLTextAreaElement;
    const rejectReasonField = field(t('admin.f_reject_reason'), rejectReasonTextarea);
    const syncRejectHighlight = () => {
      rejectReasonField.style.borderLeft = statusSel.value === 'rejected' ? '3px solid var(--rush)' : '';
      rejectReasonField.style.paddingLeft = statusSel.value === 'rejected' ? '8px' : '';
    };
    const statusSel = h('select', {
      onchange: () => {
        dot.className = `status-dot ${statusDotClass(statusSel.value)}`;
        syncRejectHighlight();
      },
    },
      ...STATUSES.map((s) => {
        const o = h('option', { value: s }, t(`status.${s}`));
        if (s === item.status) o.setAttribute('selected', 'true');
        return o;
      })) as unknown as HTMLSelectElement;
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
    const coverPreview = h('img', { style: 'width:120px;display:block;margin-top:4px' }) as HTMLImageElement;
    const syncPreview = () => {
      if (coverInput.value) {
        coverPreview.src = coverInput.value;
        coverPreview.style.display = '';
      } else {
        coverPreview.style.display = 'none';
      }
    };
    syncPreview();
    coverInput.addEventListener('input', syncPreview);
    const githubInput = h('input', { value: item.github_url ?? '', placeholder: t('admin.f_github') }) as HTMLInputElement;
    const demoInput = h('input', { value: item.demo_url ?? '', placeholder: t('admin.f_demo') }) as HTMLInputElement;
    const deliveredAtInput = h('input', { value: item.delivered_at ?? '', placeholder: 'YYYY-MM-DD' }) as HTMLInputElement;
    const featuredInput = h('input', { type: 'checkbox' }) as HTMLInputElement;
    featuredInput.checked = !!item.featured;

    const fetchOgBtn = h('button', {
      class: 'btn-ghost',
      onclick: async () => {
        const url = demoInput.value || githubInput.value;
        if (!url) return;
        fetchOgBtn.textContent = '…';
        try {
          const r = await api.fetchOg(url);
          if (r.image) coverInput.value = r.image;
          syncPreview();
          showToast(r.image ? t('admin.og_fetched') : t('admin.og_none'));
        } catch {
          showToast(t('admin.fetch_failed'), true);
        } finally {
          fetchOgBtn.textContent = t('admin.fetch_og');
        }
      },
    }, t('admin.fetch_og'));

    const saveBtn = h('button', {
      class: 'btn-save',
      onclick: async () => {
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
            delivered_at: deliveredAtInput.value || null,
            featured: featuredInput.checked ? 1 : 0,
          });
          if (reportResult(r, t('admin.saved'))) {
            onClose();
            show();
          }
        } catch {
          showToast(t('admin.save_failed'), true);
        }
      },
    }, t('admin.save'));

    const cancelBtn = h('button', { class: 'btn-ghost-sm', onclick: () => onClose() }, t('admin.cancel'));

    const formBody = h('div', { class: 'admin-edit-row' },
      sectionTitle(t('admin.section_request')),
      h('div', { class: 'field-row' },
        field(t('admin.f_request'), requestInput),
        field(t('admin.col_cat'), catSel)),
      h('div', { class: 'field-row' },
        field(t('admin.f_request_detail'), requestDetailTextarea),
        field(t('admin.f_request_extra'), requestExtraTextarea)),
      h('div', { class: 'field-row' },
        field(t('admin.f_reference'), referenceInput),
        field(t('admin.f_submitter'), submitterInput),
        field(t('admin.f_contact'), contactInput)),

      sectionTitle(t('admin.section_process')),
      h('div', { class: 'field-row' },
        field(t('admin.col_status'), h('div', { class: 'status-dot-row' }, dot, statusSel)),
        field(t('admin.f_number'), numberInput),
        field(t('admin.f_priority'), priorityInput),
        field(t('admin.f_rush_amount'), rushAmountInput),
        field(t('admin.f_sponsor'), sponsorInput)),
      rejectReasonField,

      sectionTitle(t('admin.section_delivery')),
      h('div', { class: 'field-row' },
        field(t('admin.f_product_name'), productNameInput),
        field(t('admin.f_product_name_en'), productNameEnInput)),
      h('div', { class: 'field-row' },
        field(t('admin.f_tagline'), taglineInput),
        field(t('admin.f_tagline_en'), taglineEnInput)),
      h('div', null,
        h('div', { style: 'display:flex;gap:8px' }, coverInput, fetchOgBtn),
        coverPreview),
      h('div', { class: 'field-row' },
        field(null, githubInput),
        field(null, demoInput)),
      h('div', { class: 'field-row' },
        field(t('admin.f_delivered_at'), deliveredAtInput),
        field(t('admin.f_created_at'), h('div', { class: 'field-readonly' }, item.created_at)),
        h('label', { class: 'check-row' }, featuredInput, t('admin.featured'))),

      h('div', { class: 'admin-actions' }, saveBtn, cancelBtn));

    return h('tr', null, h('td', { colspan: '7' }, formBody));
  }

  async function showItems() {
    const { items } = await api.listItems();
    const pendingN = items.filter((i) => i.status === 'pending').length;
    pendingCount.textContent = `${t('admin.pending_n')} ${pendingN}`;
    pendingCount.classList.toggle('has-pending', pendingN > 0);

    const statusCounts: Record<string, number> = {};
    for (const item of items) statusCounts[item.status] = (statusCounts[item.status] ?? 0) + 1;

    const itemChip = (value: string, label: string, count: number) =>
      h('button', {
        class: `chip${itemStatusFilter === value ? ' active' : ''}`,
        onclick: () => { itemStatusFilter = value; renderItemsContent(); },
      }, label, ' ', h('span', { class: 'chip-count' }, String(count)));

    const chips = h('div', { class: 'filter-bar' });

    function renderItemsContent() {
      chips.replaceChildren(
        itemChip('', t('filter.all'), items.length),
        ...STATUSES.map((s) => itemChip(s, t(`status.${s}`), statusCounts[s] ?? 0)));

      const filtered = itemStatusFilter ? items.filter((i) => i.status === itemStatusFilter) : items;
      const headers = ['#', t('admin.col_content'), t('admin.col_cat'), t('admin.col_status'), t('admin.col_number'), t('admin.col_rush'), t('admin.col_actions')];
      const table = h('table', { class: 'admin-table' },
        h('tr', null, ...headers.map((x) => h('th', null, x))));
      for (const item of filtered) {
        const dot = h('span', { class: `status-dot ${statusDotClass(item.status)}` });
        const statusSel = h('select', {
          onchange: () => {
            dot.className = `status-dot ${statusDotClass(statusSel.value)}`;
          },
        },
          ...STATUSES.map((s) => {
            const o = h('option', { value: s }, t(`status.${s}`));
            if (s === item.status) o.setAttribute('selected', 'true');
            return o;
          })) as unknown as HTMLSelectElement;
        const numInput = h('input', { value: item.number ?? '', style: 'width:56px' }) as HTMLInputElement;
        const rushInput = h('input', { value: String(item.rush_amount), style: 'width:56px', type: 'number' }) as HTMLInputElement;

        const metaParts = [`${t('meta.submitted')} ${datePart(item.created_at)}`];
        if (item.delivered_at) metaParts.push(`${t('meta.delivered')} ${datePart(item.delivered_at)}`);
        metaParts.push(`▲${item.votes_count}`);
        if (item.contact) metaParts.push(`${t('admin.f_contact')}: ${item.contact}`);

        const save = h('button', {
          class: 'btn-save',
          onclick: async () => {
            try {
              const amount = parseInt(rushInput.value, 10) || 0;
              const r = await api.patchItem(item.id, {
                status: statusSel.value,
                number: numInput.value || null,
                rush_amount: amount,
              });
              reportResult(r, t('admin.saved'));
            } catch {
              showToast(t('admin.save_failed'), true);
            }
          },
        }, t('admin.save'));
        const del = h('button', {
          class: 'btn-del',
          onclick: async () => {
            if (!confirm(`${t('admin.confirm_del')} ${item.request}`)) return;
            try {
              const r = await api.deleteItem(item.id);
              if (reportResult(r, t('admin.deleted'))) show();
            } catch {
              showToast(t('admin.delete_failed'), true);
            }
          },
        }, t('admin.del'));

        let row: HTMLElement;
        let editRow: HTMLElement | null = null;
        let editBtn: HTMLElement;
        editBtn = h('button', {
          class: 'btn-ghost-sm',
          onclick: () => {
            if (editRow) {
              editRow.remove();
              editRow = null;
              editBtn.textContent = t('admin.edit');
              return;
            }
            editRow = itemEditRow(item, () => {
              editRow?.remove();
              editRow = null;
              editBtn.textContent = t('admin.edit');
            });
            editBtn.textContent = t('admin.cancel');
            row.insertAdjacentElement('afterend', editRow);
          },
        }, t('admin.edit'));

        row = h('tr', { class: item.status === 'pending' ? 'row-pending' : '' },
          h('td', null, String(item.id)),
          h('td', null,
            h('div', { style: 'font-weight:600' }, item.request),
            item.status === 'delivered' && item.product_name
              ? h('div', { style: 'font-size:12px;color:var(--ink-soft);margin-top:2px' }, item.product_name)
              : null,
            h('div', { style: 'font-family:var(--font-mono);font-size:12px;color:var(--ink-soft);margin-top:4px' }, metaParts.join(' · '))),
          h('td', null, t(`cat.${item.category}`)),
          h('td', null, h('div', { class: 'status-dot-row' }, dot, statusSel)),
          h('td', null, numInput),
          h('td', null, rushInput),
          h('td', null, h('div', { class: 'admin-actions' }, save, editBtn, del)));
        table.appendChild(row);
      }
      content.replaceChildren(chips, table);
    }

    renderItemsContent();
  }

  async function showComments() {
    const { comments } = await api.listComments();
    const headers = ['#', t('admin.col_item'), t('admin.col_author'), t('admin.col_content'), t('admin.col_status'), ''];
    const table = h('table', { class: 'admin-table' },
      h('tr', null, ...headers.map((x) => h('th', null, x))));
    for (const c of comments) {
      const toggle = h('button', {
        class: 'btn-ghost-sm',
        onclick: async () => {
          try {
            const r = await api.patchComment(c.id, c.status === 'visible' ? 'hidden' : 'visible');
            if (reportResult(r, t('admin.saved'))) show();
          } catch {
            showToast(t('admin.update_failed'), true);
          }
        },
      }, c.status === 'visible' ? t('admin.hide') : t('admin.show'));
      const del = h('button', {
        class: 'btn-del',
        onclick: async () => {
          if (!confirm(t('admin.confirm_del'))) return;
          try {
            const r = await api.deleteComment(c.id);
            if (reportResult(r, t('admin.deleted'))) show();
          } catch {
            showToast(t('admin.delete_failed'), true);
          }
        },
      }, t('admin.del'));
      table.appendChild(h('tr', null,
        h('td', null, String(c.id)),
        h('td', null, String(c.item_id)),
        h('td', null, c.author_name ?? ''),
        h('td', null, c.content),
        h('td', null, c.status),
        h('td', null, h('div', { class: 'admin-actions' }, toggle, del))));
    }
    content.replaceChildren(table);
  }

  show();
}
