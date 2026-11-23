import { buildApp } from './app.js';
import { configure } from './config.js';

// Universal serverless entry (Cloudflare Workers / any fetch-based runtime).
// Re-exports the runtime-agnostic app and pipes platform env bindings into
// middleware config. No provider-specific bindings (Hyperdrive/Neon) required:
// just set DATABASE_URL in the platform environment.
const app = buildApp();

app.use('/api/*', async (c, next) => {
  if (c.env) {
    const env = c.env as Record<string, any>;
    configure({
      databaseUrl: env.DATABASE_URL,
      secret: env.BETTER_AUTH_SECRET,
      baseURL: env.BETTER_AUTH_URL,
      setupToken: env.SETUP_TOKEN,
    });
  }
  await next();
});

export default app;
