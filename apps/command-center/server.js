import { createApp } from './server/app.js';
import { migrate } from './server/migrate.js';
import { config } from './server/config.js';

// Hostinger loads this file with require(), so nothing it imports may use top-level await.
migrate()
  .then(() => createApp().listen(config.port, () => console.log(`Command Center listening on ${config.port}`)))
  .catch((e) => { console.error('Startup failed:', e); process.exit(1); });
