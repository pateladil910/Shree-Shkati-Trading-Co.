import crypto from 'node:crypto';
import { withTransaction } from './pool.js';

export class DuplicateEnquiryError extends Error {
  constructor(existingEnquiryCode) {
    super('A similar enquiry was already submitted recently.');
    this.name = 'DuplicateEnquiryError';
    this.statusCode = 409;
    this.code = 'DUPLICATE_ENQUIRY';
    this.existingEnquiryCode = existingEnquiryCode;
  }
}

export class DuplicateEntryError extends Error {
  constructor(message = 'A matching record already exists.') {
    super(message);
    this.name = 'DuplicateEntryError';
    this.statusCode = 409;
    this.code = 'DUPLICATE_ENTRY';
  }
}

export class InsufficientStockError extends Error {
  constructor(message = 'Insufficient stock available for this lot.') {
    super(message);
    this.name = 'InsufficientStockError';
    this.statusCode = 400;
    this.code = 'INSUFFICIENT_STOCK';
  }
}

export class NotFoundError extends Error {
  constructor(message = 'Requested resource was not found.') {
    super(message);
    this.name = 'NotFoundError';
    this.statusCode = 404;
    this.code = 'NOT_FOUND';
  }
}

export class ValidationError extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = 400;
    this.code = 'VALIDATION_ERROR';
    this.details = details;
  }
}

export function normalizePhone(phone) {
  return String(phone || '').replace(/[^\d+]/g, '').trim();
}

export function buildEnquiryFingerprint(payload) {
  const canonical = [
    normalizePhone(payload.phone),
    String(payload.commodityLabel || '').trim().toLowerCase(),
    String(payload.bagSizeKg ?? ''),
    String(Number(payload.quantityValue)),
    String(payload.quantityUnit || '').trim().toLowerCase()
  ].join('|');

  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function generateEnquiryCode() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `RR-ENQ-${datePart}-${randomPart}`;
}

export function createPostgresRepository(pool, config) {
  async function getPublicInfo() {
    const [settingsRes, ownersRes] = await Promise.all([
      pool.query(
        'SELECT setting_key, setting_value FROM business_settings WHERE is_public = TRUE'
      ),
      pool.query(
        `SELECT id, full_name, role_title_en, role_title_gu, display_order
         FROM owners
         WHERE is_active = TRUE
         ORDER BY display_order ASC, id ASC`
      )
    ]);

    const settings = {};
    for (const row of settingsRes.rows) {
      settings[row.setting_key] = row.setting_value;
    }

    for (const [key, val] of Object.entries(config.businessOverrides || {})) {
      if (val && String(val).trim().length > 0) {
        settings[key] = String(val).trim();
      }
    }

    return {
      business: settings,
      owners: ownersRes.rows
    };
  }

  async function listProducts({ category = '', search = '' } = {}) {
    const conditions = ['is_active = TRUE'];
    const params = [];

    if (category && category !== 'all') {
      params.push(category.toLowerCase());
      conditions.push(`category = $${params.length}`);
    }

    if (search && search.trim().length > 0) {
      params.push(`%${search.trim()}%`);
      const idx = params.length;
      conditions.push(
        `(name_en ILIKE $${idx} OR name_gu ILIKE $${idx} OR variety ILIKE $${idx} OR grade ILIKE $${idx} OR description_en ILIKE $${idx})`
      );
    }

    const sql = `
      SELECT id, slug, category, name_en, name_gu, variety, grade, brand,
             bag_sizes_kg, description_en, description_gu, sort_order
      FROM products
      WHERE ${conditions.join(' AND ')}
      ORDER BY sort_order ASC, id ASC
    `;

    const res = await pool.query(sql, params);
    return res.rows;
  }

  async function createBulkEnquiry(payload, meta = {}) {
    const fingerprint = buildEnquiryFingerprint(payload);
    const normalizedPhone = normalizePhone(payload.phone);

    return withTransaction(pool, async (client) => {
      const dupCheck = await client.query(
        `SELECT enquiry_code
         FROM bulk_enquiries
         WHERE dedup_fingerprint = $1
           AND created_at > NOW() - INTERVAL '10 minutes'
         ORDER BY created_at DESC
         LIMIT 1`,
        [fingerprint]
      );

      if (dupCheck.rows.length > 0) {
        throw new DuplicateEnquiryError(dupCheck.rows[0].enquiry_code);
      }

      let resolvedProductId = payload.productId ?? null;
      if (resolvedProductId !== null) {
        const prodRes = await client.query(
          'SELECT id FROM products WHERE id = $1 AND is_active = TRUE',
          [resolvedProductId]
        );
        if (prodRes.rows.length === 0) {
          throw new ValidationError('Selected product was not found.');
        }
      }

      const enquiryCode = generateEnquiryCode();
      const insertRes = await client.query(
        `INSERT INTO bulk_enquiries (
           enquiry_code, customer_name, business_name, phone, email, city,
           product_id, commodity_label, grade_requested, bag_size_kg,
           quantity_value, quantity_unit, notes, preferred_language, dedup_fingerprint
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         RETURNING id, enquiry_code, customer_name, business_name, phone, city,
                   commodity_label, grade_requested, bag_size_kg,
                   quantity_value, quantity_unit, preferred_language, status, created_at`,
        [
          enquiryCode,
          payload.customerName,
          payload.businessName || '',
          normalizedPhone,
          payload.email || '',
          payload.city,
          resolvedProductId,
          payload.commodityLabel,
          payload.gradeRequested || '',
          payload.bagSizeKg ?? null,
          payload.quantityValue,
          payload.quantityUnit,
          payload.notes || '',
          payload.preferredLanguage || 'en',
          fingerprint
        ]
      );

      const enquiry = insertRes.rows[0];

      await client.query(
        `INSERT INTO audit_logs (actor_type, actor_id, action, entity_type, entity_id, metadata, ip_address)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
        [
          'public_visitor',
          normalizedPhone,
          'CREATE_BULK_ENQUIRY',
          'bulk_enquiries',
          enquiry.enquiry_code,
          JSON.stringify({
            commodity: enquiry.commodity_label,
            quantity: Number(enquiry.quantity_value),
            unit: enquiry.quantity_unit,
            bagSizeKg: enquiry.bag_size_kg
          }),
          meta.ipAddress || ''
        ]
      );

      return enquiry;
    });
  }

  async function logChatInteraction({ sessionId, language, userMessage, botReply, intent }) {
    try {
      await pool.query(
        `INSERT INTO chat_logs (session_id, language, user_message, bot_reply, intent)
         VALUES ($1, $2, $3, $4, $5)`,
        [sessionId, language, userMessage, botReply, intent || 'general']
      );
    } catch (err) {
      console.warn('[chat] Failed to persist chat log:', err.message);
    }
  }

  async function checkHealth() {
    const start = Date.now();
    await pool.query('SELECT 1 AS ok');
    return { ok: true, latencyMs: Date.now() - start };
  }

  return {
    getPublicInfo,
    listProducts,
    createBulkEnquiry,
    logChatInteraction,
    checkHealth
  };
}
