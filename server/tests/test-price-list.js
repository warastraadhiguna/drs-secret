// Daftar harga utk pelanggan: hanya produk aktif non-jasa yang berharga,
// kategori, harga bertingkat, BV per satuan, paket promo, tanpa HPP/stok.
const { req, check, expectError, base, stockIn, runSuite } = require('./_helpers');
const pool = req('config/db');
const ProductService = req('services/ProductService');
const BundleService = req('services/BundleService');
const PriceListService = req('services/PriceListService');

runSuite(async () => {
  const { pcs, level, warehouseId } = await base();
  const [[grosir]] = await pool.query(`SELECT id FROM price_levels WHERE name = 'grosir'`);
  const { v4: uuid } = require('uuid');
  const catId = uuid();
  await pool.query(`INSERT INTO product_categories (id, name) VALUES (?, 'Skincare')`, [catId]);
  const [[box]] = await pool.query(`SELECT id FROM units WHERE name = 'dus'`);

  const serum = await ProductService.createProduct({ name: 'Refining Serum 9', sku: '#9', categoryId: catId, baseUnitId: pcs.id, bvPoints: 40 });
  const sId = serum.product.id;
  await ProductService.addProductUnit(sId, { unitId: box.id, conversionFactor: 6 });
  await ProductService.addPrice(sId, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price: 685000 });
  await ProductService.addPrice(sId, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 3, price: 650000 });
  await ProductService.addPrice(sId, { unitId: box.id, priceLevelId: level.id, minQtyBase: 0, price: 3900000 });
  await ProductService.addPrice(sId, { unitId: pcs.id, priceLevelId: grosir.id, minQtyBase: 0, price: 600000 });
  await stockIn(warehouseId, sId, 10, 500000);
  const toner = await ProductService.createProduct({ name: 'Toner T2', sku: 'T2', baseUnitId: pcs.id, bvPoints: 10 });
  await ProductService.addPrice(toner.product.id, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price: 200000 });
  const noPrice = await ProductService.createProduct({ name: 'Belum Ada Harga', sku: 'X1', baseUnitId: pcs.id });
  const jasa = await ProductService.createProduct({ name: 'Konsultasi', sku: 'KONS', baseUnitId: pcs.id, isService: true });
  await ProductService.addPrice(jasa.product.id, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price: 50000 });
  const off = await ProductService.createProduct({ name: 'Produk Lama', sku: 'OLD', baseUnitId: pcs.id });
  await ProductService.addPrice(off.product.id, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price: 1000 });
  await ProductService.updateProduct(off.product.id, { isActive: false });
  await BundleService.createBundle({ name: 'Paket Serum + Toner', price: 800000, items: [{ productId: sId, unitId: pcs.id, quantity: 1 }, { productId: toner.product.id, unitId: pcs.id, quantity: 1 }] });

  const opts = await PriceListService.getOptions();
  check('opsi: 2 level, 1 kategori, 1 paket', opts.priceLevels.length === 2 && opts.categories.length === 1 && opts.activeBundleCount === 1);

  const pl = await PriceListService.getPriceList({ priceLevelIds: [level.id, grosir.id] });
  const all = pl.categories.flatMap((c) => c.products);
  const names = all.map((p) => p.name);
  check('hanya produk aktif, non-jasa, berharga', names.length === 2 && names.includes('Refining Serum 9') && names.includes('Toner T2'), names.join(', '));
  check('kategori: Skincare dulu, Lainnya terakhir', pl.categories.map((c) => c.name).join('|') === 'Skincare|Lainnya');
  const s = all.find((p) => p.name === 'Refining Serum 9');
  const pcsRow = s.units.find((u) => u.unitName === 'pcs');
  const boxRow = s.units.find((u) => u.unitName === 'dus');
  check('harga bertingkat pcs: 685rb lalu 650rb mulai 3', pcsRow.prices[level.id].length === 2 && pcsRow.prices[level.id][1].price === '650000');
  check('harga grosir pcs 600rb', pcsRow.prices[grosir.id][0].price === '600000');
  check('BV per dus = 40 x 6 = 240', boxRow.bvPoints === '240.00', boxRow.bvPoints);
  check('urutan kolom ikut pilihan', pl.priceLevels.map((l) => l.id).join() === [level.id, grosir.id].join());
  const json = JSON.stringify(pl);
  check('tidak ada HPP/stok/harga beli', !/avg_cost|cost_per|qty_base|stock/i.test(json));
  check('paket promo ikut, BV = 40 + 10', pl.bundles.length === 1 && pl.bundles[0].bvPoints === '50.00' && pl.bundles[0].price === '800000');
  const byCat = await PriceListService.getPriceList({ priceLevelIds: [level.id], categoryId: catId });
  check('filter kategori: hanya Serum, tanpa paket', byCat.categories.length === 1 && byCat.bundles.length === 0);
  check('non-PKP: tanpa catatan PPN', pl.ppnNote === null);
  await expectError('tanpa level ditolak', () => PriceListService.getPriceList({ priceLevelIds: [] }), 'bad_request');
  await expectError('level asing ditolak', () => PriceListService.getPriceList({ priceLevelIds: [uuid()] }), 'bad_request');
  void noPrice;
});
