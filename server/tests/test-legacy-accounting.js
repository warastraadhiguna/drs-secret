// Uji asap fitur warisan proyek asal dalam MODE SQL KETAT (sama dgn MariaDB
// produksi): pembelian + PPN, opname, beban, prive kas, aset tetap,
// penyusutan, saldo awal, retur penjualan, semua laporan keuangan.
const { req, step, base, dateStr, runSuite, check } = require('./_helpers');
const pool = req('config/db');
const ProductService = req('services/ProductService');
const SupplierService = req('services/SupplierService');
const PurchaseService = req('services/PurchaseService');
const StockOpnameService = req('services/StockOpnameService');
const ManualJournalService = req('services/ManualJournalService');
const FixedAssetService = req('services/FixedAssetService');
const DepreciationService = req('services/DepreciationService');
const OpeningBalanceService = req('services/OpeningBalanceService');
const Reports = req('services/AccountingReportService');
const ReportService = req('services/ReportService');
const CustomerService = req('services/CustomerService');
const OrderService = req('services/OrderService');
const SalesReturnService = req('services/SalesReturnService');
const AccountingPeriodService = req('services/AccountingPeriodService');

runSuite(async () => {
  const [[mode]] = await pool.query('SELECT @@SESSION.sql_mode m, @@SESSION.time_zone tz');
  check('mode SQL ketat & WIB aktif', mode.m.includes('STRICT_TRANS_TABLES') && mode.tz === '+07:00', `${mode.m} / ${mode.tz}`);
  const { admin: user, pcs, level, bca } = await base();
  const d = new Date();
  const today = dateStr(d);
  const acc = async (code) => (await pool.query(`SELECT id FROM accounts WHERE code = ?`, [code]))[0][0].id;

  const prod = await step('buat produk', () => ProductService.createProduct({ name: 'Sunscreen 5', sku: '#5', baseUnitId: pcs.id, bvPoints: 10 }));
  const pid = prod.product.id;
  await step('harga jual', () => ProductService.addPrice(pid, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price: 300000 }));
  const sup = await step('supplier', () => SupplierService.createSupplier({ name: 'BWL', phone: '08' }));
  await step('pembelian tunai', () => PurchaseService.createPurchase({ supplierId: sup.id, purchaseDate: today, paymentType: 'cash', userId: user.id, items: [{ productId: pid, unitId: pcs.id, quantity: 10, costPerUnit: 200000 }] }));
  await step('pembelian kredit + PPN included + diskon', () => PurchaseService.createPurchase({
    supplierId: sup.id, purchaseDate: today, paymentType: 'credit', dueDate: today, userId: user.id, ppnMode: 'included', ppnRate: 11,
    totalDiscountType: 'rupiah', totalDiscountValue: 10000, notes: 'uji',
    items: [{ productId: pid, unitId: pcs.id, quantity: 5, costPerUnit: 222000, discountType: 'percent', discountValue: 5 }],
  }));
  await step('saldo awal persediaan (preview)', () => OpeningBalanceService.previewInventoryOpeningBalance());
  const opn = await step('opname: buat sesi', () => StockOpnameService.createOpnameSession({ notes: 'uji', createdBy: user.id }));
  if (opn) {
    const det = await StockOpnameService.getOpnameDetail(opn.id);
    await step('opname: hitung fisik', () => StockOpnameService.recordPhysicalCount({ opnameId: opn.id, itemId: det.items[0].id, physicalQtyBase: 14 }));
    await step('opname: finalisasi', () => StockOpnameService.finalizeOpname({ opnameId: opn.id, userId: user.id }));
  }
  await step('beban tunai', async () => ManualJournalService.postExpense({ entryDate: today, accountId: await acc('5-203'), amount: 150000, description: 'Listrik', paymentType: 'cash', createdBy: user.id }));
  await step('beban kredit', async () => ManualJournalService.postExpense({ entryDate: today, accountId: await acc('5-209'), amount: 22000, description: 'JNT', paymentType: 'credit', createdBy: user.id }));
  await step('prive kas', () => ManualJournalService.postOwnerDraw({ entryDate: today, amount: 50000, description: 'ambil kas', createdBy: user.id }));
  await step('aset tetap', async () => FixedAssetService.createFixedAsset({
    name: 'Laptop', assetAccountId: await acc('1-401'), accumulatedDepreciationAccountId: await acc('1-410'),
    depreciationExpenseAccountId: await acc('5-205'), acquisitionDate: today, acquisitionCost: 6000000, residualValue: 0,
    usefulLifeMonths: 48, paymentType: 'cash', createdBy: user.id,
  }));
  await step('penyusutan bulanan', () => DepreciationService.runMonthlyDepreciation({ periodYear: d.getFullYear(), periodMonth: d.getMonth() + 1, createdBy: user.id }));
  const cust = await CustomerService.createCustomer({ name: 'Uji', userId: user.id });
  const o = await step('invoice lunas', () => OrderService.createOrder({ userId: user.id, userRole: user.role, customerId: cust.id, items: [{ productId: pid, unitId: pcs.id, quantity: 2, priceLevelId: level.id }], shippingFee: 15000, initialPayment: { paymentMethodId: bca.id, amount: 615000 } }));
  if (o) {
    await step('retur penjualan invoice', async () => {
      const s = await SalesReturnService.getSaleForReturn(o.saleNumber);
      return SalesReturnService.createSalesReturn({ saleNumber: o.saleNumber, returnDate: today, isCashRefund: false, reason: 'rusak', userId: user.id, items: [{ saleItemId: s.items[0].id, quantity: 1 }] });
    });
  }
  await step('laporan: neraca saldo', () => Reports.getTrialBalance({ asOfDate: today }));
  await step('laporan: laba rugi', () => Reports.getIncomeStatement({ startDate: today, endDate: today }));
  await step('laporan: neraca', () => Reports.getBalanceSheet({ asOfDate: today }));
  await step('laporan: arus kas', () => Reports.getCashFlow({ startDate: today, endDate: today }));
  await step('laporan: buku besar', async () => Reports.getGeneralLedger({ accountId: await acc('1-102'), startDate: today, endDate: today }));
  await step('laporan: PPN setoran', () => Reports.getPpnSetoranReport({ startDate: today, endDate: today }));
  await step('laporan penjualan harian', () => ReportService.getDailySalesReport(today, today));
  await step('laporan transaksi', () => ReportService.getTransactionsReport(today, today));
  await step('daftar periode', () => AccountingPeriodService.listPeriods());
});
