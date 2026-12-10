import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ValidationError } from '../db/repository.js';

const createLotSchema = z.object({
  productId: z.coerce.number().int().positive(),
  lotNumber: z.string().trim().min(1, 'Lot number is required').max(80),
  riceMill: z.string().trim().min(2, 'Rice mill name is required').max(160),
  variety: z.string().trim().max(120).optional().default(''),
  grade: z.string().trim().max(120).optional().default(''),
  brand: z.string().trim().max(120).optional().default('RETINA RICE'),
  bagSizeKg: z.coerce
    .number()
    .refine((v) => [25, 26, 30, 50].includes(v), 'Bag size must be 25, 26, 30, or 50 kg'),
  openingBags: z.coerce.number().min(0).max(1000000).optional().default(0),
  unitCostPerBag: z.coerce.number().min(0).max(1000000).optional().default(0),
  gstSettingId: z.coerce.number().int().positive().nullable().optional().default(null)
});

const stockTxSchema = z.object({
  txType: z.enum(['purchase', 'sale', 'purchase_return', 'sale_return']),
  lotId: z.coerce.number().int().positive(),
  partyName: z.string().trim().min(2, 'Party / mill name is required').max(160),
  partyPhone: z.string().trim().max(25).optional().default(''),
  bags: z.coerce.number().positive('Bags must be greater than 0').max(1000000),
  unitPricePerBag: z.coerce.number().min(0).max(1000000).optional().default(0),
  notes: z.string().trim().max(500).optional().default(''),
  idempotencyKey: z.string().trim().max(80).optional().default('')
});

export function createStockRouter({ phase2Repo, config }) {
  const router = Router();
  const auth = requireAuth(config);

  router.get('/lots', auth, async (req, res, next) => {
    try {
      const items = await phase2Repo.listStockLots({
        category: String(req.query.category || 'all'),
        search: String(req.query.search || '')
      });
      res.json({ items, total: items.length });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/lots',
    auth,
    requireRole('owner', 'manager', 'storekeeper'),
    async (req, res, next) => {
      try {
        const parsed = createLotSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues[0]?.message || 'Invalid stock lot data.');
        }

        const lot = await phase2Repo.createStockLot(
          parsed.data,
          req.user,
          String(req.ip || '').slice(0, 64)
        );
        res.status(201).json({ lot });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/transactions', auth, async (req, res, next) => {
    try {
      const items = await phase2Repo.listStockTransactions({
        limit: Number(req.query.limit || 50)
      });
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/transactions',
    auth,
    requireRole('owner', 'manager', 'storekeeper', 'billing_staff'),
    async (req, res, next) => {
      try {
        const parsed = stockTxSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(
            parsed.error.issues[0]?.message || 'Invalid stock transaction data.'
          );
        }

        const result = await phase2Repo.recordStockTransaction(
          parsed.data,
          req.user,
          String(req.ip || '').slice(0, 64)
        );
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
