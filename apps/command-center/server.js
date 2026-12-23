import { createApp } from './server/app.js';
import { migrate } from './server/migrate.js';
import { config } from './server/config.js';

await migrate();
createApp().listen(config.port, () => console.log(`Command Center listening on ${config.port}`));
