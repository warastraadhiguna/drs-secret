// Invoice/Pesanan: harga, ongkir, bonus, BV, nomor urut, pembayaran bertahap,
// pengiriman, void, jurnal, aturan HPP & stok.
const { req, check, expectError, trial, stockOf, base, stockIn, runSuite } = require('./_helpers');
const ProductService = req('services/ProductService');
const CustomerService = req('services/CustomerService');
const OrderService = req('services/OrderService');

runSuite(async () => {
  const { admin2: user, pcs, level, bca, warehouseId } = await base();
  const serum = await ProductService.createProduct({ name: 'Refining Serum 9 90ml', sku: '9B', baseUnitId: pcs.id, bvPoints: 50 });
  const vem = await ProductService.createProduct({ name: 'Vitalising Eye Mask', sku: 'VEM', baseUnitId: pcs.id });
  const serumId = serum.product.id;
  const vemId = vem.product.id;
  await ProductService.addPrice(serumId, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price: 1890000 });
  await stockIn(warehouseId, serumId, 10, 1500000);
  await stockIn(warehouseId, vemId, 20, 20000);

  const cust = await CustomerService.createCustomer({ name: 'Mrs. Ing', city: 'Pati', phone: '0812', address: 'Jl. Contoh 1, Pati', userId: user.id });
  check('customer dibuat', !!cust.id);

  const items = [
    { productId: serumId, unitId: pcs.id, quantity: 1, priceLevelId: level.id },
    { productId: vemId, unitId: pcs.id, quantity: 2, isBonus: true },
  ];
  const q = await OrderService.previewOrder({ items, shippingFee: 15000 });
  check('preview total = 1.905.000', q.totalDue === '1905000', q.totalDue);
  check('preview BV = 50', q.bvTotal === '50.00', q.bvTotal);
  check('preview bonus subtotal 0', q.items[1].subtotal === '0');

  const o1 = await OrderService.createOrder({
    userId: user.id, userRole: user.role, customerId: cust.id, items, shippingFee: 15000, shippingMethod: 'JNT', notes: 'FREE konsultasi',
  });
  check('invoice no 1132', o1.invoiceNumber === 1132, String(o1.invoiceNumber));
  check('status belum bayar', o1.paymentStatus === 'unpaid');
  check('alamat snapshot', o1.shippingAddress === 'Jl. Contoh 1, Pati');
  check('stok serum 9', (await stockOf(serumId)) === 9);
  check('stok vem 18', (await stockOf(vemId)) === 18);
  let t = await trial();
  check('Piutang 1.905.000', t['1-201'] === 1905000, String(t['1-201']));
  check('Penjualan -1.890.000', t['4-101'] === -1890000, String(t['4-101']));
  check('Ongkir -15.000', t['4-203'] === -15000, String(t['4-203']));
  check('HPP 1.500.000', t['5-101'] === 1500000, String(t['5-101']));
  check('Beban Promosi 40.000', t['5-208'] === 40000, String(t['5-208']));

  let o = await OrderService.recordPayment(o1.id, { paymentMethodId: bca.id, amount: 1000000, userId: user.id });
  check('bayar sebagian -> partial', o.paymentStatus === 'partial' && o.outstanding === '905000', o.outstanding);
  await expectError('lebih bayar ditolak', () => OrderService.recordPayment(o1.id, { paymentMethodId: bca.id, amount: 905001, userId: user.id }), 'overpayment');
  o = await OrderService.recordPayment(o1.id, { paymentMethodId: bca.id, amount: 905000, userId: user.id });
  check('lunas', o.paymentStatus === 'paid');
  t = await trial();
  check('Bank 1.905.000, Piutang 0', t['1-102'] === 1905000 && t['1-201'] === 0, `${t['1-102']} / ${t['1-201']}`);

  o = await OrderService.updateShipping(o1.id, { trackingNumber: 'JP123', shippingStatus: 'shipped', userId: user.id });
  check('terkirim + resi', o.shippingStatus === 'shipped' && o.trackingNumber === 'JP123' && !!o.shippedAt);

  await expectError('void ditolak selama ada pembayaran', () => OrderService.voidOrder(o1.id, { reason: 'uji', userId: user.id }), 'has_payments');
  for (const p of o.payments) await OrderService.voidPayment(o1.id, p.id, { reason: 'uji batal', userId: user.id });
  o = await OrderService.voidOrder(o1.id, { reason: 'uji void', userId: user.id });
  check('invoice voided', o.status === 'voided');
  check('stok kembali 10/20', (await stockOf(serumId)) === 10 && (await stockOf(vemId)) === 20);
  t = await trial();
  const nonZero = Object.entries(t).filter(([, v]) => Math.abs(v) > 0.0001);
  check('semua akun kembali nol setelah void', nonZero.length === 0, JSON.stringify(nonZero));

  const o2 = await OrderService.createOrder({
    userId: user.id, userRole: user.role, customerId: cust.id,
    items: [{ productId: serumId, unitId: pcs.id, quantity: 2, priceLevelId: level.id }],
    shippingFee: 0, shippingMethod: 'Ambil sendiri',
    initialPayment: { paymentMethodId: bca.id, amount: 3780000 },
  });
  check('invoice 1133 langsung lunas', o2.invoiceNumber === 1133 && o2.paymentStatus === 'paid');

  await expectError('diskon di bawah HPP ditolak', () => OrderService.createOrder({
    userId: user.id, userRole: user.role, customerId: cust.id,
    items: [{ productId: serumId, unitId: pcs.id, quantity: 1, priceLevelId: level.id, discountType: 'rupiah', discountValue: 500000 }],
  }), 'below_cost');
  await expectError('stok kurang ditolak', () => OrderService.createOrder({
    userId: user.id, userRole: user.role, customerId: cust.id,
    items: [{ productId: serumId, unitId: pcs.id, quantity: 99, priceLevelId: level.id }],
  }), 'insufficient_stock');

  check('list invoice aktif = 1', (await OrderService.listOrders({})).total === 1);
  check('list semua = 2', (await OrderService.listOrders({ status: 'all' })).total === 2);
  const detail = await CustomerService.getCustomerDetail(cust.id);
  check('riwayat pelanggan', detail.orders.length === 2 && detail.totalSpent === '3780000', detail.totalSpent);
  const methods = await OrderService.listShippingMethods();
  check('saran cara kirim', methods.includes('JNT') && methods.includes('Ambil sendiri'));
});
