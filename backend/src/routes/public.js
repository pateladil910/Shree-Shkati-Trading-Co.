import { Router } from 'express';
import { z } from 'zod';
import { enquiryLimiter } from '../middleware/rateLimiter.js';
import { ValidationError } from '../db/repository.js';

const enquirySchema = z.object({
  customerName: z.string().trim().min(2, 'Name must be at least 2 characters').max(140),
  businessName: z.string().trim().max(180).optional().default(''),
  phone: z
    .string()
    .trim()
    .regex(/^[+\d\s()-]{7,20}$/, 'Enter a valid phone or WhatsApp number'),
  email: z
    .string()
    .trim()
    .email('Enter a valid email address')
    .max(160)
    .optional()
    .or(z.literal(''))
    .default(''),
  city: z.string().trim().min(2, 'City or delivery location is required').max(120),
  productId: z.number().int().positive().nullable().optional().default(null),
  commodityLabel: z.string().trim().min(2, 'Select or enter a product variety').max(160),
  gradeRequested: z.string().trim().max(120).optional().default(''),
  bagSizeKg: z
    .union([z.literal(25), z.literal(26), z.literal(30), z.literal(50), z.null()])
    .optional()
    .default(null),
  quantityValue: z.coerce
    .number()
    .positive('Quantity must be greater than 0')
    .max(1000000, 'Quantity is too large'),
  quantityUnit: z.enum(['bags', 'kg', 'quintals', 'tons']),
  notes: z.string().trim().max(1000).optional().default(''),
  preferredLanguage: z.enum(['en', 'gu']).optional().default('en')
});

const productQuerySchema = z.object({
  category: z.enum(['all', 'rice', 'wheat', 'pulses', 'flour']).optional().default('all'),
  search: z.string().trim().max(100).optional().default('')
});

export function createPublicRouter({ repository }) {
  const router = Router();

  router.get('/info', async (_req, res, next) => {
    try {
      const info = await repository.getPublicInfo();
      res.json(info);
    } catch (err) {
      next(err);
    }
  });

  router.get('/products', async (req, res, next) => {
    try {
      const parsed = productQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new ValidationError('Invalid product filter parameters.', parsed.error.issues);
      }
      const items = await repository.listProducts(parsed.data);
      res.json({ items, total: items.length });
    } catch (err) {
      next(err);
    }
  });

  router.post('/enquiries', enquiryLimiter, async (req, res, next) => {
    try {
      const parsed = enquirySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues[0]?.message || 'Please check the enquiry form fields.',
          parsed.error.issues
        );
      }

      const ipAddress = req.ip || req.headers['x-forwarded-for'] || '';
      const enquiry = await repository.createBulkEnquiry(parsed.data, {
        ipAddress: String(ipAddress).slice(0, 64)
      });

      res.status(201).json({
        message: 'Bulk enquiry submitted successfully.',
        enquiry
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
