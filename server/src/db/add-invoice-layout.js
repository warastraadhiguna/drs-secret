// Migrasi INKREMENTAL, AMAN di database berisi data — cuma ADD COLUMN kalau
// belum ada. Idempotent.
//
// Fitur: invoice mengikuti format nota lama toko.
//  - store_settings.invoice_place     : kota di baris tanggal ("Semarang, 16 ...")
//  - store_settings.invoice_signature : gambar tanda tangan (data URL)
//  - sale_items.normal_price          : harga normal per satuan saat invoice
//    dibuat, utk baris BONUS & ISI PAKET (kolom Harga di nota: barang FREE
//    tetap menunjukkan harganya, paket menunjukkan harga normal isinya).
//    NULL utk baris lama / barang biasa.
//
// Usage: node src/db/add-invoice-layout.js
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
    if (!(await hasColumn(conn, 'store_settings', 'invoice_place'))) {
      await conn.query(`ALTER TABLE store_settings ADD COLUMN invoice_place VARCHAR(60) NULL AFTER invoice_footer_note`);
      // Toko ini di Semarang — isi awal supaya invoice langsung sesuai nota lama.
      await conn.query(`UPDATE store_settings SET invoice_place = 'Semarang' WHERE invoice_place IS NULL`);
      console.log('store_settings.invoice_place: ditambahkan (diisi "Semarang")');
    } else console.log('store_settings.invoice_place: sudah ada');
    if (!(await hasColumn(conn, 'store_settings', 'invoice_signature'))) {
      await conn.query(`ALTER TABLE store_settings ADD COLUMN invoice_signature MEDIUMTEXT NULL AFTER invoice_logo`);
      console.log('store_settings.invoice_signature: ditambahkan');
    } else console.log('store_settings.invoice_signature: sudah ada');
    if (!(await hasColumn(conn, 'sale_items', 'normal_price'))) {
      await conn.query(`ALTER TABLE sale_items ADD COLUMN normal_price INT NULL AFTER selling_price`);
      console.log('sale_items.normal_price: ditambahkan');
    } else console.log('sale_items.normal_price: sudah ada');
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
