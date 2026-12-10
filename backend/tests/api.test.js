import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { Duplex } from 'node:stream';
import { createApp } from '../src/app.js';
import {
  buildEnquiryFingerprint,
  DuplicateEnquiryError
} from '../src/db/repository.js';

function createMockRepository() {
  const enquiries = [];
  const chatLogs = [];

  const sampleProducts = [
    {
      id: 1,
      slug: 'basmati-1121-steam',
      category: 'rice',
      name_en: '1121 Steam Basmati Rice',
      name_gu: '1121 સ્ટીમ બાસમતી ચોખા',
      variety: '1121 Steam',
      grade: 'Extra Long Grain',
      brand: 'RETINA RICE',
      bag_sizes_kg: [25, 26, 30, 50],
      description_en: 'Wholesale 1121 Steam Basmati',
      description_gu: 'જથ્થાબંધ 1121 સ્ટીમ બાસમતી',
      sort_order: 10
    },
    {
      id: 2,
      slug: 'wholesale-wheat',
      category: 'wheat',
      name_en: 'Wholesale Milling & Sharbati Wheat',
      name_gu: 'જથ્થાબંધ ઘઉં',
      variety: 'Sharbati / Lokwan',
      grade: 'Cleaned Bulk Grain',
      brand: 'RETINA RICE',
      bag_sizes_kg: [30, 50],
      description_en: 'Cleaned wholesale wheat bags',
      description_gu: 'જથ્થાબંધ ઘઉં',
      sort_order: 70
    }
  ];

  return {
    enquiries,
    chatLogs,
    async checkHealth() {
      return { ok: true, latencyMs: 2 };
    },
    async getPublicInfo() {
      return {
        business: {
          business_name: 'RETINA RICE',
          gst_number: 'Pending update / CA confirmation'
        },
        owners: [
          { id: 1, full_name: 'Patel Alpeshkumar Prahaladbhai' },
          { id: 2, full_name: 'Patel Manishkumar Prahaladbhai' },
          { id: 3, full_name: 'Patel Mukeshkumar Revabhai' }
        ]
      };
    },
    async listProducts({ category = 'all', search = '' } = {}) {
      return sampleProducts.filter((item) => {
        const matchCat = category === 'all' || item.category === category;
        const q = search.toLowerCase();
        const matchSearch =
          !q ||
          item.name_en.toLowerCase().includes(q) ||
          item.variety.toLowerCase().includes(q);
        return matchCat && matchSearch;
      });
    },
    async createBulkEnquiry(payload) {
      const fp = buildEnquiryFingerprint(payload);
      const existing = enquiries.find((e) => e.fingerprint === fp);
      if (existing) {
        throw new DuplicateEnquiryError(existing.enquiry_code);
      }
      const created = {
        id: enquiries.length + 1,
        enquiry_code: `RR-ENQ-TEST-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        customer_name: payload.customerName,
        phone: payload.phone,
        city: payload.city,
        commodity_label: payload.commodityLabel,
        bag_size_kg: payload.bagSizeKg,
        quantity_value: payload.quantityValue,
        quantity_unit: payload.quantityUnit,
        status: 'new',
        fingerprint: fp
      };
      enquiries.push(created);
      return created;
    },
    async logChatInteraction(entry) {
      chatLogs.push(entry);
    }
  };
}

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

async function invokeApp(app, { method = 'GET', url = '/', body = null }) {
  const socket = new MockSocket();
  const req = new http.IncomingMessage(socket);
  req.method = method;
  req.url = url;
  req.headers = { host: 'localhost' };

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
      const raw = Buffer.concat(socket.chunks).toString('utf8');
      const bodyStart = raw.indexOf('\r\n\r\n');
      const payloadText = bodyStart >= 0 ? raw.slice(bodyStart + 4) : raw;
      let json = null;
      try {
        json = payloadText ? JSON.parse(payloadText) : null;
      } catch {
        json = payloadText;
      }
      resolve({ status: res.statusCode, body: json });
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

test('GET /api/public/info returns owners and business info', async () => {
  const repository = createMockRepository();
  const app = createApp({
    repository,
    config: { corsOrigins: '*', aiServiceUrl: 'http://127.0.0.1:59999' }
  });
  const res = await invokeApp(app, { method: 'GET', url: '/api/public/info' });
  assert.equal(res.status, 200);
  assert.equal(res.body.business.business_name, 'RETINA RICE');
  assert.equal(res.body.owners.length, 3);
});

test('GET /api/public/products filters by category and validates query', async () => {
  const repository = createMockRepository();
  const app = createApp({
    repository,
    config: { corsOrigins: '*', aiServiceUrl: 'http://127.0.0.1:59999' }
  });
  const res = await invokeApp(app, { method: 'GET', url: '/api/public/products?category=rice' });
  assert.equal(res.status, 200);
  assert.equal(res.body.total, 1);
  assert.equal(res.body.items[0].slug, 'basmati-1121-steam');

  const badRes = await invokeApp(app, { method: 'GET', url: '/api/public/products?category=invalid' });
  assert.equal(badRes.status, 400);
});

test('POST /api/public/enquiries validates input and blocks duplicate submissions', async () => {
  const repository = createMockRepository();
  const app = createApp({
    repository,
    config: { corsOrigins: '*', aiServiceUrl: 'http://127.0.0.1:59999' }
  });

  const invalidRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/public/enquiries',
    body: { customerName: 'A' }
  });
  assert.equal(invalidRes.status, 400);

  const validPayload = {
    customerName: 'Ramesh Traders',
    businessName: 'Ramesh Kirana Wholesale',
    phone: '+91 9876543210',
    city: 'Ahmedabad',
    productId: 1,
    commodityLabel: '1121 Steam Basmati Rice',
    gradeRequested: 'Extra Long Grain',
    bagSizeKg: 26,
    quantityValue: 50,
    quantityUnit: 'bags',
    notes: 'Need quotation',
    preferredLanguage: 'en'
  };

  const firstRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/public/enquiries',
    body: validPayload
  });
  assert.equal(firstRes.status, 201);
  assert.ok(firstRes.body.enquiry.enquiry_code.startsWith('RR-ENQ-'));

  const dupRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/public/enquiries',
    body: validPayload
  });
  assert.equal(dupRes.status, 409);
  assert.equal(dupRes.body.error, 'DUPLICATE_ENQUIRY');
  assert.equal(dupRes.body.existingEnquiryCode, firstRes.body.enquiry.enquiry_code);
});

test('POST /api/chat proxies to AI service and logs interaction', async () => {
  const repository = createMockRepository();
  const mockFetch = async () =>
    new Response(
      JSON.stringify({
        reply: 'RETINA RICE supplies 1121 Steam Basmati in 25, 26, 30, and 50 kg bags.',
        intent: 'catalog_rice',
        language: 'en',
        suggestions: ['Show bag sizes', 'Send bulk enquiry'],
        action: null
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const app = createApp({
    repository,
    config: { corsOrigins: '*', aiServiceUrl: 'http://ai.local:8000' },
    fetchImpl: mockFetch
  });

  const res = await invokeApp(app, {
    method: 'POST',
    url: '/api/chat',
    body: {
      message: 'Which basmati bags do you supply?',
      sessionId: 'sess-1234',
      language: 'en'
    }
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.intent, 'catalog_rice');
  assert.equal(repository.chatLogs.length, 1);
});
