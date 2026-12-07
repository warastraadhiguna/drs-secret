// SQL katalog BWL (src/db/data/katalog-bwl-2025-01-01.sql): dijalankan apa
// adanya (seperti `mysql < file` di server), DUA kali (harus aman diulang),
// lalu hasilnya dipakai aplikasi: daftar harga, BV, invoice & bonus per lembar.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { req, check, pool, base, stockIn, runSuite } = require('./_helpers');
const PriceListService = req('services/PriceListService');
const CustomerService = req('services/CustomerService');
const OrderService = req('services/OrderService');
const BundleService = req('services/BundleService');

const SQL_FILE = path.join(__dirname, '../src/db/data/katalog-bwl-2025-01-01.sql');

async function runSqlFile() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME,
    multipleStatements: true,
  });
  try {
    // Mode ketat seperti MariaDB produksi.
    await conn.query(`SET SESSION sql_mode = '${pool.SQL_MODE}'`);
    const [results] = await conn.query(fs.readFileSync(SQL_FILE, 'utf8'));
    const summary = results.find((r) => Array.isArray(r) && r[0] && 'produk_di_katalog' in r[0]);
    return summary ? summary[0] : null;
  } finally {
    await conn.end();
  }
}

runSuite(async () => {
  const first = await runSqlFile();
  check('jalan pertama: 39 produk dibuat', Number(first.produk_di_katalog) === 39 && Number(first.produk_ada_di_database) === 39, JSON.stringify(first));
  const [[counts1]] = await pool.query(`SELECT (SELECT COUNT(*) FROM products) p, (SELECT COUNT(*) FROM product_prices) pr, (SELECT COUNT(*) FROM product_units) pu, (SELECT COUNT(*) FROM product_categories) c`);

  // Ubah harga/BV salah satu produk, jalankan lagi -> kembali ke price list, tanpa duplikat.
  await pool.query(`UPDATE product_prices pp JOIN products p ON p.id = pp.product_id SET pp.price = 1 WHERE p.sku = '#5'`);
  await pool.query(`UPDATE products SET bv_points = 0, name = 'Sunscreen 5 (nama diubah toko)' WHERE sku = '#5'`);
  await runSqlFile();
  const [[counts2]] = await pool.query(`SELECT (SELECT COUNT(*) FROM products) p, (SELECT COUNT(*) FROM product_prices) pr, (SELECT COUNT(*) FROM product_units) pu, (SELECT COUNT(*) FROM product_categories) c`);
  check('jalan kedua: tidak ada duplikat', JSON.stringify(counts1) === JSON.stringify(counts2), `${JSON.stringify(counts1)} vs ${JSON.stringify(counts2)}`);
  const [[s5]] = await pool.query(`SELECT p.name, p.bv_points, pp.price FROM products p JOIN product_prices pp ON pp.product_id = p.id WHERE p.sku = '#5'`);
  check('jalan kedua: harga & BV diperbarui, nama buatan toko dipertahankan', Number(s5.price) === 875000 && Number(s5.bv_points) === 26 && s5.name.includes('diubah toko'));

  const [konsul] = await pool.query(`SELECT p.id, p.is_service, u.name unit, (SELECT COUNT(*) FROM product_prices pp WHERE pp.product_id = p.id) prices
    FROM products p JOIN units u ON u.id = p.base_unit_id WHERE p.sku = 'KONSUL'`);
  check('Konsultasi: 1 produk jasa, satuan kali, tanpa harga', konsul.length === 1 && konsul[0].is_service === 1 && konsul[0].unit === 'kali' && Number(konsul[0].prices) === 0);

  const { admin2: user, level, warehouseId } = await base();
  const pl = await PriceListService.getPriceList({ priceLevelIds: [level.id] });
  check('daftar harga: 6 kategori', pl.categories.map((c) => c.name).join('|') === "Aestier|Avance|DR's Secret|Miraglo|Optrimax|PentaLab", pl.categories.map((c) => c.name).join('|'));
  const all = pl.categories.flatMap((c) => c.products);
  const serum90 = all.find((p) => p.sku === '#9-90');
  check('Refining Serum 9 90ml: Rp1.890.000, BV 60', serum90.units[0].prices[level.id][0].price === '1890000' && serum90.units[0].bvPoints === '60.00');
  const vem = all.find((p) => p.sku === 'VEM');
  const vemBox = vem.units.find((u) => u.unitName === 'box');
  check('VEM: dijual per box Rp788.000, BV box 30 (3 per lembar)', vemBox && vemBox.prices[level.id][0].price === '788000' && vemBox.bvPoints === '30.00');

  // Invoice ala nota 0935: AR Set promo, bonus Total Base & 1 lembar VEM.
  const [[ids]] = await pool.query(`SELECT
      (SELECT id FROM products WHERE sku='A3-AA') aa, (SELECT id FROM products WHERE sku='A3-ESS') ess,
      (SELECT id FROM products WHERE sku='A5') a5, (SELECT id FROM products WHERE sku='VEM') vem,
      (SELECT id FROM products WHERE sku='T2-118') t2, (SELECT id FROM units WHERE name='lembar') lembar,
      (SELECT id FROM units WHERE name='pcs') pcs,
      (SELECT id FROM products WHERE sku='KONSUL') konsul, (SELECT id FROM units WHERE name='kali') kali`);
  for (const pid of [ids.aa, ids.ess, ids.a5, ids.t2]) await stockIn(warehouseId, pid, 10, 300000);
  await stockIn(warehouseId, ids.vem, 100, 40000); // 100 lembar = 10 box
  const arSet = await BundleService.createBundle({ name: "Promo PWP B'Day AR Set", price: 1900000, items: [{ productId: ids.aa, unitId: ids.pcs, quantity: 1 }, { productId: ids.ess, unitId: ids.pcs, quantity: 1 }] });
  const cust = await CustomerService.createCustomer({ name: 'Mrs. Fong', city: 'Semarang', address: 'Sultan Agung Semarang', userId: user.id });
  const o = await OrderService.createOrder({
    userId: user.id, userRole: user.role, customerId: cust.id,
    items: [
      { productId: ids.konsul, unitId: ids.kali, quantity: 1, isBonus: true },
      { productId: ids.t2, unitId: ids.pcs, quantity: 2, priceLevelId: level.id },
      { bundleId: arSet.id, quantity: 1, priceLevelId: level.id },
      { productId: ids.a5, unitId: ids.pcs, quantity: 1, isBonus: true },
      { productId: ids.vem, unitId: ids.lembar, quantity: 1, isBonus: true },
    ],
  });
  check('invoice: T2 2x925rb + AR Set 1,9jt = 3.750.000', o.totalDue === '3750000', o.totalDue);
  const [[vemStock]] = await pool.query(`SELECT qty_base FROM stock_balances WHERE product_id = ?`, [ids.vem]);
  check('bonus 1 lembar VEM memotong 1 lembar (sisa 99)', Number(vemStock.qty_base) === 99);

  // Harga normal utk tampilan nota: FREE tetap menunjukkan harganya, paket =
  // jumlah harga normal isinya (AR Set: 1.890.000 + 505.000 = 2.395.000).
  const d = await OrderService.getOrderDetail(o.id);
  const a5 = d.items.find((i) => i.productId === ids.a5);
  check('Total Base (FREE): harga normal 685.000', a5.isBonus && a5.normalPrice === '685000', a5.normalPrice);
  const vemRow = d.items.find((i) => i.productId === ids.vem);
  check('VEM 1 lembar (FREE): tanpa harga per lembar -> kosong', vemRow.normalPrice === null);
  const arRows = d.items.filter((i) => i.bundleGroup);
  const normalSum = arRows.reduce((s, i) => s + Number(i.normalPrice) * Number(i.quantity), 0);
  check('AR Set: harga normal isi 2.395.000, harga paket 1.900.000', normalSum === 2395000 && arRows[0].bundlePrice === '1900000', String(normalSum));
  const kRow = d.items.find((i) => i.productId === ids.konsul);
  check('FREE konsultasi: baris pertama, jasa, tanpa harga & HPP', d.items[0].productId === ids.konsul && kRow.isBonus && kRow.isService && kRow.normalPrice === null && kRow.subtotal === '0');
  const [[kStock]] = await pool.query(`SELECT COUNT(*) n FROM stock_movements WHERE product_id = ?`, [ids.konsul]);
  check('FREE konsultasi: tidak ada gerakan stok', Number(kStock.n) === 0);
  const t2 = d.items.find((i) => i.productId === ids.t2);
  check('barang biasa: harga normal tidak disimpan', t2.normalPrice === null);
});
