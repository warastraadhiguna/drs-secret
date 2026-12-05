// Migrasi INKREMENTAL, AMAN di database berisi data — cuma ADD COLUMN kalau
// belum ada + isi awal kolom refund utk retur lama. Idempotent.
//
// Fitur: retur atas invoice yang belum lunas mengurangi piutang.
//  - sales.returned_amount / sales.return_credit
//  - sales_returns.receivable_credit / sales_returns.refund_amount
// Retur lama (sebelum fitur ini) SELALU refund tunai/transfer penuh, jadi
// refund_amount diisi = grand_total, dan sales.returned_amount = jumlah
// retur lamanya (return_credit tetap 0) — HANYA saat kolom baru ditambahkan.
//
// Usage: node src/db/add-return-credit.js
require('dotenv').config();
const pool = require('../config/db');

async function hasColumn(conn, table, column) {
  const [[row]] = await conn.query(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return Number(row.n) > 0;
}

async function run() {
  const conn = await pool.getConnection();
  try {
    if (!(await hasColumn(conn, 'sales', 'returned_amount'))) {
      await conn.query(`ALTER TABLE sales ADD COLUMN returned_amount INT NOT NULL DEFAULT 0 AFTER amount_paid`);
      await conn.query(
        `UPDATE sales s JOIN (SELECT sale_id, SUM(grand_total) AS total FROM sales_returns GROUP BY sale_id) r
           ON r.sale_id = s.id SET s.returned_amount = r.total`
      );
      console.log('sales.returned_amount: ditambahkan (diisi dari retur lama)');
    } else console.log('sales.returned_amount: sudah ada');
    if (!(await hasColumn(conn, 'sales', 'return_credit'))) {
      await conn.query(`ALTER TABLE sales ADD COLUMN return_credit INT NOT NULL DEFAULT 0 AFTER returned_amount`);
      console.log('sales.return_credit: ditambahkan');
    } else console.log('sales.return_credit: sudah ada');
    if (!(await hasColumn(conn, 'sales_returns', 'receivable_credit'))) {
      await conn.query(`ALTER TABLE sales_returns ADD COLUMN receivable_credit INT NOT NULL DEFAULT 0 AFTER grand_total`);
      console.log('sales_returns.receivable_credit: ditambahkan');
    } else console.log('sales_returns.receivable_credit: sudah ada');
    if (!(await hasColumn(conn, 'sales_returns', 'refund_amount'))) {
      await conn.query(`ALTER TABLE sales_returns ADD COLUMN refund_amount INT NOT NULL DEFAULT 0 AFTER receivable_credit`);
      await conn.query(`UPDATE sales_returns SET refund_amount = grand_total`);
      console.log('sales_returns.refund_amount: ditambahkan (retur lama = refund penuh)');
    } else console.log('sales_returns.refund_amount: sudah ada');
    console.log('\nSelesai — tidak ada data lain yang tersentuh/terhapus.');
  } finally {
    conn.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error('Migrasi gagal:', err);
  process.exit(1);
});
