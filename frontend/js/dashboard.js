function resolveApiBase() {
  if (window.RETINA_API_BASE) {
    return window.RETINA_API_BASE.replace(/\/+$/, '');
  }
  const { protocol, port } = window.location;
  if (protocol === 'file:' || (port && !['80', '443', '8080'].includes(port))) {
    return 'http://localhost:4000/api';
  }
  return '/api';
}

const API_BASE = resolveApiBase();
const TOKEN_KEY = 'retina_auth_token';

const state = {
  token: sessionStorage.getItem(TOKEN_KEY) || '',
  user: null,
  products: [],
  lots: [],
  transactions: [],
  invoices: [],
  enquiries: [],
  gstSettings: [],
  users: []
};

function makeKey(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  }
  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (options.rawResponse) {
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Request failed (${res.status})`);
    }
    return res;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/login') {
      logout();
    }
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data;
}

function showMsg(el, type, text) {
  el.hidden = false;
  el.className = `form-feedback ${type}`;
  el.textContent = text;
}

function showGlobal(type, text) {
  const el = document.getElementById('globalDashFeedback');
  showMsg(el, type, text);
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function logout() {
  state.token = '';
  state.user = null;
  sessionStorage.removeItem(TOKEN_KEY);
  document.getElementById('loginView').hidden = false;
  document.getElementById('dashboardView').hidden = true;
  document.getElementById('logoutBtn').hidden = true;
}

function renderStock() {
  let totalBags = 0;
  let totalKg = 0;

  const tbody = document.getElementById('lotsTableBody');
  tbody.innerHTML = '';

  state.lots.forEach((lot) => {
    totalBags += Number(lot.bags_on_hand);
    totalKg += Number(lot.kg_on_hand);

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong></strong><br><small class="muted-text"></small></td>
      <td><strong></strong><br><small class="muted-text"></small></td>
      <td>${lot.bag_size_kg} kg</td>
      <td><strong>${Number(lot.bags_on_hand).toFixed(2)}</strong></td>
      <td>${Number(lot.kg_on_hand).toFixed(2)}</td>
      <td>${Number(lot.quintals_on_hand).toFixed(2)}</td>
      <td>${Number(lot.tons_on_hand).toFixed(3)}</td>
      <td>${lot.hsn_code} (${Number(lot.gst_rate_percent)}%)</td>
    `;
    const cells = tr.querySelectorAll('td');
    cells[0].querySelector('strong').textContent = `${lot.variety} (${lot.brand})`;
    cells[0].querySelector('small').textContent = lot.grade;
    cells[1].querySelector('strong').textContent = lot.lot_number;
    cells[1].querySelector('small').textContent = lot.rice_mill;
    tbody.appendChild(tr);
  });

  document.getElementById('kpiBags').textContent = totalBags.toLocaleString(undefined, { maximumFractionDigits: 2 });
  document.getElementById('kpiKg').textContent = `${totalKg.toLocaleString(undefined, { maximumFractionDigits: 2 })} kg`;
  document.getElementById('kpiQuintals').textContent = (totalKg / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
  document.getElementById('kpiTons').textContent = (totalKg / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 });

  const lotSelect = document.getElementById('txLot');
  lotSelect.innerHTML = '';
  state.lots.forEach((lot) => {
    const opt = document.createElement('option');
    opt.value = String(lot.id);
    opt.textContent = `${lot.lot_number} • ${lot.variety} (${lot.bag_size_kg} kg) [${Number(lot.bags_on_hand)} bags]`;
    lotSelect.appendChild(opt);
  });

  const txBody = document.getElementById('txTableBody');
  txBody.innerHTML = '';
  state.transactions.forEach((tx) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${tx.tx_code}</td>
      <td><span class="category-pill">${tx.tx_type.replace('_', ' ')}</span></td>
      <td>${tx.lot_number} • ${tx.variety}</td>
      <td></td>
      <td>${Number(tx.bags_delta) > 0 ? '+' : ''}${Number(tx.bags_delta).toFixed(2)}</td>
      <td>${Number(tx.total_kg).toFixed(1)} kg</td>
      <td></td>
    `;
    tr.children[3].textContent = tx.party_name;
    tr.children[6].textContent = tx.created_by_name;
    txBody.appendChild(tr);
  });

  refreshInvoiceItemSelects();
}

function renderInvoices() {
  const tbody = document.getElementById('invoicesTableBody');
  tbody.innerHTML = '';

  state.invoices.forEach((inv) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${inv.invoice_number}</strong></td>
      <td>${inv.invoice_type.replace('_', ' ')}</td>
      <td></td>
      <td>INR ${Number(inv.subtotal).toFixed(2)}</td>
      <td>INR ${Number(inv.gst_total).toFixed(2)}</td>
      <td><strong>INR ${Number(inv.grand_total).toFixed(2)}</strong></td>
      <td class="btn-row"></td>
    `;
    tr.children[2].textContent = inv.party_name;

    const actionsTd = tr.children[6];
    const pdfBtn = document.createElement('button');
    pdfBtn.type = 'button';
    pdfBtn.className = 'btn btn-outline btn-sm';
    pdfBtn.textContent = 'Download PDF';
    pdfBtn.addEventListener('click', () => downloadInvoicePdf(inv.id, inv.invoice_number));

    const waBtn = document.createElement('button');
    waBtn.type = 'button';
    waBtn.className = 'btn btn-whatsapp btn-sm';
    waBtn.textContent = 'WhatsApp';
    waBtn.addEventListener('click', () => shareInvoiceWhatsapp(inv.id));

    actionsTd.appendChild(pdfBtn);
    actionsTd.appendChild(waBtn);
    tbody.appendChild(tr);
  });
}

async function downloadInvoicePdf(id, invoiceNumber) {
  try {
    const res = await apiFetch(`/invoices/${id}/pdf`, { rawResponse: true });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoiceNumber}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    showGlobal('error', err.message);
  }
}

async function shareInvoiceWhatsapp(id) {
  try {
    const share = await apiFetch(`/invoices/${id}/whatsapp`);
    window.open(share.url, '_blank', 'noopener,noreferrer');
  } catch (err) {
    showGlobal('error', err.message);
  }
}

function renderEnquiries() {
  const tbody = document.getElementById('enquiriesTableBody');
  tbody.innerHTML = '';

  state.enquiries.forEach((enq) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${enq.enquiry_code}</strong></td>
      <td></td>
      <td></td>
      <td></td>
      <td></td>
    `;
    tr.children[1].textContent = `${enq.customer_name}${enq.business_name ? ` (${enq.business_name})` : ''}`;
    tr.children[2].textContent = `${enq.city} • ${enq.phone}`;
    tr.children[3].textContent = `${enq.commodity_label} — ${enq.quantity_value} ${enq.quantity_unit}${enq.bag_size_kg ? ` (${enq.bag_size_kg}kg)` : ''}`;

    const select = document.createElement('select');
    ['new', 'contacted', 'quoted', 'closed'].forEach((st) => {
      const opt = document.createElement('option');
      opt.value = st;
      opt.textContent = st;
      opt.selected = enq.status === st;
      select.appendChild(opt);
    });
    select.addEventListener('change', async () => {
      try {
        await apiFetch(`/enquiries/${enq.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: select.value })
        });
        showGlobal('success', `Updated ${enq.enquiry_code} to ${select.value}.`);
      } catch (err) {
        showGlobal('error', err.message);
      }
    });
    tr.children[4].appendChild(select);
    tbody.appendChild(tr);
  });
}

function renderSettingsAndUsers() {
  const canEditGst = ['owner', 'manager'].includes(state.user?.role);
  const tbody = document.getElementById('gstSettingsTableBody');
  tbody.innerHTML = '';

  state.gstSettings.forEach((s) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${s.label}</strong></td>
      <td><input type="text" class="gst-hsn-in" value="${s.hsn_code}" ${canEditGst ? '' : 'disabled'} style="min-width:110px;" /></td>
      <td><input type="number" class="gst-rate-in" min="0" max="28" step="0.01" value="${s.gst_rate_percent}" ${canEditGst ? '' : 'disabled'} style="width:85px;" /></td>
      <td><input type="checkbox" class="gst-ca-in" ${s.ca_confirmed ? 'checked' : ''} ${canEditGst ? '' : 'disabled'} /></td>
      <td></td>
    `;
    if (canEditGst) {
      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn btn-outline btn-sm';
      saveBtn.textContent = 'Save';
      saveBtn.addEventListener('click', async () => {
        try {
          await apiFetch(`/settings/gst/${s.id}`, {
            method: 'PUT',
            body: JSON.stringify({
              hsnCode: tr.querySelector('.gst-hsn-in').value.trim(),
              gstRatePercent: Number(tr.querySelector('.gst-rate-in').value),
              caConfirmed: tr.querySelector('.gst-ca-in').checked,
              notes: s.notes
            })
          });
          showGlobal('success', `Saved GST/HSN setting: ${s.setting_code}`);
          await loadAllData();
        } catch (err) {
          showGlobal('error', err.message);
        }
      });
      tr.children[4].appendChild(saveBtn);
    } else {
      tr.children[4].textContent = 'Owner/Manager only';
    }
    tbody.appendChild(tr);
  });

  const usersCard = document.getElementById('usersManagementCard');
  if (state.user?.role !== 'owner') {
    usersCard.hidden = true;
    return;
  }
  usersCard.hidden = false;

  const uBody = document.getElementById('usersTableBody');
  uBody.innerHTML = '';
  state.users.forEach((u) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${u.username}</td><td></td><td><span class="role-badge">${u.role}</span></td><td>${u.is_active ? 'Active' : 'Disabled'}</td>`;
    tr.children[1].textContent = u.full_name;
    uBody.appendChild(tr);
  });
}

function addInvoiceRow() {
  const container = document.getElementById('invoiceItemsContainer');
  const row = document.createElement('div');
  row.className = 'invoice-item-row';
  row.innerHTML = `
    <div class="form-group" style="margin:0;">
      <label>Stock Lot *</label>
      <select class="inv-lot-select" required></select>
    </div>
    <div class="form-group" style="margin:0;">
      <label>Bags *</label>
      <input type="number" class="inv-bags-input" min="0.1" step="any" required value="1" />
    </div>
    <div class="form-group" style="margin:0;">
      <label>Rate / Bag (INR) *</label>
      <input type="number" class="inv-rate-input" min="0" step="any" required value="0" />
    </div>
    <button type="button" class="btn btn-outline btn-danger-outline btn-sm inv-remove-btn">Remove</button>
  `;

  row.querySelector('.inv-remove-btn').addEventListener('click', () => {
    if (container.children.length > 1) {
      row.remove();
      updateInvoicePreview();
    }
  });
  row.querySelectorAll('select, input').forEach((el) => {
    el.addEventListener('input', updateInvoicePreview);
    el.addEventListener('change', updateInvoicePreview);
  });

  container.appendChild(row);
  refreshInvoiceItemSelects();
  updateInvoicePreview();
}

function refreshInvoiceItemSelects() {
  document.querySelectorAll('.inv-lot-select').forEach((sel) => {
    const prev = sel.value;
    sel.innerHTML = '';
    state.lots.forEach((lot) => {
      const opt = document.createElement('option');
      opt.value = String(lot.id);
      opt.dataset.gst = String(lot.gst_rate_percent || 0);
      opt.textContent = `${lot.lot_number} • ${lot.variety} (${lot.bag_size_kg} kg) [${Number(lot.bags_on_hand)} bags | GST ${Number(lot.gst_rate_percent)}%]`;
      sel.appendChild(opt);
    });
    if (prev) sel.value = prev;
  });
}

function updateInvoicePreview() {
  let subtotal = 0;
  let gst = 0;

  document.querySelectorAll('.invoice-item-row').forEach((row) => {
    const sel = row.querySelector('.inv-lot-select');
    const bags = Number(row.querySelector('.inv-bags-input').value) || 0;
    const rate = Number(row.querySelector('.inv-rate-input').value) || 0;
    const gstPct = Number(sel?.selectedOptions[0]?.dataset?.gst || 0);
    const taxable = bags * rate;
    const itemGst = taxable * (gstPct / 100);
    subtotal += taxable;
    gst += itemGst;
  });

  const grand = subtotal + gst;
  document.getElementById('invoicePreviewTotals').textContent =
    `Subtotal: INR ${subtotal.toFixed(2)} • GST: INR ${gst.toFixed(2)} • Grand Total: INR ${grand.toFixed(2)}`;
}

async function loadAllData() {
  const requests = [
    apiFetch('/public/products?category=all'),
    apiFetch('/stock/lots'),
    apiFetch('/stock/transactions?limit=30'),
    apiFetch('/invoices?limit=50'),
    apiFetch('/enquiries'),
    apiFetch('/settings/gst')
  ];
  if (state.user?.role === 'owner') {
    requests.push(apiFetch('/auth/users'));
  }

  const [prodRes, lotsRes, txRes, invRes, enqRes, gstRes, usersRes] = await Promise.all(requests);
  state.products = prodRes.items || [];
  state.lots = lotsRes.items || [];
  state.transactions = txRes.items || [];
  state.invoices = invRes.items || [];
  state.enquiries = enqRes.items || [];
  state.gstSettings = gstRes.items || [];
  state.users = usersRes?.items || [];

  const lotProdSel = document.getElementById('lotProduct');
  lotProdSel.innerHTML = '';
  state.products.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = String(p.id);
    opt.textContent = `${p.name_en} (${p.grade})`;
    lotProdSel.appendChild(opt);
  });

  renderStock();
  renderInvoices();
  renderEnquiries();
  renderSettingsAndUsers();
}

function enterDashboard(user) {
  state.user = user;
  document.getElementById('loginView').hidden = true;
  document.getElementById('dashboardView').hidden = false;
  document.getElementById('logoutBtn').hidden = false;
  document.getElementById('currentUserName').textContent = user.fullName;
  document.getElementById('currentUserRole').textContent = user.role.replace('_', ' ');

  const canCreateLot = ['owner', 'manager', 'storekeeper'].includes(user.role);
  document.getElementById('createLotCard').hidden = !canCreateLot;

  if (user.mustChangePassword) {
    document.getElementById('changePasswordCard').hidden = false;
  }

  if (document.getElementById('invoiceItemsContainer').children.length === 0) {
    addInvoiceRow();
  }
  loadAllData();
}

function bindEvents() {
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = document.getElementById('loginFeedback');
    feedback.hidden = true;
    try {
      const data = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: document.getElementById('loginUsername').value.trim(),
          password: document.getElementById('loginPassword').value
        })
      });
      state.token = data.token;
      sessionStorage.setItem(TOKEN_KEY, data.token);
      enterDashboard(data.user);
    } catch (err) {
      showMsg(feedback, 'error', err.message);
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', logout);
  document.getElementById('refreshAllBtn').addEventListener('click', () => loadAllData());

  document.getElementById('togglePasswordCardBtn').addEventListener('click', () => {
    const card = document.getElementById('changePasswordCard');
    card.hidden = !card.hidden;
  });

  document.getElementById('changePasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('cpFeedback');
    try {
      const res = await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: document.getElementById('cpCurrent').value,
          newPassword: document.getElementById('cpNew').value
        })
      });
      showMsg(fb, 'success', res.message);
      e.target.reset();
    } catch (err) {
      showMsg(fb, 'error', err.message);
    }
  });

  document.querySelectorAll('.dash-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.dash-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach((p) => { p.hidden = true; });
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).hidden = false;
    });
  });

  document.getElementById('createLotForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/stock/lots', {
        method: 'POST',
        body: JSON.stringify({
          productId: Number(document.getElementById('lotProduct').value),
          lotNumber: document.getElementById('lotNumber').value.trim(),
          riceMill: document.getElementById('lotMill').value.trim(),
          bagSizeKg: Number(document.getElementById('lotBagSize').value),
          openingBags: Number(document.getElementById('lotOpeningBags').value || 0),
          unitCostPerBag: Number(document.getElementById('lotCost').value || 0)
        })
      });
      e.target.reset();
      showGlobal('success', 'Stock lot created successfully.');
      await loadAllData();
    } catch (err) {
      showGlobal('error', err.message);
    }
  });

  document.getElementById('stockTxForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/stock/transactions', {
        method: 'POST',
        body: JSON.stringify({
          txType: document.getElementById('txType').value,
          lotId: Number(document.getElementById('txLot').value),
          partyName: document.getElementById('txParty').value.trim(),
          bags: Number(document.getElementById('txBags').value),
          unitPricePerBag: Number(document.getElementById('txRate').value || 0),
          notes: document.getElementById('txNotes').value.trim(),
          idempotencyKey: makeKey('tx')
        })
      });
      e.target.reset();
      showGlobal('success', `Transaction ${res.transaction.tx_code} saved. Updated stock: ${res.updatedBagsOnHand} bags.`);
      await loadAllData();
    } catch (err) {
      showGlobal('error', err.message);
    }
  });

  document.getElementById('addInvoiceItemBtn').addEventListener('click', addInvoiceRow);

  document.getElementById('createInvoiceForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const items = [];
    document.querySelectorAll('.invoice-item-row').forEach((row) => {
      items.push({
        lotId: Number(row.querySelector('.inv-lot-select').value),
        bags: Number(row.querySelector('.inv-bags-input').value),
        ratePerBag: Number(row.querySelector('.inv-rate-input').value)
      });
    });

    try {
      const res = await apiFetch('/invoices', {
        method: 'POST',
        body: JSON.stringify({
          invoiceType: document.getElementById('invType').value,
          partyName: document.getElementById('invPartyName').value.trim(),
          partyPhone: document.getElementById('invPartyPhone').value.trim(),
          partyCity: document.getElementById('invPartyCity').value.trim(),
          partyGstin: document.getElementById('invPartyGstin').value.trim(),
          items,
          idempotencyKey: makeKey('inv')
        })
      });
      e.target.reset();
      document.getElementById('invoiceItemsContainer').innerHTML = '';
      addInvoiceRow();
      showGlobal('success', `Invoice ${res.invoice.invoice_number} created and stock updated!`);
      await loadAllData();
    } catch (err) {
      showGlobal('error', err.message);
    }
  });

  document.getElementById('createUserForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/auth/users', {
        method: 'POST',
        body: JSON.stringify({
          username: document.getElementById('newUsername').value.trim(),
          fullName: document.getElementById('newFullName').value.trim(),
          role: document.getElementById('newUserRole').value,
          password: document.getElementById('newUserPassword').value
        })
      });
      e.target.reset();
      showGlobal('success', `Created user ${res.user.username} (${res.user.role}).`);
      await loadAllData();
    } catch (err) {
      showGlobal('error', err.message);
    }
  });
}

async function init() {
  bindEvents();
  if (state.token) {
    try {
      const me = await apiFetch('/auth/me');
      enterDashboard(me.user);
    } catch {
      logout();
    }
  }
}

init();
