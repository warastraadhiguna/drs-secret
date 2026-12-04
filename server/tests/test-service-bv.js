// Produk jasa/non-stok & rekap BV.
const { req, check, expectError, base, stockIn, dateStr, runSuite } = require('./_helpers');
const ProductService = req('services/ProductService');
const CustomerService = req('services/CustomerService');
const BundleService = req('services/BundleService');
const OrderService = req('services/OrderService');
const SupplierService = req('services/SupplierService');
const PurchaseService = req('services/PurchaseService');
const Usage = req('services/InternalStockUsageService');
const ReportService = req('services/ReportService');
const { applyStockMovement } = req('services/StockMovementService');
const pool = req('config/db');

runSuite(async () => {
  const { admin2: user, pcs, level, warehouseId } = await base();
  const today = dateStr();
  const konsul = await ProductService.createProduct({ name: 'Konsultasi', sku: 'KONS', baseUnitId: pcs.id, isService: true });
  const kId = konsul.product.id;
  check('produk jasa tersimpan', konsul.product.is_service === 1);
  await ProductService.addPrice(kId, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price: 100000 });
  const serum = await ProductService.createProduct({ name: 'Refining Serum 9', sku: '#9', baseUnitId: pcs.id, bvPoints: 40 });
  const sId = serum.product.id;
  await ProductService.addPrice(sId, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price: 685000 });
  await stockIn(warehouseId, sId, 5, 500000);

  const conn = await pool.getConnection();
  await expectError('jasa tidak bisa diberi stok', () => applyStockMovement(conn, { warehouseId, productId: kId, movementType: 'opening_balance', qtyInBase: 1, costPerBaseUnit: 1 }), 'service_product');
  conn.release();
  const sup = await SupplierService.createSupplier({ name: 'BWL' });
  await expectError('jasa tidak bisa dibeli', () => PurchaseService.createPurchase({
    supplierId: sup.id, purchaseDate: today, paymentType: 'cash', userId: user.id, items: [{ productId: kId, unitId: pcs.id, quantity: 1, costPerUnit: 1000 }],
  }), 'service_product');
  await expectError('jasa tidak bisa dipakai internal', () => Usage.createInternalStockUsage({
    usageDate: today, items: [{ productId: kId, unitId: pcs.id, quantity: 1 }], reason: 'x', userId: user.id,
  }), 'service_product');
  await expectError('produk ber-riwayat stok tidak bisa jadi jasa', () => ProductService.updateProduct(sId, { isService: true }), 'product_has_stock_history');
  check('daftar stok tanpa jasa', !(await ProductService.listProductsWithStock()).some((p) => p.id === kId));

  const cust = await CustomerService.createCustomer({ name: 'Mrs. Ing', city: 'Pati', userId: user.id });
  const items = [
    { productId: sId, unitId: pcs.id, quantity: 2, priceLevelId: level.id },
    { productId: kId, unitId: pcs.id, quantity: 1, isBonus: true },
    { productId: kId, unitId: pcs.id, quantity: 1, priceLevelId: level.id },
  ];
  const q = await OrderService.previewOrder({ items });
  check('preview: jasa selalu tersedia', q.items[1].inStock && q.items[2].inStock && q.items[2].isService);
  const o = await OrderService.createOrder({ userId: user.id, userRole: user.role, customerId: cust.id, items });
  check('total 1.470.000, HPP jasa 0', o.totalDue === '1470000' && o.totalCost === '1000000' && o.grossProfit === '470000');

  const kit = await BundleService.createBundle({ name: 'Paket Serum + Konsultasi', price: 700000, items: [{ productId: sId, unitId: pcs.id, quantity: 1 }, { productId: kId, unitId: pcs.id, quantity: 1 }] });
  const o2 = await OrderService.createOrder({ userId: user.id, userRole: user.role, customerId: cust.id, items: [{ bundleId: kit.id, quantity: 1, priceLevelId: level.id, isIndent: true }] });
  const pend = o2.items.filter((i) => i.fulfillmentStatus === 'pending');
  check('paket indent: hanya barang pending, jasa langsung terpenuhi', pend.length === 1 && pend[0].productName === 'Refining Serum 9');

  const r = await ReportService.getBvRecap(today, today);
  check('rekap BV 120, indent 40', r.totalBv === '120.00' && r.pendingBv === '40.00', `${r.totalBv}/${r.pendingBv}`);
  await OrderService.voidOrder(o.id, { reason: 'uji', userId: user.id });
  check('rekap BV tanpa invoice void = 40', (await ReportService.getBvRecap(today, today)).totalBv === '40.00');
});
