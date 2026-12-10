import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { publicApiLimiter } from './middleware/rateLimiter.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createHealthRouter } from './routes/health.js';
import { createPublicRouter } from './routes/public.js';
import { createChatRouter } from './routes/chat.js';

export function createApp({ repository, config, fetchImpl = fetch }) {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins,
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization']
    })
  );
  app.use(express.json({ limit: '64kb' }));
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

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
