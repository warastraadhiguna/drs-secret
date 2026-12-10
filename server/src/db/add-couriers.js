// Migrasi INKREMENTAL, AMAN di database berisi data — CREATE TABLE IF NOT
// EXISTS + ADD COLUMN kalau belum ada. Idempotent.
//
// Fitur: NAMA KURIR toko (mis. "Sukiman"). Cara kirim "Kurir" sekarang bisa
// menyebut kurir yang mana, supaya kiriman & ongkir per kurir bisa dicek.
//  - couriers          : daftar kurir (nama, no. HP, nonaktif — tanpa hapus)
//  - sales.courier_id  : kurir pengantar invoice (NULL = bukan kurir toko)
//
// Usage: node src/db/add-couriers.js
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
    await conn.query(`
      CREATE TABLE IF NOT EXISTS couriers (
        id          CHAR(36)     NOT NULL PRIMARY KEY,
        name        VARCHAR(100) NOT NULL UNIQUE,
        phone       VARCHAR(30)  NULL,
        is_active   TINYINT(1)   NOT NULL DEFAULT 1,
        created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB`);
    console.log('couriers: ok');

    if (!(await hasColumn(conn, 'sales', 'courier_id'))) {
      await conn.query(`ALTER TABLE sales
        ADD COLUMN courier_id CHAR(36) NULL AFTER shipping_method,
        ADD CONSTRAINT fk_sales_courier FOREIGN KEY (courier_id) REFERENCES couriers(id),
        ADD INDEX idx_sales_courier (courier_id)`);
      console.log('sales.courier_id: ditambahkan');
    } else console.log('sales.courier_id: sudah ada');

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
