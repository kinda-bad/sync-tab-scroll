import { loadConfig } from './config.js';
import { createServer } from './server.js';

const config = loadConfig();
await createServer(config);
console.log(`server listening on port ${config.port}`);
