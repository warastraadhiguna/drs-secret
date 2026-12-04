// Pesanan indent: stok belum dipotong, Pendapatan Diterima Dimuka, pemenuhan
// (paket sekaligus), HPP saat dipenuhi, void, retur.
const { req, check, expectError, trial, stockOf, base, stockIn, runSuite } = require('./_helpers');
const ProductService = req('services/ProductService');
const CustomerService = req('services/CustomerService');
const BundleService = req('services/BundleService');
const OrderService = req('services/OrderService');
const SalesReturnService = req('services/SalesReturnService');

runSuite(async () => {
  const { admin2: user, pcs, level, bca, warehouseId } = await base();
  async function mk(name, sku, price) {
    const p = await ProductService.createProduct({ name, sku, baseUnitId: pcs.id, bvPoints: 10 });
    await ProductService.addPrice(p.product.id, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price });
    return p.product.id;
  }
  const A = await mk('Cleanser 1', '#1', 200000);
  const B = await mk('Eye Cream', 'EC', 300000);
  await stockIn(warehouseId, A, 1, 100000);
  const kit = await BundleService.createBundle({
    name: 'Radiant Eye Kit', price: 450000,
    items: [{ productId: A, unitId: pcs.id, quantity: 1 }, { productId: B, unitId: pcs.id, quantity: 1 }],
  });
  const cust = await CustomerService.createCustomer({ name: 'Hartini (Irene)', city: 'Semarang', userId: user.id });
  const items = [
    { clientKey: 'a', productId: A, unitId: pcs.id, quantity: 1, priceLevelId: level.id },
    { clientKey: 'b', productId: B, unitId: pcs.id, quantity: 2, priceLevelId: level.id, isIndent: true },
    { clientKey: 'c', bundleId: kit.id, quantity: 1, priceLevelId: level.id, isIndent: true },
  ];
  await expectError('tanpa indent, stok kurang ditolak', () => OrderService.createOrder({
    userId: user.id, userRole: user.role, customerId: cust.id, items: items.map((i) => ({ ...i, isIndent: false })),
  }), 'insufficient_stock');
  const q = await OrderService.previewOrder({ items, shippingFee: 10000 });
  check('preview menandai indent', q.items.find((i) => i.clientKey === 'b').isIndent && q.items.find((i) => i.clientKey === 'c').isIndent);

  let o = await OrderService.createOrder({ userId: user.id, userRole: user.role, customerId: cust.id, items, shippingFee: 10000 });
  check('total 1.260.000', o.totalDue === '1260000', o.totalDue);
  check('stok A 0, B tetap 0', (await stockOf(A)) === 0 && (await stockOf(B)) === 0);
  check('3 baris pending', o.items.filter((i) => i.fulfillmentStatus === 'pending').length === 3);
  let t = await trial();
  check('Penjualan 200rb, Dimuka 1.050.000, HPP 100rb, Piutang 1.260.000',
    t['4-101'] === -200000 && t['2-103'] === -1050000 && t['5-101'] === 100000 && t['1-201'] === 1260000);
  const list = await OrderService.listOrders({ indent: 'pending' });
  check('filter indent', list.total === 1 && list.orders[0].pendingItemCount === 3);
  await expectError('penuhi saat stok belum ada ditolak', () => OrderService.fulfillIndent(o.id, { userId: user.id }), 'insufficient_stock');

  await stockIn(warehouseId, A, 2, 100000);
  await stockIn(warehouseId, B, 5, 150000);
  o = await OrderService.fulfillIndent(o.id, { itemIds: [o.items.find((i) => i.bundleGroup).id], userId: user.id });
  const still = o.items.filter((i) => i.fulfillmentStatus === 'pending');
  check('penuhi 1 isi paket -> seluruh paket ikut', still.length === 1 && still[0].productName === 'Eye Cream' && !still[0].bundleGroup);
  check('stok A 1, B 4', (await stockOf(A)) === 1 && (await stockOf(B)) === 4);
  check('Dimuka tinggal 600rb', (await trial())['2-103'] === -600000);

  o = await OrderService.fulfillIndent(o.id, { userId: user.id });
  check('semua terpenuhi', o.items.every((i) => i.fulfillmentStatus === 'fulfilled'));
  t = await trial();
  check('Dimuka 0, Penjualan 1.250.000, HPP 650rb', t['2-103'] === 0 && t['4-101'] === -1250000 && t['5-101'] === 650000);
  check('laba kotor invoice 600rb', o.totalCost === '650000' && o.grossProfit === '600000', `${o.totalCost}/${o.grossProfit}`);
  await expectError('penuhi lagi ditolak', () => OrderService.fulfillIndent(o.id, { userId: user.id }), 'nothing_pending');

  await OrderService.voidOrder(o.id, { reason: 'uji', userId: user.id });
  check('void: stok A 3, B 5', (await stockOf(A)) === 3 && (await stockOf(B)) === 5);
  check('void: semua akun nol', Object.values(await trial()).every((v) => Math.abs(v) < 0.0001));

  const o2 = await OrderService.createOrder({
    userId: user.id, userRole: user.role, customerId: cust.id,
    items: [{ productId: B, unitId: pcs.id, quantity: 9, priceLevelId: level.id, isIndent: true }],
    initialPayment: { paymentMethodId: bca.id, amount: 2700000 },
  });
  check('indent boleh lunas duluan', o2.paymentStatus === 'paid');
  const lookup = await SalesReturnService.getSaleForReturn(o2.saleNumber);
  check('retur: baris indent belum dikirim returnable 0', lookup.items[0].returnable_qty === '0.0000');
  for (const p of o2.payments) await OrderService.voidPayment(o2.id, p.id, { reason: 'uji', userId: user.id });
  await OrderService.voidOrder(o2.id, { reason: 'uji', userId: user.id });
  check('void indent belum dipenuhi: stok B tetap 5', (await stockOf(B)) === 5);
  check('semua akun nol lagi', Object.values(await trial()).every((v) => Math.abs(v) < 0.0001));
});
