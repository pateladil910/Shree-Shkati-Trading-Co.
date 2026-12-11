import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { publicApiLimiter } from './middleware/rateLimiter.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createHealthRouter } from './routes/health.js';
import { createPublicRouter } from './routes/public.js';
import { createChatRouter } from './routes/chat.js';
import { createAuthRouter } from './routes/auth.js';
import { createSettingsRouter } from './routes/settings.js';
import { createStockRouter } from './routes/stock.js';
import { createInvoicesRouter } from './routes/invoices.js';
import { createEnquiriesAdminRouter } from './routes/enquiries.js';
import { createMoneyRouter } from './routes/money.js';

export function createApp({ repository, phase2Repo = null, phase3Repo = null, config, fetchImpl = fetch }) {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization']
    })
  );
  app.use(express.json({ limit: '128kb' }));
  app.use('/api', publicApiLimiter);

  app.use(
    '/api/health',
    createHealthRouter({
      repository,
      aiServiceUrl: config.aiServiceUrl
    })
  );
  app.use('/api/public', createPublicRouter({ repository }));
  app.use(
    '/api/chat',
    createChatRouter({
      repository,
      aiServiceUrl: config.aiServiceUrl,
      fetchImpl
    })
  );

  if (phase2Repo) {
    app.use('/api/auth', createAuthRouter({ phase2Repo, config }));
    app.use('/api/settings', createSettingsRouter({ phase2Repo, config }));
    app.use('/api/stock', createStockRouter({ phase2Repo, config }));
    app.use(
      '/api/invoices',
      createInvoicesRouter({ phase2Repo, publicRepo: repository, config })
    );
    app.use('/api/enquiries', createEnquiriesAdminRouter({ phase2Repo, config }));
  }

  if (phase3Repo) {
    app.use('/api/money', createMoneyRouter({ phase3Repo, publicRepo: repository, config }));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
