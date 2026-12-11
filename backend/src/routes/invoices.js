import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ValidationError } from '../db/repository.js';
import { buildInvoicePdfBuffer, buildInvoiceWhatsappShare } from '../services/pdfInvoice.js';

const createInvoiceSchema = z.object({
  invoiceType: z.enum(['sale', 'sale_return', 'purchase', 'purchase_return']).default('sale'),
  partyId: z.coerce.number().int().positive().nullable().optional().default(null),
  partyName: z.string().trim().min(2, 'Party name is required').max(160),
  partyPhone: z.string().trim().max(25).optional().default(''),
  partyGstin: z.string().trim().max(25).optional().default(''),
  partyCity: z.string().trim().max(120).optional().default(''),
  dueDate: z.string().trim().optional().default(''),
  allowCreditOverride: z.boolean().optional().default(false),
  notes: z.string().trim().max(500).optional().default(''),
  idempotencyKey: z.string().trim().max(80).optional().default(''),
  items: z
    .array(
      z.object({
        lotId: z.coerce.number().int().positive(),
        bags: z.coerce.number().positive('Bags must be greater than 0').max(1000000),
        ratePerBag: z.coerce.number().min(0).max(10000000)
      })
    )
    .min(1, 'At least one invoice item is required')
    .max(50)
});

export function createInvoicesRouter({ phase2Repo, publicRepo, config }) {
  const router = Router();
  const auth = requireAuth(config);

  router.get('/', auth, async (req, res, next) => {
    try {
      const items = await phase2Repo.listInvoices({
        search: String(req.query.search || ''),
        limit: Number(req.query.limit || 50)
      });
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    auth,
    requireRole('owner', 'manager', 'billing_staff'),
    async (req, res, next) => {
      try {
        const parsed = createInvoiceSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues[0]?.message || 'Invalid invoice payload.');
        }

        const invoice = await phase2Repo.createInvoice(
          parsed.data,
          req.user,
          String(req.ip || '').slice(0, 64)
        );
        res.status(201).json({ invoice });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/:id', auth, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Invalid invoice ID.');
      }
      const invoice = await phase2Repo.getInvoiceById(id);
      res.json({ invoice });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/pdf', auth, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Invalid invoice ID.');
      }
      const [invoice, publicInfo] = await Promise.all([
        phase2Repo.getInvoiceById(id),
        publicRepo.getPublicInfo()
      ]);
      const pdfBuffer = await buildInvoicePdfBuffer({ invoice, publicInfo });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${invoice.invoice_number}.pdf"`
      );
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/whatsapp', auth, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Invalid invoice ID.');
      }
      const [invoice, publicInfo] = await Promise.all([
        phase2Repo.getInvoiceById(id),
        publicRepo.getPublicInfo()
      ]);
      const share = buildInvoiceWhatsappShare({
        invoice,
        business: publicInfo?.business
      });
      res.json(share);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
