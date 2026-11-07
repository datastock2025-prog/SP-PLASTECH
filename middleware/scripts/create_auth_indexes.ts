import { pool } from '../src/database.js';

async function main() {
  const client = await pool.connect();
  try {
    await client.query('CREATE INDEX IF NOT EXISTS idx_users_lower_username ON "user" (lower(username));');
    await client.query('CREATE INDEX IF NOT EXISTS idx_users_lower_email ON "user" (lower(email));');
    await client.query('CREATE INDEX IF NOT EXISTS idx_session_token ON "session" (token);');
    await client.query('CREATE INDEX IF NOT EXISTS idx_session_user_token ON "session" ("userId", token);');
    console.log('Authentication functional indexes successfully created or verified.');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Error creating indexes:', err.message);
  process.exit(1);
});
