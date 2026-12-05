// Migrasi INKREMENTAL, AMAN di database berisi data — cuma ADD COLUMN kalau
// belum ada. Idempotent.
//
// Fitur: stok minimum per produk — kolom products.min_stock (base unit,
// NULL = tidak dipantau). Produk lama otomatis NULL (tidak berubah perilaku).
//
// Usage: node src/db/add-min-stock.js
require('dotenv').config();
const pool = require('../config/db');

async function run() {
  const conn = await pool.getConnection();
  try {
    const [[row]] = await conn.query(
      `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'min_stock'`
    );
    if (Number(row.n) > 0) {
      console.log('products.min_stock: sudah ada');
    } else {
      await conn.query(`ALTER TABLE products ADD COLUMN min_stock DECIMAL(18,4) NULL AFTER is_service`);
      console.log('products.min_stock: ditambahkan');
    }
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
