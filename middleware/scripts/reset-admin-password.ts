import { pool } from '../src/database.js';
import { hashPassword, verifyPassword } from '../src/core/hash.js';

async function main() {
  const newHash = await hashPassword('Plas!Tech#Boot91');
  const res = await pool.query(
    'UPDATE "account" SET password = $1 WHERE "providerId" = \'credential\' RETURNING id, "userId"',
    [newHash]
  );
  console.log('Updated accounts:', res.rows);
  const ok = await verifyPassword({ hash: newHash, password: 'Plas!Tech#Boot91' });
  console.log('Verified match:', ok);
  await pool.end();
}

main().catch(console.error);
