// Prive barang (jenis pemakaian internal) & utang supplier + pelunasan.
const { req, check, expectError, trial, base, stockIn, dateStr, runSuite } = require('./_helpers');
const ProductService = req('services/ProductService');
const Usage = req('services/InternalStockUsageService');
const Reports = req('services/AccountingReportService');
const SupplierService = req('services/SupplierService');
const PurchaseService = req('services/PurchaseService');
const PurchaseReturnService = req('services/PurchaseReturnService');
const Payables = req('services/SupplierPayableService');
const pool = req('config/db');

runSuite(async () => {
  const { admin, admin2, pcs, warehouseId } = await base();
  const today = dateStr();

  // --- Prive barang ---
  const p = await ProductService.createProduct({ name: 'Toner T2', sku: 'T2', baseUnitId: pcs.id });
  const pid = p.product.id;
  await stockIn(warehouseId, pid, 10, 100000);
  const item = (q) => [{ productId: pid, unitId: pcs.id, quantity: q }];
  const prive = await Usage.createInternalStockUsage({ usageDate: today, usageType: 'owner_draw', items: item(2), reason: 'prive Bu els', userId: admin.id });
  await Usage.createInternalStockUsage({ usageDate: today, usageType: 'promotion', items: item(1), reason: 'gift', userId: admin.id });
  await Usage.createInternalStockUsage({ usageDate: today, items: item(1), reason: 'tester', userId: admin.id });
  let t = await trial();
  check('Prive 200rb, Promosi 100rb, Perlengkapan 100rb, Persediaan -400rb',
    t['3-102'] === 200000 && t['5-208'] === 100000 && t['5-204'] === 100000 && t['1-301'] === -400000);
  const is = JSON.stringify(await Reports.getIncomeStatement({ startDate: today, endDate: today }));
  check('laba rugi tanpa Prive, dgn Promosi & Perlengkapan', !is.includes('Prive') && is.includes('Beban Promosi'));
  await expectError('jenis tidak dikenal ditolak', () => Usage.createInternalStockUsage({ usageDate: today, usageType: 'jual', items: item(1), reason: 'x', userId: admin.id }), 'bad_request');
  await Usage.voidInternalStockUsage(prive.id, { userId: admin.id, reason: 'salah' });
  check('void prive: akun Prive 0', (await trial())['3-102'] === 0);
  // Bagian prive di atas tidak menyentuh Utang Usaha/Kas/Bank, jadi saldo
  // akun-akun itu di bawah murni dari transaksi utang supplier.

  // --- Utang supplier ---
  const sup = await SupplierService.createSupplier({ name: 'BWL Pusat' });
  const prod = await ProductService.createProduct({ name: 'Moisturizer 6', sku: '#6', baseUnitId: pcs.id });
  const buy = (qty, paymentType, dueDate) => PurchaseService.createPurchase({
    supplierId: sup.id, purchaseDate: today, paymentType, dueDate, userId: admin2.id,
    items: [{ productId: prod.product.id, unitId: pcs.id, quantity: qty, costPerUnit: 100000 }],
  });
  const cash = await buy(2, 'cash');
  const [[cashRow]] = await pool.query(`SELECT payment_status FROM purchases WHERE id = ?`, [cash.id]);
  check('pembelian tunai langsung lunas', cashRow.payment_status === 'paid');
  const c1 = await buy(10, 'credit', '2026-12-10');
  const c2 = await buy(5, 'credit');
  check('Utang Usaha 1.500.000', (await trial())['2-101'] === -1500000);
  const list = await Payables.listPayablePurchases({});
  check('daftar utang urut jatuh tempo', list.length === 2 && list[0].id === c1.id);
  await expectError('nota tunai tidak bisa dilunasi', () => Payables.recordPayment({ purchaseId: cash.id, method: 'bank', amount: 1, userId: admin2.id }), 'not_credit');
  let pay = await Payables.recordPayment({ purchaseId: c1.id, method: 'bank', amount: 400000, userId: admin2.id });
  check('cicil -> partial, sisa 600rb', pay.paymentStatus === 'partial' && pay.outstanding === '600000');
  await expectError('lebih bayar ditolak', () => Payables.recordPayment({ purchaseId: c1.id, method: 'cash', amount: 600001, userId: admin2.id }), 'overpayment');
  pay = await Payables.recordPayment({ purchaseId: c1.id, method: 'cash', amount: 600000, userId: admin2.id });
  check('lunas', pay.paymentStatus === 'paid');
  await PurchaseReturnService.createPurchaseReturn({ supplierId: sup.id, returnDate: today, paymentType: 'credit', reason: 'rusak', userId: admin2.id, items: [{ productId: prod.product.id, unitId: pcs.id, quantity: 1 }] });
  await expectError('potong retur melebihi saldo ditolak', () => Payables.recordPayment({ purchaseId: c2.id, method: 'return_credit', amount: 150000, userId: admin2.id }), 'insufficient_return_credit');
  pay = await Payables.recordPayment({ purchaseId: c2.id, method: 'return_credit', amount: 100000, userId: admin2.id });
  check('potong saldo retur -> sisa 400rb', pay.outstanding === '400000');
  t = await trial();
  const sum = await Payables.getSummary();
  check('ringkasan utang = saldo akun Utang Usaha', Number(sum.totalNet) === -t['2-101'], `${sum.totalNet} vs ${-t['2-101']}`);
  await expectError('void pembelian yg sudah dilunasi ditolak', () => PurchaseService.voidPurchase({ purchaseId: c1.id, reason: 'x', userId: admin2.id }), 'has_supplier_payments');
  for (const x of (await Payables.getPurchasePayable(c1.id)).payments) await Payables.voidPayment({ paymentId: x.id, reason: 'salah', userId: admin2.id });
  const after = await Payables.getPurchasePayable(c1.id);
  check('batal pelunasan -> unpaid lagi', after.paymentStatus === 'unpaid' && after.outstanding === '1000000');
});
