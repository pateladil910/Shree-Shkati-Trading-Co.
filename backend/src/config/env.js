import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

/**
 * Load runtime configuration strictly from environment variables.
 * Never store credentials or secrets directly in source code.
 */
export function loadConfig(overrides = {}) {
  const port = Number(overrides.port ?? process.env.PORT ?? 4000);
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const databaseUrl =
    overrides.databaseUrl ??
    process.env.DATABASE_URL ??
    'postgresql://retina_user:retina_dev_pass@localhost:5432/retina_rice';

  const aiServiceUrl = (
    overrides.aiServiceUrl ??
    process.env.AI_SERVICE_URL ??
    'http://localhost:8000'
  ).replace(/\/+$/, '');

  const rawCors = overrides.corsOrigin ?? process.env.CORS_ORIGIN ?? '*';
  const corsOrigins =
    rawCors === '*'
      ? '*'
      : rawCors
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);

  // In production, JWT_SECRET must be provided via environment variables.
  const envJwtSecret = overrides.jwtSecret ?? process.env.JWT_SECRET ?? '';
  if (nodeEnv === 'production' && !envJwtSecret && !overrides.allowEphemeralJwt) {
    console.warn(
      '[config] JWT_SECRET is not set; generating an ephemeral secret for this process. Set JWT_SECRET in .env!'
    );
  }
  const jwtSecret = envJwtSecret || crypto.randomBytes(32).toString('hex');

  return {
    port,
    nodeEnv,
    databaseUrl,
    pgPoolMax: Number(overrides.pgPoolMax ?? process.env.PG_POOL_MAX ?? 20),
    aiServiceUrl,
    corsOrigins,
    jwtSecret,
    jwtExpiresIn: overrides.jwtExpiresIn ?? process.env.JWT_EXPIRES_IN ?? '12h',
    bootstrapOwnerPassword:
      overrides.bootstrapOwnerPassword ?? process.env.BOOTSTRAP_OWNER_PASSWORD ?? '',
    businessOverrides: {
      whatsapp_number: process.env.BUSINESS_WHATSAPP_NUMBER || '',
      contact_phone: process.env.BUSINESS_PHONE || '',
      contact_email: process.env.BUSINESS_EMAIL || '',
      address_en: process.env.BUSINESS_ADDRESS_EN || '',
      address_gu: process.env.BUSINESS_ADDRESS_GU || '',
      gst_number: process.env.BUSINESS_GST_NUMBER || '',
      business_hours_en: process.env.BUSINESS_HOURS_EN || '',
      business_hours_gu: process.env.BUSINESS_HOURS_GU || ''
    }
  };
}
