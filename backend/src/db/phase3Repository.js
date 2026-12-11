import { withTransaction } from './pool.js';
import {
  DuplicateEntryError,
  NotFoundError,
  ValidationError
} from './repository.js';

export class CreditLimitExceededError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'CreditLimitExceededError';
    this.statusCode = 400;
    this.code = 'CREDIT_LIMIT_EXCEEDED';
    this.details = details;
  }
}

export function computeLotCostProfit({
  salesSubtotal = 0,
  saleReturnsSubtotal = 0,
  soldLotCost = 0,
  returnedLotCost = 0,
  totalExpenses = 0
}) {
  const netSalesRevenue = Number((Number(salesSubtotal) - Number(saleReturnsSubtotal)).toFixed(2));
  const actualLotCost = Number((Number(soldLotCost) - Number(returnedLotCost)).toFixed(2));
  const grossProfit = Number((netSalesRevenue - actualLotCost).toFixed(2));
  const operatingExpenses = Number(Number(totalExpenses).toFixed(2));
  const netProfit = Number((grossProfit - operatingExpenses).toFixed(2));

  return {
    netSalesRevenue,
    actualLotCost,
    grossProfit,
    operatingExpenses,
    netProfit
  };
}

export function buildOverdueWhatsappReminder({ invoice, business }) {
  const balanceDue = Number(
    (Number(invoice.grand_total) - Number(invoice.paid_amount || 0)).toFixed(2)
  );
  const text = [
    `Namaste ${invoice.party_name},`,
    `Payment reminder from *${business?.business_name || 'RETINA RICE'}*.`,
    `Invoice: *${invoice.invoice_number}*`,
    `Due Date: ${new Date(invoice.due_date).toLocaleDateString('en-IN')} (${invoice.days_overdue} days overdue)`,
    `Invoice Total: INR ${Number(invoice.grand_total).toFixed(2)}`,
    `Paid: INR ${Number(invoice.paid_amount || 0).toFixed(2)}`,
    `*Balance Due: INR ${balanceDue.toFixed(2)}*`,
    'Please arrange payment via Cash, UPI, or Bank transfer and share confirmation. Thank you.'
  ].join('\n');

  const rawPhone = String(invoice.party_phone || business?.whatsapp_number || '').replace(/[^\d]/g, '');
  const url =
    rawPhone.length >= 10
      ? `https://wa.me/${rawPhone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;

  return { text, url, balanceDue };
}

export function createPhase3PostgresRepository(pool) {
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

  async function listParties({ partyType = 'all', search = '' } = {}) {
    const conditions = ['p.is_active = TRUE'];
    const params = [];

    if (partyType && partyType !== 'all') {
      params.push(partyType);
      conditions.push(`(p.party_type = $${params.length} OR p.party_type = 'both')`);
    }

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      const idx = params.length;
      conditions.push(`(p.name ILIKE $${idx} OR p.phone ILIKE $${idx} OR p.city ILIKE $${idx})`);
    }

    const res = await pool.query(
      `SELECT p.*,
              COALESCE(inv_stats.total_sales_billed, 0)::numeric(14,2) AS total_sales_billed,
              COALESCE(inv_stats.total_purchases_billed, 0)::numeric(14,2) AS total_purchases_billed,
              COALESCE(inv_stats.sale_outstanding, 0)::numeric(14,2) AS sale_outstanding,
              COALESCE(inv_stats.purchase_outstanding, 0)::numeric(14,2) AS purchase_outstanding,
              COALESCE(inv_stats.overdue_amount, 0)::numeric(14,2) AS overdue_amount,
              COALESCE(inv_stats.overdue_count, 0)::int AS overdue_count
       FROM parties p
       LEFT JOIN LATERAL (
         SELECT
           SUM(CASE WHEN i.invoice_type = 'sale' THEN i.grand_total ELSE 0 END) AS total_sales_billed,
           SUM(CASE WHEN i.invoice_type = 'purchase' THEN i.grand_total ELSE 0 END) AS total_purchases_billed,
           SUM(CASE WHEN i.invoice_type = 'sale' THEN (i.grand_total - i.paid_amount)
                    WHEN i.invoice_type = 'sale_return' THEN -(i.grand_total - i.paid_amount)
                    ELSE 0 END) AS sale_outstanding,
           SUM(CASE WHEN i.invoice_type = 'purchase' THEN (i.grand_total - i.paid_amount)
                    WHEN i.invoice_type = 'purchase_return' THEN -(i.grand_total - i.paid_amount)
                    ELSE 0 END) AS purchase_outstanding,
           SUM(CASE WHEN i.invoice_type = 'sale' AND i.payment_status <> 'paid'
                     AND i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE
                    THEN (i.grand_total - i.paid_amount) ELSE 0 END) AS overdue_amount,
           COUNT(CASE WHEN i.invoice_type = 'sale' AND i.payment_status <> 'paid'
                       AND i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE
                      THEN 1 END) AS overdue_count
         FROM invoices i
         WHERE i.party_id = p.id AND i.status = 'issued'
       ) inv_stats ON TRUE
       WHERE ${conditions.join(' AND ')}
       ORDER BY p.name ASC`,
      params
    );
    return res.rows;
  }

  async function createParty(payload, actor, ipAddress = '') {
    try {
      return await withTransaction(pool, async (client) => {
        const seqRes = await client.query("SELECT nextval('party_code_seq')::text AS seq");
        const partyCode = `RR-PTY-${seqRes.rows[0].seq.padStart(4, '0')}`;

        const res = await client.query(
          `INSERT INTO parties (
             party_code, party_type, name, phone, city, gstin,
             credit_limit, default_credit_days, created_by
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           RETURNING *`,
          [
            partyCode,
            payload.partyType,
            payload.name,
            payload.phone || '',
            payload.city || '',
            payload.gstin || '',
            payload.creditLimit || 0,
            payload.defaultCreditDays || 0,
            actor.id
          ]
        );
        const created = res.rows[0];
        await writeAudit(client, {
          actor,
          action: 'CREATE_PARTY',
          entityType: 'parties',
          entityId: created.id,
          metadata: { partyCode, name: created.name, partyType: created.party_type },
          ipAddress
        });
        return created;
      });
    } catch (err) {
      if (err.code === '23505') {
        throw new DuplicateEntryError('A party with the same name and phone already exists.');
      }
      throw err;
    }
  }

  async function updateParty(id, payload, actor, ipAddress = '') {
    return withTransaction(pool, async (client) => {
      const res = await client.query(
        `UPDATE parties
         SET party_type = $1,
             phone = $2,
             city = $3,
             gstin = $4,
             credit_limit = $5,
             default_credit_days = $6,
             updated_at = NOW()
         WHERE id = $7
         RETURNING *`,
        [
          payload.partyType,
          payload.phone || '',
          payload.city || '',
          payload.gstin || '',
          payload.creditLimit || 0,
          payload.defaultCreditDays || 0,
          id
        ]
      );
      if (res.rows.length === 0) {
        throw new NotFoundError('Party not found.');
      }
      await writeAudit(client, {
        actor,
        action: 'UPDATE_PARTY',
        entityType: 'parties',
        entityId: id,
        metadata: {
          creditLimit: Number(res.rows[0].credit_limit),
          defaultCreditDays: res.rows[0].default_credit_days
        },
        ipAddress
      });
      return res.rows[0];
    });
  }

  async function getPartyLedger(partyId) {
    const partyRes = await pool.query('SELECT * FROM parties WHERE id = $1', [partyId]);
    if (partyRes.rows.length === 0) {
      throw new NotFoundError('Party not found.');
    }

    const [invRes, payRes] = await Promise.all([
      pool.query(
        `SELECT id, invoice_number AS ref_code, invoice_type AS entry_type,
                grand_total AS amount, paid_amount, payment_status, due_date,
                created_at AS entry_date, notes
         FROM invoices
         WHERE party_id = $1 AND status = 'issued'
         ORDER BY created_at ASC, id ASC`,
        [partyId]
      ),
      pool.query(
        `SELECT id, payment_code AS ref_code, direction, payment_mode, amount,
                reference_no, invoice_id, payment_date AS entry_date, created_at, notes
         FROM payments
         WHERE party_id = $1
         ORDER BY payment_date ASC, id ASC`,
        [partyId]
      )
    ]);

    const entries = [];
    for (const inv of invRes.rows) {
      const sign = inv.entry_type === 'sale' || inv.entry_type === 'purchase_return' ? 1 : -1;
      entries.push({
        source: 'invoice',
        id: inv.id,
        refCode: inv.ref_code,
        type: inv.entry_type,
        mode: '-',
        date: inv.entry_date,
        dueDate: inv.due_date,
        debit: sign > 0 ? Number(inv.amount) : 0,
        credit: sign < 0 ? Number(inv.amount) : 0,
        paidAmount: Number(inv.paid_amount),
        paymentStatus: inv.payment_status,
        notes: inv.notes
      });
    }
    for (const pay of payRes.rows) {
      const isReceipt = pay.direction === 'received';
      entries.push({
        source: 'payment',
        id: pay.id,
        refCode: pay.ref_code,
        type: `payment_${pay.direction}`,
        mode: pay.payment_mode,
        date: pay.created_at || pay.entry_date,
        dueDate: null,
        debit: isReceipt ? 0 : Number(pay.amount),
        credit: isReceipt ? Number(pay.amount) : 0,
        referenceNo: pay.reference_no,
        notes: pay.notes
      });
    }

    entries.sort((a, b) => new Date(a.date) - new Date(b.date));

    let runningBalance = 0;
    const ledger = entries.map((e) => {
      runningBalance = Number((runningBalance + e.debit - e.credit).toFixed(2));
      return { ...e, runningBalance };
    });

    return {
      party: partyRes.rows[0],
      ledger,
      closingBalance: runningBalance
    };
  }

  async function listPayments({ limit = 50 } = {}) {
    const res = await pool.query(
      `SELECT pay.*, p.name AS party_name, i.invoice_number, u.full_name AS created_by_name
       FROM payments pay
       JOIN parties p ON p.id = pay.party_id
       LEFT JOIN invoices i ON i.id = pay.invoice_id
       JOIN users u ON u.id = pay.created_by
       ORDER BY pay.payment_date DESC, pay.id DESC
       LIMIT $1`,
      [Math.min(Number(limit) || 50, 200)]
    );
    return res.rows;
  }

  async function recordPayment(payload, actor, ipAddress = '') {
    return withTransaction(pool, async (client) => {
      if (payload.idempotencyKey) {
        const dupRes = await client.query(
          'SELECT payment_code FROM payments WHERE idempotency_key = $1 LIMIT 1',
          [payload.idempotencyKey]
        );
        if (dupRes.rows.length > 0) {
          throw new DuplicateEntryError(`Duplicate payment (${dupRes.rows[0].payment_code}).`);
        }
      }

      const partyRes = await client.query('SELECT * FROM parties WHERE id = $1 FOR UPDATE', [
        payload.partyId
      ]);
      if (partyRes.rows.length === 0) {
        throw new NotFoundError('Party not found.');
      }

      const paymentAmount = Number(payload.amount);
      let remaining = paymentAmount;

      if (payload.invoiceId) {
        const invRes = await client.query(
          `SELECT id, invoice_number, party_id, grand_total, paid_amount, payment_status
           FROM invoices WHERE id = $1 FOR UPDATE`,
          [payload.invoiceId]
        );
        if (invRes.rows.length === 0) {
          throw new NotFoundError('Invoice not found.');
        }
        const inv = invRes.rows[0];
        if (inv.party_id && Number(inv.party_id) !== Number(payload.partyId)) {
          throw new ValidationError('Selected invoice belongs to a different party.');
        }
        const balance = Number((Number(inv.grand_total) - Number(inv.paid_amount)).toFixed(2));
        if (paymentAmount > balance + 0.01) {
          throw new ValidationError(
            `Payment (${paymentAmount}) exceeds invoice ${inv.invoice_number} remaining balance (${balance}).`
          );
        }
        const nextPaid = Number((Number(inv.paid_amount) + paymentAmount).toFixed(2));
        const nextStatus = nextPaid >= Number(inv.grand_total) - 0.01 ? 'paid' : 'partial';
        await client.query(
          'UPDATE invoices SET paid_amount = $1, payment_status = $2 WHERE id = $3',
          [nextPaid, nextStatus, inv.id]
        );
      } else {
        // FIFO partial/full allocation against unpaid or partial invoices of matching direction
        const targetType = payload.direction === 'received' ? 'sale' : 'purchase';
        const openInvRes = await client.query(
          `SELECT id, grand_total, paid_amount
           FROM invoices
           WHERE party_id = $1 AND invoice_type = $2 AND status = 'issued' AND payment_status <> 'paid'
           ORDER BY created_at ASC, id ASC
           FOR UPDATE`,
          [payload.partyId, targetType]
        );
        for (const inv of openInvRes.rows) {
          if (remaining <= 0) break;
          const balance = Number((Number(inv.grand_total) - Number(inv.paid_amount)).toFixed(2));
          if (balance <= 0) continue;
          const apply = Math.min(remaining, balance);
          const nextPaid = Number((Number(inv.paid_amount) + apply).toFixed(2));
          const nextStatus = nextPaid >= Number(inv.grand_total) - 0.01 ? 'paid' : 'partial';
          await client.query(
            'UPDATE invoices SET paid_amount = $1, payment_status = $2 WHERE id = $3',
            [nextPaid, nextStatus, inv.id]
          );
          remaining = Number((remaining - apply).toFixed(2));
        }
      }

      const seqRes = await client.query("SELECT nextval('payment_code_seq')::text AS seq");
      const paymentCode = `RR-PAY-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${seqRes.rows[0].seq.padStart(4, '0')}`;

      const payInsert = await client.query(
        `INSERT INTO payments (
           payment_code, direction, party_id, invoice_id, payment_mode, amount,
           reference_no, payment_date, notes, idempotency_key, created_by
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [
          paymentCode,
          payload.direction,
          payload.partyId,
          payload.invoiceId || null,
          payload.paymentMode,
          paymentAmount,
          payload.referenceNo || '',
          payload.paymentDate || new Date().toISOString().slice(0, 10),
          payload.notes || '',
          payload.idempotencyKey || null,
          actor.id
        ]
      );

      await writeAudit(client, {
        actor,
        action: `PAYMENT_${payload.direction.toUpperCase()}`,
        entityType: 'payments',
        entityId: paymentCode,
        metadata: {
          partyId: payload.partyId,
          invoiceId: payload.invoiceId || null,
          mode: payload.paymentMode,
          amount: paymentAmount
        },
        ipAddress
      });

      return payInsert.rows[0];
    });
  }

  async function listOverdueInvoices() {
    const res = await pool.query(
      `SELECT i.id, i.invoice_number, i.party_id, i.party_name, i.party_phone,
              i.grand_total, i.paid_amount, i.payment_status, i.due_date,
              (CURRENT_DATE - i.due_date)::int AS days_overdue
       FROM invoices i
       WHERE i.status = 'issued'
         AND i.invoice_type = 'sale'
         AND i.payment_status <> 'paid'
         AND i.due_date IS NOT NULL
         AND i.due_date < CURRENT_DATE
       ORDER BY i.due_date ASC`
    );
    return res.rows;
  }

  async function logOverdueReminder(invoiceId, actor, ipAddress = '') {
    const res = await pool.query(
      `SELECT id, invoice_number, party_name, party_phone, grand_total, paid_amount,
              due_date, GREATEST(0, (CURRENT_DATE - due_date))::int AS days_overdue
       FROM invoices WHERE id = $1`,
      [invoiceId]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Invoice not found.');
    }
    await withTransaction(pool, async (client) => {
      await writeAudit(client, {
        actor,
        action: 'SEND_OVERDUE_REMINDER',
        entityType: 'invoices',
        entityId: res.rows[0].invoice_number,
        metadata: { partyName: res.rows[0].party_name },
        ipAddress
      });
    });
    return res.rows[0];
  }

  async function listExpenses({ category = 'all', limit = 80 } = {}) {
    const params = [];
    let where = '';
    if (category && category !== 'all') {
      params.push(category);
      where = 'WHERE e.category = $1';
    }
    params.push(Math.min(Number(limit) || 80, 200));

    const res = await pool.query(
      `SELECT e.*, i.invoice_number, u.full_name AS created_by_name
       FROM expenses e
       LEFT JOIN invoices i ON i.id = e.reference_invoice_id
       JOIN users u ON u.id = e.created_by
       ${where}
       ORDER BY e.expense_date DESC, e.id DESC
       LIMIT $${params.length}`,
      params
    );
    return res.rows;
  }

  async function recordExpense(payload, actor, ipAddress = '') {
    return withTransaction(pool, async (client) => {
      if (payload.idempotencyKey) {
        const dupRes = await client.query(
          'SELECT expense_code FROM expenses WHERE idempotency_key = $1 LIMIT 1',
          [payload.idempotencyKey]
        );
        if (dupRes.rows.length > 0) {
          throw new DuplicateEntryError(`Duplicate expense (${dupRes.rows[0].expense_code}).`);
        }
      }

      const seqRes = await client.query("SELECT nextval('expense_code_seq')::text AS seq");
      const expenseCode = `RR-EXP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${seqRes.rows[0].seq.padStart(4, '0')}`;

      const res = await client.query(
        `INSERT INTO expenses (
           expense_code, category, description, party_name, payment_mode,
           amount, reference_invoice_id, expense_date, notes, idempotency_key, created_by
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [
          expenseCode,
          payload.category,
          payload.description,
          payload.partyName || '',
          payload.paymentMode,
          Number(payload.amount),
          payload.referenceInvoiceId || null,
          payload.expenseDate || new Date().toISOString().slice(0, 10),
          payload.notes || '',
          payload.idempotencyKey || null,
          actor.id
        ]
      );

      await writeAudit(client, {
        actor,
        action: 'CREATE_EXPENSE',
        entityType: 'expenses',
        entityId: expenseCode,
        metadata: { category: payload.category, amount: Number(payload.amount) },
        ipAddress
      });

      return res.rows[0];
    });
  }

  async function getProfitSummary() {
    const [itemStatsRes, expStatsRes, lotBreakdownRes] = await Promise.all([
      pool.query(
        `SELECT
           COALESCE(SUM(CASE WHEN i.invoice_type = 'sale' THEN ii.taxable_amount ELSE 0 END), 0) AS sales_subtotal,
           COALESCE(SUM(CASE WHEN i.invoice_type = 'sale_return' THEN ii.taxable_amount ELSE 0 END), 0) AS sale_returns_subtotal,
           COALESCE(SUM(CASE WHEN i.invoice_type = 'sale' THEN ii.cost_amount ELSE 0 END), 0) AS sold_lot_cost,
           COALESCE(SUM(CASE WHEN i.invoice_type = 'sale_return' THEN ii.cost_amount ELSE 0 END), 0) AS returned_lot_cost
         FROM invoice_items ii
         JOIN invoices i ON i.id = ii.invoice_id
         WHERE i.status = 'issued' AND i.invoice_type IN ('sale', 'sale_return')`
      ),
      pool.query(
        `SELECT
           COALESCE(SUM(amount), 0) AS total_expenses,
           COALESCE(SUM(CASE WHEN category = 'transport' THEN amount ELSE 0 END), 0) AS transport,
           COALESCE(SUM(CASE WHEN category = 'labour' THEN amount ELSE 0 END), 0) AS labour,
           COALESCE(SUM(CASE WHEN category = 'broker_commission' THEN amount ELSE 0 END), 0) AS broker_commission,
           COALESCE(SUM(CASE WHEN category = 'other' THEN amount ELSE 0 END), 0) AS other
         FROM expenses`
      ),
      pool.query(
        `SELECT sl.id AS lot_id, sl.lot_number, sl.variety, sl.rice_mill, sl.bag_size_kg,
                COALESCE(SUM(CASE WHEN i.invoice_type = 'sale' THEN ii.bags ELSE -ii.bags END), 0) AS net_bags_sold,
                COALESCE(SUM(CASE WHEN i.invoice_type = 'sale' THEN ii.taxable_amount ELSE -ii.taxable_amount END), 0) AS net_revenue,
                COALESCE(SUM(CASE WHEN i.invoice_type = 'sale' THEN ii.cost_amount ELSE -ii.cost_amount END), 0) AS actual_lot_cost,
                COALESCE(SUM(CASE WHEN i.invoice_type = 'sale' THEN (ii.taxable_amount - ii.cost_amount) ELSE -(ii.taxable_amount - ii.cost_amount) END), 0) AS gross_profit
         FROM invoice_items ii
         JOIN invoices i ON i.id = ii.invoice_id
         JOIN stock_lots sl ON sl.id = ii.lot_id
         WHERE i.status = 'issued' AND i.invoice_type IN ('sale', 'sale_return')
         GROUP BY sl.id, sl.lot_number, sl.variety, sl.rice_mill, sl.bag_size_kg
         ORDER BY gross_profit DESC`
      )
    ]);

    const s = itemStatsRes.rows[0];
    const e = expStatsRes.rows[0];
    const summary = computeLotCostProfit({
      salesSubtotal: s.sales_subtotal,
      saleReturnsSubtotal: s.sale_returns_subtotal,
      soldLotCost: s.sold_lot_cost,
      returnedLotCost: s.returned_lot_cost,
      totalExpenses: e.total_expenses
    });

    return {
      summary,
      expenseBreakdown: {
        transport: Number(e.transport),
        labour: Number(e.labour),
        brokerCommission: Number(e.broker_commission),
        other: Number(e.other)
      },
      lotBreakdown: lotBreakdownRes.rows.map((r) => ({
        ...r,
        net_bags_sold: Number(r.net_bags_sold),
        net_revenue: Number(r.net_revenue),
        actual_lot_cost: Number(r.actual_lot_cost),
        gross_profit: Number(r.gross_profit)
      }))
    };
  }

  return {
    listParties,
    createParty,
    updateParty,
    getPartyLedger,
    listPayments,
    recordPayment,
    listOverdueInvoices,
    logOverdueReminder,
    listExpenses,
    recordExpense,
    getProfitSummary
  };
}
