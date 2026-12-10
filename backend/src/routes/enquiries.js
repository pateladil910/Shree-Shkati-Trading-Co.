import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ValidationError } from '../db/repository.js';

const statusSchema = z.object({
  status: z.enum(['new', 'contacted', 'quoted', 'closed'])
});

export function createEnquiriesAdminRouter({ phase2Repo, config }) {
  const router = Router();
  const auth = requireAuth(config);

  router.get('/', auth, async (req, res, next) => {
    try {
      const items = await phase2Repo.listEnquiries({
        status: String(req.query.status || 'all')
      });
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/:id/status',
    auth,
    requireRole('owner', 'manager', 'billing_staff'),
    async (req, res, next) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          throw new ValidationError('Invalid enquiry ID.');
        }
        const parsed = statusSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError('Invalid status value.');
        }
        const updated = await phase2Repo.updateEnquiryStatus(
          id,
          parsed.data.status,
          req.user,
          String(req.ip || '').slice(0, 64)
        );
        res.json({ enquiry: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
