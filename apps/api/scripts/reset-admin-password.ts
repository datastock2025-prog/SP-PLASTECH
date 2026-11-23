import { pool } from '../src/database.js';
import { hashPassword, verifyPassword } from '../src/core/hash.js';

// Set the credential account to the DOCUMENTED bootstrap password
// (BOOTSTRAP_ADMIN_PASSWORD in .env = 'Plas!Tech#Boot91') so manual login with
// the documented credential works. The QA spec tries E2E_ADMIN_PASSWORD first,
// then falls back to E2E_BOOTSTRAP_PASSWORD — both resolve to this same value
// when E2E_ADMIN_PASSWORD is unset, so the spec's first attempt succeeds too.
const QA_PASSWORD =
  process.env.E2E_BOOTSTRAP_PASSWORD ??
  process.env.BOOTSTRAP_ADMIN_PASSWORD ??
  'Plas!Tech#Boot91';

async function main() {
  const newHash = await hashPassword(QA_PASSWORD);
  const res = await pool.query(
    'UPDATE "account" SET password = $1 WHERE "providerId" = \'credential\' RETURNING id, "userId"',
    [newHash]
  );
  console.log('Updated accounts:', res.rows);
  const ok = await verifyPassword({ hash: newHash, password: QA_PASSWORD });
  console.log('Verified match:', ok);
  await pool.end();
}

main().catch(console.error);
