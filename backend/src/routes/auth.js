import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { requireAuth, requireRole, signAuthToken } from '../middleware/auth.js';
import { ValidationError } from '../db/repository.js';

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'RATE_LIMITED',
    message: 'Too many login attempts. Please wait 15 minutes and try again.'
  }
});

const loginSchema = z.object({
  username: z.string().trim().min(2).max(80),
  password: z.string().min(4).max(128)
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(4).max(128),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128)
});

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(80)
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Username may contain letters, numbers, underscores, dots, and hyphens'),
  fullName: z.string().trim().min(2).max(150),
  role: z.enum(['owner', 'manager', 'billing_staff', 'storekeeper']),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128)
});

export function createAuthRouter({ phase2Repo, config }) {
  const router = Router();
  const auth = requireAuth(config);

  router.post('/login', loginLimiter, async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Enter both username and password.', parsed.error.issues);
      }

      const user = await phase2Repo.findUserByUsername(parsed.data.username);
      if (!user || !user.is_active) {
        return res.status(401).json({
          error: 'INVALID_CREDENTIALS',
          message: 'Invalid username or password.'
        });
      }

      const ok = await bcrypt.compare(parsed.data.password, user.password_hash);
      if (!ok) {
        return res.status(401).json({
          error: 'INVALID_CREDENTIALS',
          message: 'Invalid username or password.'
        });
      }

      await phase2Repo.recordLogin(user, String(req.ip || '').slice(0, 64));
      const token = signAuthToken(user, config);

      return res.json({
        token,
        user: {
          id: user.id,
          username: user.username,
          fullName: user.full_name,
          role: user.role,
          mustChangePassword: Boolean(user.must_change_password)
        }
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', auth, async (req, res, next) => {
    try {
      const user = await phase2Repo.findUserById(req.user.id);
      if (!user) {
        return res.status(401).json({ error: 'UNAUTHORIZED', message: 'User not found.' });
      }
      return res.json({
        user: {
          id: user.id,
          username: user.username,
          fullName: user.full_name,
          role: user.role,
          mustChangePassword: Boolean(user.must_change_password)
        }
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/change-password', auth, async (req, res, next) => {
    try {
      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || 'Invalid password input.');
      }

      const user = await phase2Repo.findUserByUsername(req.user.username);
      const ok = user && (await bcrypt.compare(parsed.data.currentPassword, user.password_hash));
      if (!ok) {
        return res.status(400).json({
          error: 'INVALID_CURRENT_PASSWORD',
          message: 'Current password is incorrect.'
        });
      }

      const newHash = await bcrypt.hash(parsed.data.newPassword, 12);
      await phase2Repo.changePassword(user.id, newHash, req.user, String(req.ip || '').slice(0, 64));
      return res.json({ message: 'Password updated successfully.' });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/users', auth, requireRole('owner'), async (_req, res, next) => {
    try {
      const items = await phase2Repo.listUsers();
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.post('/users', auth, requireRole('owner'), async (req, res, next) => {
    try {
      const parsed = createUserSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message || 'Invalid user details.');
      }

      const passwordHash = await bcrypt.hash(parsed.data.password, 12);
      const created = await phase2Repo.createUser(
        {
          username: parsed.data.username,
          fullName: parsed.data.fullName,
          role: parsed.data.role,
          passwordHash
        },
        req.user,
        String(req.ip || '').slice(0, 64)
      );

      res.status(201).json({ user: created });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
