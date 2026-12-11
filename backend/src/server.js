import { loadConfig } from './config/env.js';
import { createPool } from './db/pool.js';
import { createPostgresRepository } from './db/repository.js';
import { createPhase2PostgresRepository } from './db/phase2Repository.js';
import { createPhase3PostgresRepository } from './db/phase3Repository.js';
import { createApp } from './app.js';

const config = loadConfig();
const pool = createPool(config);
const repository = createPostgresRepository(pool, config);
const phase2Repo = createPhase2PostgresRepository(pool, config);
const phase3Repo = createPhase3PostgresRepository(pool);
const app = createApp({ repository, phase2Repo, phase3Repo, config });

async function start() {
  try {
    await phase2Repo.bootstrapOwnerUsersIfEmpty();
  } catch (err) {
    console.warn('[startup] Owner bootstrap skipped:', err.message);
  }

  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`[retina-rice-backend] Listening on port ${config.port} (${config.nodeEnv})`);
  });

  async function shutdown(signal) {
    console.log(`[retina-rice-backend] Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      try {
        await pool.end();
      } catch (err) {
        console.error('[retina-rice-backend] Error closing DB pool:', err.message);
      }
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start();
