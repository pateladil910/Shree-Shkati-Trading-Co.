import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Duplex } from 'node:stream';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import {
  DuplicateEntryError,
  InsufficientStockError
} from '../src/db/repository.js';
import {
  computeBagsDelta,
  computeLineTotals,
  enrichLotUnits
} from '../src/db/phase2Repository.js';

class MockSocket extends Duplex {
  constructor() {
    super();
    this.remoteAddress = '127.0.0.1';
    this.chunks = [];
  }
  _read() {}
  _write(chunk, _encoding, callback) {
    this.chunks.push(Buffer.from(chunk));
    callback();
  }
}

async function invokeApp(app, { method = 'GET', url = '/', body = null, headers = {} }) {
  const socket = new MockSocket();
  const req = new http.IncomingMessage(socket);
  req.method = method;
  req.url = url;
  const normalizedHeaders = { host: 'localhost' };
  for (const [k, v] of Object.entries(headers)) {
    normalizedHeaders[k.toLowerCase()] = v;
  }
  req.headers = normalizedHeaders;

  let rawBody = null;
  if (body !== null) {
    rawBody = Buffer.from(JSON.stringify(body), 'utf8');
    req.headers['content-type'] = 'application/json';
    req.headers['content-length'] = String(rawBody.length);
  }

  const res = new http.ServerResponse(req);
  res.assignSocket(socket);

  const responseDone = new Promise((resolve, reject) => {
    const origEnd = res.end.bind(res);
    res.end = (chunk, encoding, callback) => {
      if (chunk) {
        socket.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const result = origEnd(chunk, encoding, callback);
      const rawBuf = Buffer.concat(socket.chunks);
      const sep = rawBuf.indexOf('\r\n\r\n');
      const bodyBuf = sep >= 0 ? rawBuf.subarray(sep + 4) : rawBuf;
      const payloadText = bodyBuf.toString('utf8');
      let json = null;
      try {
        json = payloadText ? JSON.parse(payloadText) : null;
      } catch {
        json = null;
      }
      resolve({ status: res.statusCode, body: json, buffer: bodyBuf });
      return result;
    };
    res.on('error', reject);
  });

  app(req, res);
  if (rawBody) {
    req.push(rawBody);
  }
  req.push(null);

  return responseDone;
}

function createPhase2MockRepos() {
  const ownerHash = bcrypt.hashSync('TestPass123!', 4);
  const staffHash = bcrypt.hashSync('StaffPass123!', 4);

  const users = [
    {
      id: 1,
      username: 'alpesh',
      full_name: 'Patel Alpeshkumar Prahaladbhai',
      role: 'owner',
      password_hash: ownerHash,
      is_active: true,
      must_change_password: false
    },
    {
      id: 2,
      username: 'billing1',
      full_name: 'Billing Operator',
      role: 'billing_staff',
      password_hash: staffHash,
      is_active: true,
      must_change_password: false
    }
  ];

  const gstSettings = [
    {
      id: 1,
      setting_code: 'RICE_26_KG',
      category: 'rice',
      label: 'Rice (26 kg pack)',
      bag_size_kg: 26,
      hsn_code: '1006',
      gst_rate_percent: 5,
      ca_confirmed: true,
      notes: 'Confirmed'
    }
  ];

  const lots = [
    {
      id: 1,
      product_id: 1,
      product_name: '1121 Steam Basmati Rice',
      lot_number: 'LOT-001',
      rice_mill: 'Shree Ganesh Mill',
      variety: '1121 Steam',
      grade: 'Extra Long Grain',
      brand: 'RETINA RICE',
      bag_size_kg: 26,
      bags_on_hand: 100,
      unit_cost_per_bag: 1800,
      gst_setting_id: 1,
      hsn_code: '1006',
      gst_rate_percent: 5
    }
  ];

  const transactions = [];
  const invoices = [];

  const publicRepo = {
    async checkHealth() {
      return { ok: true, latencyMs: 1 };
    },
    async getPublicInfo() {
      return {
        business: {
          business_name: 'RETINA RICE',
          gst_number: '24AAAAA0000A1Z5',
          whatsapp_number: '919876543210'
        },
        owners: [{ full_name: 'Patel Alpeshkumar Prahaladbhai' }]
      };
    },
    async listProducts() {
      return [];
    }
  };

  const phase2Repo = {
    async findUserByUsername(u) {
      return users.find((x) => x.username === u.toLowerCase()) || null;
    },
    async findUserById(id) {
      return users.find((x) => x.id === id) || null;
    },
    async recordLogin() {},
    async listUsers() {
      return users;
    },
    async listGstSettings() {
      return gstSettings;
    },
    async updateGstSetting(id, updates) {
      const s = gstSettings.find((x) => x.id === id);
      Object.assign(s, {
        hsn_code: updates.hsnCode,
        gst_rate_percent: updates.gstRatePercent,
        ca_confirmed: updates.caConfirmed,
        notes: updates.notes
      });
      return s;
    },
    async listStockLots() {
      return lots.map(enrichLotUnits);
    },
    async createStockLot(payload) {
      const dup = lots.find(
        (l) => l.lot_number === payload.lotNumber && l.rice_mill === payload.riceMill
      );
      if (dup) throw new DuplicateEntryError('Duplicate lot');
      const created = {
        id: lots.length + 1,
        product_id: payload.productId,
        product_name: '1121 Steam Basmati Rice',
        lot_number: payload.lotNumber,
        rice_mill: payload.riceMill,
        variety: payload.variety || '1121 Steam',
        grade: payload.grade || 'Extra Long Grain',
        brand: payload.brand || 'RETINA RICE',
        bag_size_kg: payload.bagSizeKg,
        bags_on_hand: payload.openingBags || 0,
        unit_cost_per_bag: payload.unitCostPerBag || 0,
        hsn_code: '1006',
        gst_rate_percent: 5
      };
      lots.push(created);
      return enrichLotUnits(created);
    },
    async listStockTransactions() {
      return transactions;
    },
    async recordStockTransaction(payload, actor) {
      const lot = lots.find((l) => l.id === payload.lotId);
      const delta = computeBagsDelta(payload.txType, payload.bags);
      if (lot.bags_on_hand + delta < 0) {
        throw new InsufficientStockError('Insufficient stock');
      }
      lot.bags_on_hand += delta;
      const tx = {
        id: transactions.length + 1,
        tx_code: `RR-TX-TEST-${transactions.length + 1}`,
        tx_type: payload.txType,
        lot_id: lot.id,
        party_name: payload.partyName,
        bags_delta: delta,
        created_by_name: actor.fullName
      };
      transactions.push(tx);
      return { transaction: tx, updatedBagsOnHand: lot.bags_on_hand };
    },
    async listInvoices() {
      return invoices;
    },
    async getInvoiceById(id) {
      return invoices.find((i) => i.id === id);
    },
    async createInvoice(payload, actor) {
      let subtotal = 0;
      let gstTotal = 0;
      let grandTotal = 0;
      const invItems = [];
      for (const item of payload.items) {
        const lot = lots.find((l) => l.id === item.lotId);
        const delta = computeBagsDelta(payload.invoiceType, item.bags);
        if (lot.bags_on_hand + delta < 0) {
          throw new InsufficientStockError('Insufficient stock');
        }
        lot.bags_on_hand += delta;
        const totals = computeLineTotals({
          bags: item.bags,
          bagSizeKg: lot.bag_size_kg,
          ratePerBag: item.ratePerBag,
          gstRatePercent: lot.gst_rate_percent
        });
        subtotal += totals.taxableAmount;
        gstTotal += totals.gstAmount;
        grandTotal += totals.lineTotal;
        invItems.push({
          description: lot.product_name,
          lot_number: lot.lot_number,
          rice_mill: lot.rice_mill,
          bag_size_kg: lot.bag_size_kg,
          bags: item.bags,
          total_kg: totals.totalKg,
          rate_per_bag: item.ratePerBag,
          hsn_code: lot.hsn_code,
          gst_rate_percent: lot.gst_rate_percent,
          taxable_amount: totals.taxableAmount,
          gst_amount: totals.gstAmount,
          line_total: totals.lineTotal
        });
      }
      const inv = {
        id: invoices.length + 1,
        invoice_number: `RR-INV-2026-${String(invoices.length + 1).padStart(4, '0')}`,
        invoice_type: payload.invoiceType,
        party_name: payload.partyName,
        party_phone: payload.partyPhone || '',
        party_city: payload.partyCity || '',
        party_gstin: payload.partyGstin || '',
        subtotal,
        gst_total: gstTotal,
        grand_total: grandTotal,
        created_by_name: actor.fullName,
        created_at: new Date().toISOString(),
        items: invItems
      };
      invoices.push(inv);
      return inv;
    }
  };

  return { publicRepo, phase2Repo };
}

test('Phase 2 unit conversions and GST line calculations are exact', () => {
  const lot = enrichLotUnits({ bags_on_hand: 40, bag_size_kg: 26, unit_cost_per_bag: 1500 });
  assert.equal(lot.kg_on_hand, 1040);
  assert.equal(lot.quintals_on_hand, 10.4);
  assert.equal(lot.tons_on_hand, 1.04);

  const line = computeLineTotals({ bags: 10, bagSizeKg: 26, ratePerBag: 2000, gstRatePercent: 5 });
  assert.equal(line.totalKg, 260);
  assert.equal(line.taxableAmount, 20000);
  assert.equal(line.gstAmount, 1000);
  assert.equal(line.lineTotal, 21000);
});

test('Phase 2 RBAC, stock updates, automatic invoice, PDF generation & WhatsApp link', async () => {
  const { publicRepo, phase2Repo } = createPhase2MockRepos();
  const app = createApp({
    repository: publicRepo,
    phase2Repo,
    config: {
      corsOrigins: '*',
      aiServiceUrl: 'http://127.0.0.1:59999',
      jwtSecret: 'test-jwt-secret-for-unit-tests',
      jwtExpiresIn: '1h'
    }
  });

  // 1. Unauthenticated access rejected
  const unauth = await invokeApp(app, { method: 'GET', url: '/api/stock/lots' });
  assert.equal(unauth.status, 401);

  // 2. Staff login + RBAC enforcement
  const staffLogin = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'billing1', password: 'StaffPass123!' }
  });
  assert.equal(staffLogin.status, 200);
  const staffToken = staffLogin.body.token;

  const forbiddenUsers = await invokeApp(app, {
    method: 'GET',
    url: '/api/auth/users',
    headers: { Authorization: `Bearer ${staffToken}` }
  });
  assert.equal(forbiddenUsers.status, 403);

  // 3. Owner login
  const ownerLogin = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { username: 'alpesh', password: 'TestPass123!' }
  });
  assert.equal(ownerLogin.status, 200);
  const ownerToken = ownerLogin.body.token;

  // 4. Stock purchase adds bags, oversell blocked
  const purchaseRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/stock/transactions',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: {
      txType: 'purchase',
      lotId: 1,
      partyName: 'Shree Ganesh Mill',
      bags: 50,
      unitPricePerBag: 1850
    }
  });
  assert.equal(purchaseRes.status, 201);
  assert.equal(purchaseRes.body.updatedBagsOnHand, 150);

  const oversellRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/stock/transactions',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: {
      txType: 'sale',
      lotId: 1,
      partyName: 'Too Big Buyer',
      bags: 999
    }
  });
  assert.equal(oversellRes.status, 400);
  assert.equal(oversellRes.body.error, 'INSUFFICIENT_STOCK');

  // 5. Create invoice automatically numbers & deducts stock
  const invRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/invoices',
    headers: { Authorization: `Bearer ${staffToken}` },
    body: {
      invoiceType: 'sale',
      partyName: 'Patel Traders',
      partyPhone: '919876543210',
      partyCity: 'Surat',
      items: [{ lotId: 1, bags: 20, ratePerBag: 2100 }]
    }
  });
  assert.equal(invRes.status, 201);
  assert.equal(invRes.body.invoice.invoice_number, 'RR-INV-2026-0001');
  assert.equal(invRes.body.invoice.subtotal, 42000);
  assert.equal(invRes.body.invoice.gst_total, 2100);
  assert.equal(invRes.body.invoice.grand_total, 44100);

  // Confirm lot stock dropped from 150 -> 130
  const lotsAfter = await invokeApp(app, {
    method: 'GET',
    url: '/api/stock/lots',
    headers: { Authorization: `Bearer ${staffToken}` }
  });
  assert.equal(lotsAfter.body.items[0].bags_on_hand, 130);

  // 6. PDF generation & WhatsApp share
  const pdfRes = await invokeApp(app, {
    method: 'GET',
    url: '/api/invoices/1/pdf',
    headers: { Authorization: `Bearer ${staffToken}` }
  });
  assert.equal(pdfRes.status, 200);
  assert.ok(pdfRes.buffer.subarray(0, 5).toString('utf8').startsWith('%PDF-'));

  const waRes = await invokeApp(app, {
    method: 'GET',
    url: '/api/invoices/1/whatsapp',
    headers: { Authorization: `Bearer ${staffToken}` }
  });
  assert.equal(waRes.status, 200);
  assert.ok(waRes.body.url.startsWith('https://wa.me/919876543210'));
  assert.ok(waRes.body.text.includes('RR-INV-2026-0001'));
});
