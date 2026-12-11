import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ValidationError } from '../db/repository.js';
import { buildOverdueWhatsappReminder } from '../db/phase3Repository.js';

const partySchema = z.object({
  partyType: z.enum(['customer', 'supplier', 'both']),
  name: z.string().trim().min(2, 'Party name is required').max(160),
  phone: z.string().trim().max(25).optional().default(''),
  city: z.string().trim().max(120).optional().default(''),
  gstin: z.string().trim().max(25).optional().default(''),
  creditLimit: z.coerce.number().min(0).max(100000000).optional().default(0),
  defaultCreditDays: z.coerce.number().int().min(0).max(365).optional().default(0)
});

const paymentSchema = z.object({
  direction: z.enum(['received', 'paid']),
  partyId: z.coerce.number().int().positive(),
  invoiceId: z.coerce.number().int().positive().nullable().optional().default(null),
  paymentMode: z.enum(['cash', 'upi', 'bank']),
  amount: z.coerce.number().positive('Amount must be greater than 0').max(100000000),
  referenceNo: z.string().trim().max(100).optional().default(''),
  paymentDate: z.string().trim().optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  idempotencyKey: z.string().trim().max(80).optional().default('')
});

const expenseSchema = z.object({
  category: z.enum(['transport', 'labour', 'broker_commission', 'other']),
  description: z.string().trim().min(2, 'Description is required').max(240),
  partyName: z.string().trim().max(160).optional().default(''),
  paymentMode: z.enum(['cash', 'upi', 'bank']),
  amount: z.coerce.number().positive('Amount must be greater than 0').max(100000000),
  referenceInvoiceId: z.coerce.number().int().positive().nullable().optional().default(null),
  expenseDate: z.string().trim().optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  idempotencyKey: z.string().trim().max(80).optional().default('')
});

export function createMoneyRouter({ phase3Repo, publicRepo, config }) {
  const router = Router();
  const auth = requireAuth(config);

  // Parties & Ledgers
  router.get('/parties', auth, async (req, res, next) => {
    try {
      const items = await phase3Repo.listParties({
        partyType: String(req.query.partyType || 'all'),
        search: String(req.query.search || '')
      });
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/parties',
    auth,
    requireRole('owner', 'manager', 'billing_staff'),
    async (req, res, next) => {
      try {
        const parsed = partySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues[0]?.message || 'Invalid party data.');
        }
        const party = await phase3Repo.createParty(
          parsed.data,
          req.user,
          String(req.ip || '').slice(0, 64)
        );
        res.status(201).json({ party });
      } catch (err) {
        next(err);
      }
    }
  );

  router.put(
    '/parties/:id',
    auth,
    requireRole('owner', 'manager'),
    async (req, res, next) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          throw new ValidationError('Invalid party ID.');
        }
        const parsed = partySchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues[0]?.message || 'Invalid party data.');
        }
        const party = await phase3Repo.updateParty(
          id,
          parsed.data,
          req.user,
          String(req.ip || '').slice(0, 64)
        );
        res.json({ party });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/parties/:id/ledger', auth, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Invalid party ID.');
      }
      const data = await phase3Repo.getPartyLedger(id);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  // Payments (Cash, UPI, Bank — partial or FIFO)
  router.get('/payments', auth, async (req, res, next) => {
    try {
      const items = await phase3Repo.listPayments({ limit: Number(req.query.limit || 50) });
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/payments',
    auth,
    requireRole('owner', 'manager', 'billing_staff'),
    async (req, res, next) => {
      try {
        const parsed = paymentSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues[0]?.message || 'Invalid payment data.');
        }
        const payment = await phase3Repo.recordPayment(
          parsed.data,
          req.user,
          String(req.ip || '').slice(0, 64)
        );
        res.status(201).json({ payment });
      } catch (err) {
        next(err);
      }
    }
  );

  // Overdue Invoices & Reminders
  router.get('/overdue', auth, async (_req, res, next) => {
    try {
      const [items, publicInfo] = await Promise.all([
        phase3Repo.listOverdueInvoices(),
        publicRepo.getPublicInfo()
      ]);
      const enriched = items.map((inv) => ({
        ...inv,
        ...buildOverdueWhatsappReminder({ invoice: inv, business: publicInfo?.business })
      }));
      res.json({ items: enriched });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/overdue/:invoiceId/remind',
    auth,
    requireRole('owner', 'manager', 'billing_staff'),
    async (req, res, next) => {
      try {
        const invoiceId = Number(req.params.invoiceId);
        if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
          throw new ValidationError('Invalid invoice ID.');
        }
        const [invoice, publicInfo] = await Promise.all([
          phase3Repo.logOverdueReminder(invoiceId, req.user, String(req.ip || '').slice(0, 64)),
          publicRepo.getPublicInfo()
        ]);
        const reminder = buildOverdueWhatsappReminder({
          invoice,
          business: publicInfo?.business
        });
        res.json(reminder);
      } catch (err) {
        next(err);
      }
    }
  );

  // Expenses (Transport, Labour, Broker Commission)
  router.get('/expenses', auth, async (req, res, next) => {
    try {
      const items = await phase3Repo.listExpenses({
        category: String(req.query.category || 'all'),
        limit: Number(req.query.limit || 80)
      });
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/expenses',
    auth,
    requireRole('owner', 'manager', 'billing_staff'),
    async (req, res, next) => {
      try {
        const parsed = expenseSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues[0]?.message || 'Invalid expense data.');
        }
        const expense = await phase3Repo.recordExpense(
          parsed.data,
          req.user,
          String(req.ip || '').slice(0, 64)
        );
        res.status(201).json({ expense });
      } catch (err) {
        next(err);
      }
    }
  );

  // Actual Lot-Cost Profit Summary
  router.get('/profit-summary', auth, async (_req, res, next) => {
    try {
      const report = await phase3Repo.getProfitSummary();
      res.json(report);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
