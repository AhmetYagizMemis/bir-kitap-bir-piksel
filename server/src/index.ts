import { createApp } from './app.ts';
import { loadEnv, validateProductionReadiness } from './config/env.ts';
import { openDatabase } from './database/db.ts';

const env = loadEnv();
const { warnings } = validateProductionReadiness(env);

for (const warning of warnings) {
  console.warn(`[bir-kitap-bir-piksel][WARN] ${warning}`);
}

const db = openDatabase(env.DATABASE_PATH);
const app = createApp({ db, env });

const server = app.listen(env.PORT, () => {
  console.log(
    JSON.stringify({
      level: 'info',
      event: 'server_started',
      port: env.PORT,
      nodeEnv: env.NODE_ENV,
      serveFrontendDist: env.SERVE_FRONTEND_DIST,
    })
  );
});

function shutdown(): void {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
