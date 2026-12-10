import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ValidationError } from '../db/repository.js';

const updateGstSchema = z.object({
  hsnCode: z.string().trim().min(2).max(20),
  gstRatePercent: z.coerce.number().min(0).max(28),
  caConfirmed: z.boolean().optional().default(false),
  notes: z.string().trim().max(400).optional().default('')
});

export function createSettingsRouter({ phase2Repo, config }) {
  const router = Router();
  const auth = requireAuth(config);

  router.get('/gst', auth, async (_req, res, next) => {
    try {
      const items = await phase2Repo.listGstSettings();
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.put('/gst/:id', auth, requireRole('owner', 'manager'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Invalid GST setting ID.');
      }

      const parsed = updateGstSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || 'Invalid GST setting data.');
      }

      const updated = await phase2Repo.updateGstSetting(
        id,
        parsed.data,
        req.user,
        String(req.ip || '').slice(0, 64)
      );
      res.json({ setting: updated });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
