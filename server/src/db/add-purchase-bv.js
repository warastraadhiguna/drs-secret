// Migrasi INKREMENTAL, AMAN di database berisi data — CREATE TABLE IF NOT
// EXISTS + ADD COLUMN kalau belum ada. Idempotent.
//
// Fitur: BV PEMBELIAN per nama member. Belanja ke BWL pusat dilakukan atas
// nama salah satu member milik owner (sementara 3 nama) — BV-nya masuk ke
// nama itu & dipakai mengejar target poin. Jadi tiap nota pembelian dicatat
// "atas nama" siapa, dan BV-nya disnapshot.
//  - bv_members                  : daftar nama member (+ kode, target BV/bulan)
//  - purchases.bv_member_id      : atas nama siapa (NULL = tidak dihitung BV)
//  - purchases.bv_total          : total BV nota
//  - purchase_items.bv_points    : BV baris (total, bukan per satuan)
//  - purchase_drafts.bv_member_id: ikut tersimpan di draft
//
// Usage: node src/db/add-purchase-bv.js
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
      CREATE TABLE IF NOT EXISTS bv_members (
        id              CHAR(36)      NOT NULL PRIMARY KEY,
        name            VARCHAR(100)  NOT NULL UNIQUE,
        member_code     VARCHAR(50)   NULL,
        monthly_target  DECIMAL(12,2) NULL,
        is_active       TINYINT(1)    NOT NULL DEFAULT 1,
        created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB`);
    console.log('bv_members: ok');

    if (!(await hasColumn(conn, 'purchases', 'bv_member_id'))) {
      await conn.query(`ALTER TABLE purchases
        ADD COLUMN bv_member_id CHAR(36) NULL AFTER notes,
        ADD COLUMN bv_total DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER bv_member_id,
        ADD CONSTRAINT fk_purchases_bv_member FOREIGN KEY (bv_member_id) REFERENCES bv_members(id),
        ADD INDEX idx_purchases_bv_member (bv_member_id)`);
      console.log('purchases.bv_member_id/bv_total: ditambahkan');
    } else console.log('purchases.bv_member_id: sudah ada');

    if (!(await hasColumn(conn, 'purchase_items', 'bv_points'))) {
      await conn.query(`ALTER TABLE purchase_items ADD COLUMN bv_points DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER subtotal`);
      console.log('purchase_items.bv_points: ditambahkan');
    } else console.log('purchase_items.bv_points: sudah ada');

    if (!(await hasColumn(conn, 'purchase_drafts', 'bv_member_id'))) {
      await conn.query(`ALTER TABLE purchase_drafts ADD COLUMN bv_member_id CHAR(36) NULL AFTER notes`);
      console.log('purchase_drafts.bv_member_id: ditambahkan');
    } else console.log('purchase_drafts.bv_member_id: sudah ada');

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
