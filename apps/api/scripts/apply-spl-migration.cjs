// One-off: apply the supplier_price_lists migration and record it in dbmate's
// schema_migrations table. Needed because earlier pending migrations require a
// superuser role that the app_user does not have.
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const VERSION = '20261112000000';
const FILE = path.join(__dirname, '..', '..', 'db', 'migrations', `${VERSION}_supplier_price_lists.sql`);

(async () => {
  const pool = new Pool({ connectionString: 'postgresql://erp:erp_local_only@localhost:5432/sp_plastech' });
  const raw = fs.readFileSync(FILE, 'utf8');
  const up = raw.split('-- migrate:down')[0].replace('-- migrate:up', '').trim();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(up);
    await client.query('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [VERSION]);
    await client.query('COMMIT');
    console.log('applied', VERSION);
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('FAILED:', e.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
})();
