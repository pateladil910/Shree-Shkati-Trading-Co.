import { Router } from 'express';

export function createHealthRouter({ repository, aiServiceUrl }) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const dbStatus = { ok: false, latencyMs: null };
    const aiStatus = { ok: false };

    try {
      const dbResult = await repository.checkHealth();
      dbStatus.ok = Boolean(dbResult.ok);
      dbStatus.latencyMs = dbResult.latencyMs ?? null;
    } catch (err) {
      dbStatus.error = err.message;
    }

    try {
      const aiRes = await fetch(`${aiServiceUrl}/health`, {
        signal: AbortSignal.timeout(2500)
      });
      aiStatus.ok = aiRes.ok;
    } catch (err) {
      aiStatus.error = err.message;
    }

    const healthy = dbStatus.ok;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      service: 'retina-rice-backend',
      timestamp: new Date().toISOString(),
      dependencies: {
        database: dbStatus,
        ai: aiStatus
      }
    });
  });

  return router;
}
