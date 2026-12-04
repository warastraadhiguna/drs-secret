// Helper bersama utk uji end-to-end. Dimuat PALING AWAL oleh tiap file uji.
const path = require('path');

const ROOT = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env') });

// Pengaman: uji membuat & menghapus data — hanya boleh di database *_test
// (diset otomatis oleh tests/run-all.js). Menjalankan file uji langsung
// tanpa runner akan ditolak di sini, bukan diam-diam mengotori pos_drs.
if (!/_test$/.test(process.env.DB_NAME || '')) {
  console.error(`Uji hanya boleh di database *_test (DB_NAME sekarang: ${process.env.DB_NAME}). Jalankan lewat: npm test`);
  process.exit(1);
}

const req = (name) => require(path.join(ROOT, 'src', name));
const pool = req('config/db');

let failures = 0;
function check(label, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
}
async function expectError(label, fn, code) {
  try {
    await fn();
    check(label, false, 'tidak error');
  } catch (e) {
    check(label, e.code === code, `${e.code}: ${e.message}`);
  }
}
async function step(label, fn) {
  try {
    const r = await fn();
    console.log(`OK   ${label}`);
    return r;
  } catch (e) {
    failures++;
    console.log(`FAIL ${label} — ${e.code || ''} ${e.message}`);
    return null;
  }
}

// Saldo bersih (debit - kredit) per kode akun dari seluruh jurnal.
async function trial() {
  const [rows] = await pool.query(
    `SELECT a.code, SUM(l.debit) - SUM(l.credit) AS bal FROM journal_entry_lines l
     JOIN accounts a ON a.id = l.account_id GROUP BY a.code`
  );
  const out = {};
  for (const r of rows) out[r.code] = Number(r.bal);
  return out;
}

async function stockOf(productId) {
  const [[r]] = await pool.query(`SELECT qty_base FROM stock_balances WHERE product_id = ?`, [productId]);
  return r ? Number(r.qty_base) : 0;
}

function dateStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function base() {
  const [[admin]] = await pool.query(`SELECT u.id, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.username = 'admin'`);
  const [[admin2]] = await pool.query(`SELECT u.id, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.username = 'admin2'`);
  const [[pcs]] = await pool.query(`SELECT id FROM units WHERE name = 'pcs'`);
  const [[level]] = await pool.query(`SELECT id FROM price_levels ORDER BY name LIMIT 1`);
  const [[bca]] = await pool.query(`SELECT id FROM payment_methods WHERE name = 'Transfer BCA'`);
  const warehouseId = await req('services/WarehouseService').getDefaultWarehouseId();
  return { admin, admin2, pcs, level, bca, warehouseId };
}

// Stok awal tanpa jurnal (cukup utk uji stok/HPP).
async function stockIn(warehouseId, productId, qtyBase, cost) {
  const { applyStockMovement } = req('services/StockMovementService');
  const conn = await pool.getConnection();
  try {
    await applyStockMovement(conn, { warehouseId, productId, movementType: 'opening_balance', qtyInBase: qtyBase, costPerBaseUnit: cost });
  } finally {
    conn.release();
  }
}

// Bungkus badan uji: cetak ringkasan, tutup pool, exit code sesuai hasil.
function runSuite(fn) {
  fn()
    .then(async () => {
      console.log(failures ? `\n${failures} GAGAL` : '\nSemua lolos');
      await pool.end();
      process.exit(failures ? 1 : 0);
    })
    .catch(async (e) => {
      console.error(e);
      await pool.end();
      process.exit(1);
    });
}

module.exports = { req, pool, check, expectError, step, trial, stockOf, dateStr, base, stockIn, runSuite };
