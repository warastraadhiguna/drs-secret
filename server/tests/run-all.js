// Menjalankan semua uji end-to-end, masing-masing di database BERSIH.
// SELALU memakai database terpisah (default pos_drs_test) — database kerja
// (pos_drs) tidak pernah disentuh. Ditolak di produksi.
//
// Usage:  npm test                 (semua uji)
//         npm test -- orders       (hanya file yang namanya memuat "orders")
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '../.env') });

if (process.env.NODE_ENV === 'production') {
  console.error('npm test DITOLAK di produksi — uji ini mereset database.');
  process.exit(1);
}
const TEST_DB = process.env.TEST_DB_NAME || 'pos_drs_test';
if (!/_test$/.test(TEST_DB)) {
  console.error(`TEST_DB_NAME harus berakhiran _test (sekarang: ${TEST_DB}) — pengaman supaya tidak mereset database kerja.`);
  process.exit(1);
}

const env = { ...process.env, DB_NAME: TEST_DB, MIGRATE_FORCE: '1' };
const root = path.join(__dirname, '..');
const filter = process.argv[2] || '';
const suites = fs.readdirSync(__dirname).filter((f) => /^test-.*\.js$/.test(f) && f.includes(filter)).sort();

function run(args, quiet) {
  return spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit' });
}

let failed = 0;
for (const suite of suites) {
  console.log(`\n===== ${suite} (DB ${TEST_DB}) =====`);
  for (const step of ['src/db/migrate.js', 'src/db/seed.js']) {
    const r = run([step], true);
    if (r.status !== 0) {
      console.error(`Reset DB gagal di ${step}:\n${r.stdout}\n${r.stderr}`);
      process.exit(1);
    }
  }
  const r = run([path.join(__dirname, suite)], false);
  if (r.status !== 0) failed++;
}
console.log(`\n${suites.length - failed}/${suites.length} paket uji lolos.`);
process.exit(failed ? 1 : 0);
