import bcrypt from 'bcryptjs';
import { withTransaction } from './pool.js';
import {
  DuplicateEntryError,
  InsufficientStockError,
  NotFoundError,
  ValidationError
} from './repository.js';

const BCRYPT_ROUNDS = 12;

export function enrichLotUnits(row) {
  const bags = Number(row.bags_on_hand || 0);
  const bagSizeKg = Number(row.bag_size_kg || 0);
  const kg = Number((bags * bagSizeKg).toFixed(3));
  return {
    ...row,
    bags_on_hand: bags,
    bag_size_kg: bagSizeKg,
    kg_on_hand: kg,
    quintals_on_hand: Number((kg / 100).toFixed(3)),
    tons_on_hand: Number((kg / 1000).toFixed(4)),
    unit_cost_per_bag: Number(row.unit_cost_per_bag || 0),
    gst_rate_percent: Number(row.gst_rate_percent || 0)
  };
}

export function computeLineTotals({ bags, bagSizeKg, ratePerBag, gstRatePercent }) {
  const numericBags = Number(bags);
  const totalKg = Number((numericBags * Number(bagSizeKg)).toFixed(3));
  const taxableAmount = Number((numericBags * Number(ratePerBag)).toFixed(2));
  const gstAmount = Number(((taxableAmount * Number(gstRatePercent)) / 100).toFixed(2));
  const lineTotal = Number((taxableAmount + gstAmount).toFixed(2));
  return { totalKg, taxableAmount, gstAmount, lineTotal };
}

export function computeBagsDelta(txType, bags) {
  const qty = Number(bags);
  if (txType === 'purchase' || txType === 'sale_return') return qty;
  if (txType === 'sale' || txType === 'purchase_return') return -qty;
  throw new ValidationError(`Unsupported transaction type: ${txType}`);
}

export function createPhase2PostgresRepository(pool, config) {
  async function writeAudit(client, { actor, action, entityType, entityId, metadata = {}, ipAddress = '' }) {
    await client.query(
      `INSERT INTO audit_logs (actor_type, actor_id, action, entity_type, entity_id, metadata, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [
        actor?.role || 'system',
        String(actor?.id ?? 'system'),
        action,
        entityType,
        String(entityId),
        JSON.stringify(metadata),
        ipAddress
      ]
    );
  }

  async function bootstrapOwnerUsersIfEmpty() {
    const countRes = await pool.query('SELECT COUNT(*)::int AS total FROM users');
    if (countRes.rows[0].total > 0) {
      return { seeded: false };
    }

    const initialPassword = config.bootstrapOwnerPassword;
    if (!initialPassword || initialPassword.length < 8) {
      console.warn(
        '[auth] users table is empty and BOOTSTRAP_OWNER_PASSWORD (>=8 chars) is not set. Set it in .env to seed the 3 owner accounts.'
      );
      return { seeded: false };
    }

    const hash = await bcrypt.hash(initialPassword, BCRYPT_ROUNDS);
    const defaultOwners = [
      { username: 'alpesh', fullName: 'Patel Alpeshkumar Prahaladbhai', role: 'owner' },
      { username: 'manish', fullName: 'Patel Manishkumar Prahaladbhai', role: 'owner' },
      { username: 'mukesh', fullName: 'Patel Mukeshkumar Revabhai', role: 'owner' }
    ];

    await withTransaction(pool, async (client) => {
      for (const owner of defaultOwners) {
        await client.query(
          `INSERT INTO users (username, full_name, role, password_hash, must_change_password)
           VALUES ($1, $2, $3, $4, TRUE)
           ON CONFLICT (username) DO NOTHING`,
          [owner.username, owner.fullName, owner.role, hash]
        );
      }
      await writeAudit(client, {
        actor: { role: 'system', id: 'bootstrap' },
        action: 'BOOTSTRAP_OWNER_ACCOUNTS',
        entityType: 'users',
        entityId: 'owners',
        metadata: { usernames: defaultOwners.map((o) => o.username) }
      });
    });

    console.log('[auth] Bootstrapped 3 owner accounts (alpesh, manish, mukesh).');
    return { seeded: true };
  }

  async function findUserByUsername(username) {
    const res = await pool.query(
      `SELECT id, username, full_name, role, password_hash, is_active, must_change_password, last_login_at
       FROM users
       WHERE LOWER(username) = LOWER($1)
       LIMIT 1`,
      [username]
    );
    return res.rows[0] || null;
  }

  async function findUserById(id) {
    const res = await pool.query(
      `SELECT id, username, full_name, role, is_active, must_change_password, last_login_at, created_at
       FROM users
       WHERE id = $1`,
      [id]
    );
    return res.rows[0] || null;
  }

  async function recordLogin(user, ipAddress = '') {
    await withTransaction(pool, async (client) => {
      await client.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
      await writeAudit(client, {
        actor: { role: user.role, id: user.id },
        action: 'USER_LOGIN',
        entityType: 'users',
        entityId: user.id,
        metadata: { username: user.username },
        ipAddress
      });
    });
  }

  async function changePassword(userId, newPasswordHash, actor, ipAddress = '') {
    await withTransaction(pool, async (client) => {
      await client.query(
        'UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = NOW() WHERE id = $2',
        [newPasswordHash, userId]
      );
      await writeAudit(client, {
        actor,
        action: 'CHANGE_PASSWORD',
        entityType: 'users',
        entityId: userId,
        ipAddress
      });
    });
  }

  async function listUsers() {
    const res = await pool.query(
      `SELECT id, username, full_name, role, is_active, must_change_password, last_login_at, created_at
       FROM users
       ORDER BY id ASC`
    );
    return res.rows;
  }

  async function createUser({ username, fullName, role, passwordHash }, actor, ipAddress = '') {
    try {
      return await withTransaction(pool, async (client) => {
        const res = await client.query(
          `INSERT INTO users (username, full_name, role, password_hash, must_change_password)
           VALUES ($1, $2, $3, $4, TRUE)
           RETURNING id, username, full_name, role, is_active, must_change_password, created_at`,
          [username.toLowerCase(), fullName, role, passwordHash]
        );
        const created = res.rows[0];
        await writeAudit(client, {
          actor,
          action: 'CREATE_USER',
          entityType: 'users',
          entityId: created.id,
          metadata: { username: created.username, role: created.role },
          ipAddress
        });
        return created;
      });
    } catch (err) {
      if (err.code === '23505') {
        throw new DuplicateEntryError(`Username "${username}" already exists.`);
      }
      throw err;
    }
  }

  async function listGstSettings() {
    const res = await pool.query(
      `SELECT id, setting_code, category, label, bag_size_kg, hsn_code,
              gst_rate_percent, ca_confirmed, notes, updated_at
       FROM gst_tax_settings
       ORDER BY id ASC`
    );
    return res.rows.map((r) => ({ ...r, gst_rate_percent: Number(r.gst_rate_percent) }));
  }

  async function updateGstSetting(id, updates, actor, ipAddress = '') {
    return withTransaction(pool, async (client) => {
      const res = await client.query(
        `UPDATE gst_tax_settings
         SET hsn_code = $1,
             gst_rate_percent = $2,
             ca_confirmed = $3,
             notes = $4,
             updated_by = $5,
             updated_at = NOW()
         WHERE id = $6
         RETURNING id, setting_code, category, label, bag_size_kg, hsn_code, gst_rate_percent, ca_confirmed, notes, updated_at`,
        [
          updates.hsnCode,
          updates.gstRatePercent,
          Boolean(updates.caConfirmed),
          updates.notes || '',
          actor.id,
          id
        ]
      );
      if (res.rows.length === 0) {
        throw new NotFoundError('GST setting not found.');
      }
      const updated = { ...res.rows[0], gst_rate_percent: Number(res.rows[0].gst_rate_percent) };
      await writeAudit(client, {
        actor,
        action: 'UPDATE_GST_SETTING',
        entityType: 'gst_tax_settings',
        entityId: id,
        metadata: {
          settingCode: updated.setting_code,
          hsnCode: updated.hsn_code,
          gstRatePercent: updated.gst_rate_percent,
          caConfirmed: updated.ca_confirmed
        },
        ipAddress
      });
      return updated;
    });
  }

  async function listStockLots({ search = '', category = 'all' } = {}) {
    const conditions = ['sl.is_active = TRUE'];
    const params = [];

    if (category && category !== 'all') {
      params.push(category.toLowerCase());
      conditions.push(`p.category = $${params.length}`);
    }

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      const idx = params.length;
      conditions.push(
        `(sl.lot_number ILIKE $${idx} OR sl.rice_mill ILIKE $${idx} OR sl.variety ILIKE $${idx} OR sl.grade ILIKE $${idx} OR sl.brand ILIKE $${idx})`
      );
    }

    const res = await pool.query(
      `SELECT sl.id, sl.product_id, p.category, p.name_en AS product_name,
              sl.lot_number, sl.rice_mill, sl.variety, sl.grade, sl.brand,
              sl.bag_size_kg, sl.bags_on_hand, sl.unit_cost_per_bag,
              sl.gst_setting_id,
              COALESCE(g.hsn_code, 'Pending CA') AS hsn_code,
              COALESCE(g.gst_rate_percent, 0) AS gst_rate_percent,
              COALESCE(g.ca_confirmed, FALSE) AS ca_confirmed,
              sl.updated_at
       FROM stock_lots sl
       JOIN products p ON p.id = sl.product_id
       LEFT JOIN gst_tax_settings g ON g.id = sl.gst_setting_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY sl.updated_at DESC, sl.id DESC`,
      params
    );

    return res.rows.map(enrichLotUnits);
  }

  async function createStockLot(payload, actor, ipAddress = '') {
    try {
      return await withTransaction(pool, async (client) => {
        const prodRes = await client.query(
          'SELECT id, category, variety, grade, brand FROM products WHERE id = $1 AND is_active = TRUE',
          [payload.productId]
        );
        if (prodRes.rows.length === 0) {
          throw new ValidationError('Selected product does not exist.');
        }
        const prod = prodRes.rows[0];

        let gstSettingId = payload.gstSettingId ?? null;
        if (!gstSettingId) {
          const gstLookup = await client.query(
            `SELECT id FROM gst_tax_settings
             WHERE category = $1 AND (bag_size_kg = $2 OR bag_size_kg IS NULL)
             ORDER BY bag_size_kg NULLS LAST
             LIMIT 1`,
            [prod.category, payload.bagSizeKg]
          );
          gstSettingId = gstLookup.rows[0]?.id ?? null;
        }

        const insertRes = await client.query(
          `INSERT INTO stock_lots (
             product_id, lot_number, rice_mill, variety, grade, brand,
             bag_size_kg, bags_on_hand, unit_cost_per_bag, gst_setting_id, created_by
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           RETURNING *`,
          [
            payload.productId,
            payload.lotNumber,
            payload.riceMill,
            payload.variety || prod.variety,
            payload.grade || prod.grade,
            payload.brand || prod.brand,
            payload.bagSizeKg,
            payload.openingBags || 0,
            payload.unitCostPerBag || 0,
            gstSettingId,
            actor.id
          ]
        );

        const lot = insertRes.rows[0];
        if (Number(payload.openingBags) > 0) {
          const seqRes = await client.query("SELECT nextval('stock_tx_seq')::text AS seq");
          const txCode = `RR-TX-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${seqRes.rows[0].seq.padStart(4, '0')}`;
          await client.query(
            `INSERT INTO stock_transactions (
               tx_code, tx_type, lot_id, party_name, bags_delta, bag_size_kg,
               total_kg, unit_price_per_bag, notes, created_by
             )
             VALUES ($1,'purchase',$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              txCode,
              lot.id,
              payload.riceMill,
              Number(payload.openingBags),
              lot.bag_size_kg,
              Number(payload.openingBags) * lot.bag_size_kg,
              payload.unitCostPerBag || 0,
              'Opening lot stock',
              actor.id
            ]
          );
        }

        await writeAudit(client, {
          actor,
          action: 'CREATE_STOCK_LOT',
          entityType: 'stock_lots',
          entityId: lot.id,
          metadata: {
            lotNumber: lot.lot_number,
            riceMill: lot.rice_mill,
            bagSizeKg: lot.bag_size_kg,
            openingBags: Number(payload.openingBags || 0)
          },
          ipAddress
        });

        return enrichLotUnits(lot);
      });
    } catch (err) {
      if (err.code === '23505') {
        throw new DuplicateEntryError(
          'A lot with the same product, lot number, bag size, and rice mill already exists.'
        );
      }
      throw err;
    }
  }

  async function listStockTransactions({ limit = 50 } = {}) {
    const res = await pool.query(
      `SELECT st.id, st.tx_code, st.tx_type, st.lot_id, sl.lot_number, sl.variety,
              sl.rice_mill, st.party_name, st.party_phone, st.bags_delta,
              st.bag_size_kg, st.total_kg, st.unit_price_per_bag,
              st.reference_invoice_id, st.notes, u.full_name AS created_by_name, st.created_at
       FROM stock_transactions st
       JOIN stock_lots sl ON sl.id = st.lot_id
       JOIN users u ON u.id = st.created_by
       ORDER BY st.created_at DESC, st.id DESC
       LIMIT $1`,
      [Math.min(Number(limit) || 50, 200)]
    );
    return res.rows;
  }

  async function recordStockTransaction(payload, actor, ipAddress = '') {
    return withTransaction(pool, async (client) => {
      if (payload.idempotencyKey) {
        const dupRes = await client.query(
          'SELECT tx_code FROM stock_transactions WHERE idempotency_key = $1 LIMIT 1',
          [payload.idempotencyKey]
        );
        if (dupRes.rows.length > 0) {
          throw new DuplicateEntryError(`Duplicate stock transaction (${dupRes.rows[0].tx_code}).`);
        }
      }

      const lotRes = await client.query(
        'SELECT * FROM stock_lots WHERE id = $1 AND is_active = TRUE FOR UPDATE',
        [payload.lotId]
      );
      if (lotRes.rows.length === 0) {
        throw new NotFoundError('Stock lot not found.');
      }
      const lot = lotRes.rows[0];
      const delta = computeBagsDelta(payload.txType, payload.bags);
      const nextBags = Number(lot.bags_on_hand) + delta;

      if (nextBags < 0) {
        throw new InsufficientStockError(
          `Insufficient stock in lot ${lot.lot_number}: available ${Number(lot.bags_on_hand)} bags, requested ${payload.bags} bags.`
        );
      }

      const nextCost =
        payload.txType === 'purchase' && Number(payload.unitPricePerBag) > 0
          ? Number(payload.unitPricePerBag)
          : Number(lot.unit_cost_per_bag);

      await client.query(
        'UPDATE stock_lots SET bags_on_hand = $1, unit_cost_per_bag = $2, updated_at = NOW() WHERE id = $3',
        [nextBags, nextCost, lot.id]
      );

      const seqRes = await client.query("SELECT nextval('stock_tx_seq')::text AS seq");
      const txCode = `RR-TX-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${seqRes.rows[0].seq.padStart(4, '0')}`;
      const totalKg = Number((Math.abs(delta) * Number(lot.bag_size_kg)).toFixed(3));

      const txRes = await client.query(
        `INSERT INTO stock_transactions (
           tx_code, tx_type, lot_id, party_name, party_phone, bags_delta,
           bag_size_kg, total_kg, unit_price_per_bag, notes, idempotency_key, created_by
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING *`,
        [
          txCode,
          payload.txType,
          lot.id,
          payload.partyName,
          payload.partyPhone || '',
          delta,
          lot.bag_size_kg,
          totalKg,
          payload.unitPricePerBag || 0,
          payload.notes || '',
          payload.idempotencyKey || null,
          actor.id
        ]
      );

      await writeAudit(client, {
        actor,
        action: `STOCK_${payload.txType.toUpperCase()}`,
        entityType: 'stock_lots',
        entityId: lot.id,
        metadata: {
          txCode,
          bagsDelta: delta,
          newBagsOnHand: nextBags,
          partyName: payload.partyName
        },
        ipAddress
      });

      return {
        transaction: txRes.rows[0],
        updatedBagsOnHand: nextBags
      };
    });
  }

  async function listInvoices({ search = '', limit = 50 } = {}) {
    const params = [];
    let where = '';
    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      where = `WHERE (i.invoice_number ILIKE $1 OR i.party_name ILIKE $1 OR i.party_phone ILIKE $1)`;
    }
    params.push(Math.min(Number(limit) || 50, 200));

    const res = await pool.query(
      `SELECT i.id, i.invoice_number, i.invoice_type, i.party_name, i.party_phone,
              i.party_gstin, i.party_city, i.subtotal, i.gst_total, i.grand_total,
              i.status, u.full_name AS created_by_name, i.created_at
       FROM invoices i
       JOIN users u ON u.id = i.created_by
       ${where}
       ORDER BY i.created_at DESC, i.id DESC
       LIMIT $${params.length}`,
      params
    );
    return res.rows;
  }

  async function getInvoiceById(id) {
    const invRes = await pool.query(
      `SELECT i.*, u.full_name AS created_by_name
       FROM invoices i
       JOIN users u ON u.id = i.created_by
       WHERE i.id = $1`,
      [id]
    );
    if (invRes.rows.length === 0) {
      throw new NotFoundError('Invoice not found.');
    }
    const itemsRes = await pool.query(
      'SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY id ASC',
      [id]
    );
    return {
      ...invRes.rows[0],
      items: itemsRes.rows
    };
  }

  async function createInvoice(payload, actor, ipAddress = '') {
    return withTransaction(pool, async (client) => {
      if (payload.idempotencyKey) {
        const dupRes = await client.query(
          'SELECT invoice_number FROM invoices WHERE idempotency_key = $1 LIMIT 1',
          [payload.idempotencyKey]
        );
        if (dupRes.rows.length > 0) {
          throw new DuplicateEntryError(`Duplicate invoice (${dupRes.rows[0].invoice_number}).`);
        }
      }

      let resolvedPartyId = payload.partyId ?? null;
      let partyName = payload.partyName;
      let partyPhone = payload.partyPhone || '';
      let partyGstin = payload.partyGstin || '';
      let partyCity = payload.partyCity || '';
      let dueDate = payload.dueDate || null;
      let partyCreditLimit = 0;

      if (resolvedPartyId) {
        const partyRes = await client.query('SELECT * FROM parties WHERE id = $1 FOR UPDATE', [
          resolvedPartyId
        ]);
        if (partyRes.rows.length === 0) {
          throw new NotFoundError('Selected party was not found.');
        }
        const party = partyRes.rows[0];
        partyName = party.name;
        partyPhone = party.phone || partyPhone;
        partyGstin = party.gstin || partyGstin;
        partyCity = party.city || partyCity;
        partyCreditLimit = Number(party.credit_limit || 0);

        if (!dueDate && Number(party.default_credit_days) > 0 && payload.invoiceType === 'sale') {
          const d = new Date();
          d.setDate(d.getDate() + Number(party.default_credit_days));
          dueDate = d.toISOString().slice(0, 10);
        }
      }

      const seqRes = await client.query("SELECT nextval('invoice_number_seq')::text AS seq");
      const year = new Date().getFullYear();
      const invoiceNumber = `RR-INV-${year}-${seqRes.rows[0].seq.padStart(4, '0')}`;

      const invInsert = await client.query(
        `INSERT INTO invoices (
           invoice_number, invoice_type, party_id, party_name, party_phone,
           party_gstin, party_city, due_date, notes, idempotency_key, created_by
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [
          invoiceNumber,
          payload.invoiceType,
          resolvedPartyId,
          partyName,
          partyPhone,
          partyGstin,
          partyCity,
          dueDate,
          payload.notes || '',
          payload.idempotencyKey || null,
          actor.id
        ]
      );
      const invoice = invInsert.rows[0];

      let subtotal = 0;
      let gstTotal = 0;
      let grandTotal = 0;
      const insertedItems = [];

      for (const item of payload.items) {
        const lotRes = await client.query(
          `SELECT sl.*, p.name_en AS product_name,
                  COALESCE(g.hsn_code, 'Pending CA') AS hsn_code,
                  COALESCE(g.gst_rate_percent, 0) AS gst_rate_percent
           FROM stock_lots sl
           JOIN products p ON p.id = sl.product_id
           LEFT JOIN gst_tax_settings g ON g.id = sl.gst_setting_id
           WHERE sl.id = $1 AND sl.is_active = TRUE
           FOR UPDATE OF sl`,
          [item.lotId]
        );
        if (lotRes.rows.length === 0) {
          throw new NotFoundError(`Stock lot #${item.lotId} not found.`);
        }
        const lot = lotRes.rows[0];

        const delta = computeBagsDelta(payload.invoiceType, item.bags);
        const nextBags = Number(lot.bags_on_hand) + delta;
        if (nextBags < 0) {
          throw new InsufficientStockError(
            `Insufficient stock in lot ${lot.lot_number}: available ${Number(lot.bags_on_hand)} bags, requested ${item.bags} bags.`
          );
        }

        const nextCost =
          payload.invoiceType === 'purchase' && Number(item.ratePerBag) > 0
            ? Number(item.ratePerBag)
            : Number(lot.unit_cost_per_bag);

        await client.query(
          'UPDATE stock_lots SET bags_on_hand = $1, unit_cost_per_bag = $2, updated_at = NOW() WHERE id = $3',
          [nextBags, nextCost, lot.id]
        );

        const gstRate = Number(lot.gst_rate_percent || 0);
        const hsnCode = lot.hsn_code || 'Pending CA';
        const totals = computeLineTotals({
          bags: item.bags,
          bagSizeKg: lot.bag_size_kg,
          ratePerBag: item.ratePerBag,
          gstRatePercent: gstRate
        });

        // Snapshot actual lot cost for accurate profit calculation
        const unitCostPerBag = Number(lot.unit_cost_per_bag || 0);
        const costAmount = Number((Number(item.bags) * unitCostPerBag).toFixed(2));

        subtotal = Number((subtotal + totals.taxableAmount).toFixed(2));
        gstTotal = Number((gstTotal + totals.gstAmount).toFixed(2));
        grandTotal = Number((grandTotal + totals.lineTotal).toFixed(2));

        const description = `${lot.product_name} (${lot.variety} • ${lot.grade})`;
        const itemRes = await client.query(
          `INSERT INTO invoice_items (
             invoice_id, lot_id, description, lot_number, rice_mill,
             bag_size_kg, bags, total_kg, rate_per_bag, hsn_code,
             gst_rate_percent, taxable_amount, gst_amount, line_total,
             unit_cost_per_bag, cost_amount
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           RETURNING *`,
          [
            invoice.id,
            lot.id,
            description,
            lot.lot_number,
            lot.rice_mill,
            lot.bag_size_kg,
            item.bags,
            totals.totalKg,
            item.ratePerBag,
            hsnCode,
            gstRate,
            totals.taxableAmount,
            totals.gstAmount,
            totals.lineTotal,
            unitCostPerBag,
            costAmount
          ]
        );
        insertedItems.push(itemRes.rows[0]);

        const txSeqRes = await client.query("SELECT nextval('stock_tx_seq')::text AS seq");
        const txCode = `RR-TX-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${txSeqRes.rows[0].seq.padStart(4, '0')}`;
        await client.query(
          `INSERT INTO stock_transactions (
             tx_code, tx_type, lot_id, party_name, party_phone, bags_delta,
             bag_size_kg, total_kg, unit_price_per_bag, reference_invoice_id, notes, created_by
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            txCode,
            payload.invoiceType,
            lot.id,
            partyName,
            partyPhone,
            delta,
            lot.bag_size_kg,
            totals.totalKg,
            item.ratePerBag,
            invoice.id,
            `Invoice ${invoiceNumber}`,
            actor.id
          ]
        );
      }

      if (resolvedPartyId && payload.invoiceType === 'sale' && partyCreditLimit > 0) {
        const balRes = await client.query(
          `SELECT COALESCE(SUM(
             CASE WHEN invoice_type = 'sale' THEN (grand_total - paid_amount)
                  WHEN invoice_type = 'sale_return' THEN -(grand_total - paid_amount)
                  ELSE 0 END
           ), 0) AS current_outstanding
           FROM invoices
           WHERE party_id = $1 AND status = 'issued' AND id <> $2`,
          [resolvedPartyId, invoice.id]
        );
        const currentOutstanding = Number(balRes.rows[0].current_outstanding || 0);
        const projected = currentOutstanding + grandTotal;
        const canOverride = Boolean(payload.allowCreditOverride && actor.role === 'owner');
        if (projected > partyCreditLimit && !canOverride) {
          const err = new ValidationError(
            `Credit limit exceeded for ${partyName}: limit INR ${partyCreditLimit.toFixed(2)}, current due INR ${currentOutstanding.toFixed(2)}, this invoice INR ${grandTotal.toFixed(2)}.`
          );
          err.code = 'CREDIT_LIMIT_EXCEEDED';
          throw err;
        }
      }

      const finalInvRes = await client.query(
        `UPDATE invoices
         SET subtotal = $1, gst_total = $2, grand_total = $3
         WHERE id = $4
         RETURNING *`,
        [subtotal, gstTotal, grandTotal, invoice.id]
      );

      await writeAudit(client, {
        actor,
        action: 'CREATE_INVOICE',
        entityType: 'invoices',
        entityId: invoiceNumber,
        metadata: {
          invoiceType: payload.invoiceType,
          partyName: payload.partyName,
          grandTotal,
          itemCount: insertedItems.length
        },
        ipAddress
      });

      return {
        ...finalInvRes.rows[0],
        items: insertedItems
      };
    });
  }

  async function listEnquiries({ status = 'all' } = {}) {
    const params = [];
    let where = '';
    if (status && status !== 'all') {
      params.push(status);
      where = 'WHERE status = $1';
    }
    const res = await pool.query(
      `SELECT id, enquiry_code, customer_name, business_name, phone, email, city,
              commodity_label, grade_requested, bag_size_kg, quantity_value,
              quantity_unit, notes, preferred_language, status, created_at
       FROM bulk_enquiries
       ${where}
       ORDER BY created_at DESC
       LIMIT 150`,
      params
    );
    return res.rows;
  }

  async function updateEnquiryStatus(id, status, actor, ipAddress = '') {
    return withTransaction(pool, async (client) => {
      const res = await client.query(
        `UPDATE bulk_enquiries SET status = $1 WHERE id = $2
         RETURNING id, enquiry_code, status`,
        [status, id]
      );
      if (res.rows.length === 0) {
        throw new NotFoundError('Enquiry not found.');
      }
      await writeAudit(client, {
        actor,
        action: 'UPDATE_ENQUIRY_STATUS',
        entityType: 'bulk_enquiries',
        entityId: res.rows[0].enquiry_code,
        metadata: { status },
        ipAddress
      });
      return res.rows[0];
    });
  }

  return {
    bootstrapOwnerUsersIfEmpty,
    findUserByUsername,
    findUserById,
    recordLogin,
    changePassword,
    listUsers,
    createUser,
    listGstSettings,
    updateGstSetting,
    listStockLots,
    createStockLot,
    listStockTransactions,
    recordStockTransaction,
    listInvoices,
    getInvoiceById,
    createInvoice,
    listEnquiries,
    updateEnquiryStatus
  };
}
