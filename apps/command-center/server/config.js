const env = process.env;
const production = env.NODE_ENV === 'production';

export const config = {
  production,
  port: Number(env.PORT) || 3000,
  origin: (env.APP_ORIGIN || '').replace(/\/$/, ''),
  db: {
    host: env.DB_HOST || '127.0.0.1',
    port: Number(env.DB_PORT) || 3306,
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD
  },
  timeZone: env.BUSINESS_TIME_ZONE || 'America/New_York',
  setupToken: env.SETUP_TOKEN || '',
  hubspot: {
    // The override exists for automated tests and is ignored in production.
    baseUrl: (!production && env.HUBSPOT_BASE_URL) || 'https://api.hubapi.com',
    token: env.HUBSPOT_ACCESS_TOKEN || '',
    portalId: env.HUBSPOT_PORTAL_ID || '247477120',
    pipelineId: env.HUBSPOT_PIPELINE_ID || '',
    stageId: env.HUBSPOT_INTAKE_STAGE_ID || ''
  }
};

if (production) {
  const missing = ['APP_ORIGIN', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'].filter((k) => !env[k]);
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  if (!config.origin.startsWith('https://')) throw new Error('APP_ORIGIN must start with https://');
}

// Today's date where the business operates, so "due today" is not "overdue" in the evening.
export const businessDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
