import { fetchProducts, fetchPublicInfo, submitBulkEnquiry } from './api.js';
import { applyTranslations, t } from './i18n.js';
import { initChatbot } from './chatbot.js';

const state = {
  lang: 'en',
  category: 'all',
  search: '',
  products: [],
  business: {},
  owners: []
};

const els = {
  langToggleBtn: document.getElementById('langToggleBtn'),
  mobileMenuBtn: document.getElementById('mobileMenuBtn'),
  mobileNav: document.getElementById('mobileNav'),
  productsGrid: document.getElementById('productsGrid'),
  catalogStatus: document.getElementById('catalogStatus'),
  catalogSearch: document.getElementById('catalogSearch'),
  filterTabs: document.querySelectorAll('.filter-tab'),
  calcQty: document.getElementById('calcQty'),
  calcUnit: document.getElementById('calcUnit'),
  calcBagSize: document.getElementById('calcBagSize'),
  outBags: document.getElementById('outBags'),
  outKg: document.getElementById('outKg'),
  outQuintals: document.getElementById('outQuintals'),
  outTons: document.getElementById('outTons'),
  applyCalcBtn: document.getElementById('applyCalcToEnquiryBtn'),
  enquiryForm: document.getElementById('enquiryForm'),
  enqProductId: document.getElementById('enqProductId'),
  enqCommoditySelect: document.getElementById('enqCommoditySelect'),
  enqCommodity: document.getElementById('enqCommodity'),
  enqGrade: document.getElementById('enqGrade'),
  enqBagSize: document.getElementById('enqBagSize'),
  enqQty: document.getElementById('enqQty'),
  enqUnit: document.getElementById('enqUnit'),
  enqSubmitBtn: document.getElementById('enqSubmitBtn'),
  enquiryFeedback: document.getElementById('enquiryFeedback'),
  ownersGrid: document.getElementById('ownersGrid'),
  addressValue: document.getElementById('addressValue'),
  gstNumberValue: document.getElementById('gstNumberValue'),
  gstPolicyText: document.getElementById('gstPolicyText'),
  gstNoteDisplay: document.getElementById('gstNoteDisplay'),
  hoursValue: document.getElementById('hoursValue'),
  contactPhoneValue: document.getElementById('contactPhoneValue'),
  contactEmailValue: document.getElementById('contactEmailValue')
};

function computeTotals() {
  const qty = Math.max(0, Number(els.calcQty.value) || 0);
  const unit = els.calcUnit.value;
  const bagSize = Number(els.calcBagSize.value) || 26;

  let totalKg = 0;
  if (unit === 'bags') totalKg = qty * bagSize;
  else if (unit === 'kg') totalKg = qty;
  else if (unit === 'quintals') totalKg = qty * 100;
  else if (unit === 'tons') totalKg = qty * 1000;

  const bags = totalKg / bagSize;
  const quintals = totalKg / 100;
  const tons = totalKg / 1000;

  els.outBags.textContent = bags.toLocaleString(undefined, { maximumFractionDigits: 2 });
  els.outKg.textContent = `${totalKg.toLocaleString(undefined, { maximumFractionDigits: 2 })} kg`;
  els.outQuintals.textContent = quintals.toLocaleString(undefined, { maximumFractionDigits: 2 });
  els.outTons.textContent = tons.toLocaleString(undefined, { maximumFractionDigits: 3 });
}

function prefillEnquiry(prefill = {}) {
  if (prefill.productId !== undefined && prefill.productId !== null) {
    els.enqProductId.value = String(prefill.productId);
    els.enqCommoditySelect.value = String(prefill.productId);
  }
  if (prefill.commodityLabel) {
    els.enqCommodity.value = prefill.commodityLabel;
  }
  if (prefill.gradeRequested) {
    els.enqGrade.value = prefill.gradeRequested;
  }
  if (prefill.bagSizeKg) {
    els.enqBagSize.value = String(prefill.bagSizeKg);
  }
  if (prefill.quantityValue) {
    els.enqQty.value = String(prefill.quantityValue);
  }
  if (prefill.quantityUnit) {
    els.enqUnit.value = prefill.quantityUnit;
  }

  document.getElementById('enquiry')?.scrollIntoView({ behavior: 'smooth' });
  els.enqCommodity.focus({ preventScroll: true });
}

function renderProducts() {
  const items = state.products;
  els.productsGrid.innerHTML = '';

  if (!items.length) {
    els.catalogStatus.hidden = false;
    els.catalogStatus.textContent = t(state.lang, 'noProductsFound');
    return;
  }

  els.catalogStatus.hidden = true;
  items.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'product-card';

    const name = state.lang === 'gu' && item.name_gu ? item.name_gu : item.name_en;
    const desc = state.lang === 'gu' && item.description_gu ? item.description_gu : item.description_en;

    const top = document.createElement('div');
    top.innerHTML = `
      <div class="product-badge-row">
        <span class="category-pill">${item.category}</span>
        <span class="brand-pill">${item.brand || 'RETINA RICE'}</span>
      </div>
      <h3></h3>
      <p class="product-meta"><strong>${t(state.lang, 'gradeLabel')}</strong> <span></span></p>
      <p class="product-desc"></p>
      <div class="bag-chips"></div>
    `;

    top.querySelector('h3').textContent = name;
    top.querySelector('.product-meta span').textContent = item.grade;
    top.querySelector('.product-desc').textContent = desc;

    const chipsBox = top.querySelector('.bag-chips');
    (item.bag_sizes_kg || [25, 26, 30, 50]).forEach((sz) => {
      const chip = document.createElement('span');
      chip.className = 'bag-chip';
      chip.textContent = `${sz} kg`;
      chipsBox.appendChild(chip);
    });

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-outline btn-block';
    btn.textContent = t(state.lang, 'enquireItemBtn');
    btn.addEventListener('click', () => {
      prefillEnquiry({
        productId: item.id,
        commodityLabel: item.name_en,
        gradeRequested: item.grade,
        bagSizeKg: item.bag_sizes_kg?.[0] || ''
      });
    });

    card.appendChild(top);
    card.appendChild(btn);
    els.productsGrid.appendChild(card);
  });
}

function populateCommodityDropdown(items) {
  const current = els.enqCommoditySelect.value;
  els.enqCommoditySelect.innerHTML = `<option value="">${t(state.lang, 'phSelectCommodity')}</option>`;
  items.forEach((item) => {
    const opt = document.createElement('option');
    opt.value = String(item.id);
    opt.textContent = state.lang === 'gu' && item.name_gu ? `${item.name_gu} (${item.name_en})` : item.name_en;
    opt.dataset.label = item.name_en;
    opt.dataset.grade = item.grade;
    els.enqCommoditySelect.appendChild(opt);
  });
  if (current) {
    els.enqCommoditySelect.value = current;
  }
}

function renderBusinessInfo() {
  const b = state.business || {};
  const isGu = state.lang === 'gu';

  if (b.business_name) {
    document.getElementById('brandName').textContent = b.business_name;
  }
  els.addressValue.textContent = (isGu ? b.address_gu : b.address_en) || els.addressValue.textContent;
  els.gstNumberValue.textContent = b.gst_number || els.gstNumberValue.textContent;
  const gstNote = (isGu ? b.gst_note_gu : b.gst_note_en) || t(state.lang, 'enqNoteBody');
  els.gstPolicyText.textContent = gstNote;
  els.gstNoteDisplay.textContent = gstNote;
  els.hoursValue.textContent = (isGu ? b.business_hours_gu : b.business_hours_en) || els.hoursValue.textContent;
  els.contactPhoneValue.textContent = b.contact_phone || 'To be updated';
  els.contactEmailValue.textContent = b.contact_email || 'To be updated';

  if (state.owners?.length) {
    els.ownersGrid.innerHTML = '';
    state.owners.forEach((owner) => {
      const initials = owner.full_name
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() || '')
        .join('');
      const card = document.createElement('article');
      card.className = 'owner-card';
      card.innerHTML = `
        <div class="owner-avatar" aria-hidden="true">${initials}</div>
        <h3></h3>
        <p></p>
      `;
      card.querySelector('h3').textContent = owner.full_name;
      card.querySelector('p').textContent = isGu
        ? owner.role_title_gu || t('gu', 'partnerRole')
        : owner.role_title_en || t('en', 'partnerRole');
      els.ownersGrid.appendChild(card);
    });
  }
}

function buildWhatsappText(customSummary = null) {
  if (customSummary) return customSummary;
  const commodity = els.enqCommodity.value.trim() || 'Rice / Wholesale Commodities';
  const qty = els.enqQty.value ? `${els.enqQty.value} ${els.enqUnit.value}` : 'Bulk requirement';
  const city = els.enqCity.value.trim();
  return [
    'Hello RETINA RICE,',
    `I would like a wholesale enquiry for: ${commodity}`,
    `Quantity: ${qty}`,
    city ? `Location: ${city}` : ''
  ]
    .filter(Boolean)
    .join('\n');
}

function openWhatsapp(customSummary = null) {
  const rawNumber = String(state.business?.whatsapp_number || '').replace(/[^\d]/g, '');
  const message = buildWhatsappText(customSummary);

  if (rawNumber.length >= 10) {
    const url = `https://wa.me/${rawNumber}?text=${encodeURIComponent(message)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }

  navigator.clipboard?.writeText(message).catch(() => {});
  showFeedback('error', `${t(state.lang, 'whatsappUnconfigured')}\n\n${message}`);
  document.getElementById('enquiry')?.scrollIntoView({ behavior: 'smooth' });
}

function showFeedback(type, message, enquiry = null) {
  els.enquiryFeedback.hidden = false;
  els.enquiryFeedback.className = `form-feedback ${type}`;
  els.enquiryFeedback.innerHTML = '';

  const p = document.createElement('p');
  p.style.margin = '0';
  p.style.whiteSpace = 'pre-line';
  p.textContent = message;
  els.enquiryFeedback.appendChild(p);

  if (enquiry) {
    const waBtn = document.createElement('button');
    waBtn.type = 'button';
    waBtn.className = 'btn btn-whatsapp btn-sm mt-sm';
    waBtn.textContent = t(state.lang, 'btnWhatsappDirect');
    waBtn.addEventListener('click', () => {
      const summary = `Hello RETINA RICE,\nRef: ${enquiry.enquiry_code}\nName: ${enquiry.customer_name}\nItem: ${enquiry.commodity_label}\nQty: ${enquiry.quantity_value} ${enquiry.quantity_unit}${enquiry.bag_size_kg ? ` (${enquiry.bag_size_kg} kg bags)` : ''}\nCity: ${enquiry.city}`;
      openWhatsapp(summary);
    });
    els.enquiryFeedback.appendChild(waBtn);
  }
}

async function loadProducts() {
  try {
    const data = await fetchProducts({
      category: state.category,
      search: state.search
    });
    state.products = data.items || [];
    renderProducts();
    if (state.category === 'all' && !state.search) {
      populateCommodityDropdown(state.products);
    }
  } catch (err) {
    els.catalogStatus.hidden = false;
    els.catalogStatus.textContent =
      'Unable to load catalog from backend right now. Please ensure the Node.js API and PostgreSQL database are running.';
  }
}

async function loadPublicInfo() {
  try {
    const info = await fetchPublicInfo();
    state.business = info.business || {};
    state.owners = info.owners || [];
    renderBusinessInfo();
  } catch (err) {
    // Keep default visible DOM text if API is offline
  }
}

function bindEvents(chatbotCtrl) {
  els.langToggleBtn.addEventListener('click', () => {
    state.lang = state.lang === 'en' ? 'gu' : 'en';
    applyTranslations(state.lang);
    renderProducts();
    populateCommodityDropdown(state.products);
    renderBusinessInfo();
    chatbotCtrl.refreshLanguage();
  });

  els.mobileMenuBtn.addEventListener('click', () => {
    const expanded = els.mobileMenuBtn.getAttribute('aria-expanded') === 'true';
    els.mobileMenuBtn.setAttribute('aria-expanded', String(!expanded));
    els.mobileNav.hidden = expanded;
  });

  els.mobileNav.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      els.mobileNav.hidden = true;
      els.mobileMenuBtn.setAttribute('aria-expanded', 'false');
    });
  });

  els.filterTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      els.filterTabs.forEach((btn) => btn.classList.remove('active'));
      tab.classList.add('active');
      state.category = tab.dataset.category || 'all';
      loadProducts();
    });
  });

  let searchTimer;
  els.catalogSearch.addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = e.target.value.trim();
      loadProducts();
    }, 220);
  });

  [els.calcQty, els.calcUnit, els.calcBagSize].forEach((input) => {
    input.addEventListener('input', computeTotals);
    input.addEventListener('change', computeTotals);
  });

  els.applyCalcBtn.addEventListener('click', () => {
    prefillEnquiry({
      bagSizeKg: Number(els.calcBagSize.value),
      quantityValue: Number(els.calcQty.value) || 1,
      quantityUnit: els.calcUnit.value
    });
  });

  els.enqCommoditySelect.addEventListener('change', (e) => {
    const selected = e.target.selectedOptions[0];
    if (selected && selected.value) {
      els.enqProductId.value = selected.value;
      els.enqCommodity.value = selected.dataset.label || selected.textContent;
      if (selected.dataset.grade && !els.enqGrade.value) {
        els.enqGrade.value = selected.dataset.grade;
      }
    } else {
      els.enqProductId.value = '';
    }
  });

  els.enquiryForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.enquiryFeedback.hidden = true;

    const bagVal = els.enqBagSize.value ? Number(els.enqBagSize.value) : null;
    const prodVal = els.enqProductId.value ? Number(els.enqProductId.value) : null;
    const payload = {
      customerName: document.getElementById('enqName').value.trim(),
      businessName: document.getElementById('enqBusiness').value.trim(),
      phone: document.getElementById('enqPhone').value.trim(),
      email: document.getElementById('enqEmail').value.trim(),
      city: document.getElementById('enqCity').value.trim(),
      productId: prodVal,
      commodityLabel: els.enqCommodity.value.trim(),
      gradeRequested: els.enqGrade.value.trim(),
      bagSizeKg: bagVal,
      quantityValue: Number(els.enqQty.value),
      quantityUnit: els.enqUnit.value,
      notes: document.getElementById('enqNotes').value.trim(),
      preferredLanguage: state.lang
    };

    els.enqSubmitBtn.disabled = true;
    try {
      const res = await submitBulkEnquiry(payload);
      showFeedback(
        'success',
        `Enquiry submitted! Reference Code: ${res.enquiry.enquiry_code}`,
        res.enquiry
      );
      els.enquiryForm.reset();
      els.enqProductId.value = '';
    } catch (err) {
      if (err.data?.existingEnquiryCode) {
        showFeedback(
          'error',
          `${err.message} Reference Code: ${err.data.existingEnquiryCode}`
        );
      } else {
        showFeedback('error', err.message || 'Please check the form fields and try again.');
      }
    } finally {
      els.enqSubmitBtn.disabled = false;
    }
  });

  ['heroWhatsappBtn', 'directWhatsappBtn', 'contactWhatsappBtn', 'floatingWhatsappBtn'].forEach(
    (btnId) => {
      document.getElementById(btnId)?.addEventListener('click', () => openWhatsapp());
    }
  );
}

async function init() {
  applyTranslations(state.lang);
  computeTotals();

  const chatbotCtrl = initChatbot({
    getLang: () => state.lang,
    onPrefillEnquiry: prefillEnquiry
  });

  bindEvents(chatbotCtrl);
  await Promise.all([loadPublicInfo(), loadProducts()]);
}

init();
