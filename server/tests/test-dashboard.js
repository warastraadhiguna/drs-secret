// Dashboard: angka penjualan/laba/BV, perlu tindakan, grafik, peringkat,
// stok, utang supplier — dicocokkan dgn hitungan manual.
const { req, check, dateStr, runSuite } = require('./_helpers');
const pool = req('config/db');
const r = (n) => req('services/' + n);
const ProductService = r('ProductService');
const CustomerService = r('CustomerService');
const OrderService = r('OrderService');
const SupplierService = r('SupplierService');
const PurchaseService = r('PurchaseService');
const DashboardService = r('DashboardService');

const d = new Date();
const ds = (x) => dateStr(x);
const today = ds(d);
const yesterday = ds(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
const lastMonth = ds(new Date(d.getFullYear(), d.getMonth() - 1, 15));

runSuite(async () => {
  const [[user]] = await pool.query(`SELECT u.id, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.username = 'admin'`);
  const [[pcs]] = await pool.query(`SELECT id FROM units WHERE name = 'pcs'`);
  const [[level]] = await pool.query(`SELECT id FROM price_levels ORDER BY name LIMIT 1`);
  const [[bca]] = await pool.query(`SELECT id FROM payment_methods WHERE name = 'Transfer BCA'`);
  const sup = await SupplierService.createSupplier({ name: 'BWL' });
  async function mk(name, sku, price, cost, stock, bvPts) {
    const pr = await ProductService.createProduct({ name, sku, baseUnitId: pcs.id, bvPoints: bvPts });
    await ProductService.addPrice(pr.product.id, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price });
    if (stock) await PurchaseService.createPurchase({ supplierId: sup.id, purchaseDate: lastMonth, paymentType: 'credit', dueDate: yesterday, userId: user.id, items: [{ productId: pr.product.id, unitId: pcs.id, quantity: stock, costPerUnit: cost }] });
    return pr.product.id;
  }
  const A = await mk('Serum 9', '#9', 1000000, 600000, 10, 50);   // utang 6.000.000
  const B = await mk('Toner T2', 'T2', 200000, 100000, 3, 10);    // utang   300.000
  const C = await mk('Eye Cream', 'EC', 300000, 150000, 0, 0);    // stok 0 -> habis
  const c1 = await CustomerService.createCustomer({ name: 'Bu Ani', city: 'Pati', userId: user.id });
  const c2 = await CustomerService.createCustomer({ name: 'Bu Rina', city: 'Kudus', userId: user.id });
  const it = (pid, q, extra = {}) => ({ productId: pid, unitId: pcs.id, quantity: q, priceLevelId: level.id, ...extra });
  const mkOrder = (cust, date, items, extra = {}) => OrderService.createOrder({ userId: user.id, userRole: user.role, customerId: cust, invoiceDate: date, items, ...extra });

  // Bulan lalu: 1 invoice 1.000.000 (lunas)
  await mkOrder(c1.id, lastMonth, [it(A, 1)], { initialPayment: { paymentMethodId: bca.id, amount: 1000000, paymentDate: lastMonth } });
  // Kemarin: 2x Serum (2.000.000) + ongkir 20rb, belum bayar, jatuh tempo kemarin (lewat)
  await mkOrder(c1.id, yesterday, [it(A, 2)], { shippingFee: 20000, dueDate: yesterday });
  // Hari ini: Toner x2 (400rb) lunas + Eye Cream indent x1 (300rb)
  const o3 = await mkOrder(c2.id, today, [it(B, 2), it(C, 1, { isIndent: true })], { initialPayment: { paymentMethodId: bca.id, amount: 700000 } });
  await OrderService.updateShipping(o3.id, { shippingStatus: 'shipped', userId: user.id });
  // Hari ini: invoice yang di-void tidak boleh ikut
  const o4 = await mkOrder(c2.id, today, [it(B, 1)]);
  await OrderService.voidOrder(o4.id, { reason: 'uji', userId: user.id });

  const dash = await DashboardService.getDashboard({ includePayables: true });
  const s = dash.sales;
  check('hari ini: 1 invoice, omzet 700rb (void tidak ikut)', s.today.invoiceCount === 1 && s.today.omzet === '700000', `${s.today.invoiceCount}/${s.today.omzet}`);
  const monthCount = d.getDate() === 1 ? 1 : 2; // kalau hari ini tgl 1, "kemarin" masuk bulan lalu
  check(`bulan ini: ${monthCount} invoice`, s.month.invoiceCount === monthCount, String(s.month.invoiceCount));
  check('omzet bulan ini tanpa ongkir', d.getDate() === 1 || s.month.omzet === '2700000', s.month.omzet);
  check('laba kotor bulan ini: (2jt-1,2jt)+(400rb-200rb)+(300rb-0 indent)', d.getDate() === 1 || s.month.grossProfit === '1300000', s.month.grossProfit);
  check('nilai indent pending 300rb ditandai', s.month.pendingIndentValue === '300000', s.month.pendingIndentValue);
  check('bulan lalu: omzet 1jt', s.lastMonth.omzet === '1000000', s.lastMonth.omzet);
  check('BV bulan ini: 2x50 + 2x10 = 120', d.getDate() === 1 || s.month.bv === '120.00', s.month.bv);
  check('grafik 30 hari, hari ini 700rb', dash.dailySeries.length === 30 && dash.dailySeries.at(-1).omzet === '700000');
  const a = dash.actions;
  check('belum lunas: 1 invoice, piutang 2.020.000, 1 lewat jatuh tempo', a.unpaid.count === 1 && a.unpaid.outstanding === '2020000' && a.unpaid.overdueCount === 1, JSON.stringify(a.unpaid));
  check('belum dikirim: 2 (bulan lalu & kemarin)', a.toShip.count === 2, JSON.stringify(a.toShip));
  check('indent: 1 invoice, Eye Cream stok belum cukup', a.indent.orderCount === 1 && a.indent.products[0].productName === 'Eye Cream' && !a.indent.products[0].ready);
  check('produk terlaris: Serum di atas', dash.topProducts[0].productName === 'Serum 9');
  check('pelanggan teratas: Bu Ani', dash.topCustomers[0].customerName === 'Bu Ani');
  check('stok paling sedikit: Eye Cream habis di urutan pertama', dash.lowStock.products[0].productName === 'Eye Cream' && dash.lowStock.outOfStockCount === 1, JSON.stringify(dash.lowStock.products.slice(0, 3)));
  check('utang supplier 6.300.000, 2 nota', dash.payables.totalNet === '6300000' && dash.payables.openCount === 2, JSON.stringify(dash.payables));
  const noPay = await DashboardService.getDashboard({ includePayables: false });
  check('tanpa izin utang -> payables tidak dikirim', noPay.payables === null);

  // Stok minimum: Toner (stok 1) min 2 -> perlu beli lagi, tampil paling atas
  // walau Eye Cream (stok 0) lebih sedikit; Serum (stok 7) min 5 -> aman.
  await ProductService.updateProduct(B, { minStock: 2 });
  await ProductService.updateProduct(A, { minStock: 5 });
  const ls = (await DashboardService.getDashboard({ includePayables: false })).lowStock;
  check('stok minimum: 1 produk di bawah minimum, 2 dipantau', ls.belowMinCount === 1 && ls.monitoredCount === 2, JSON.stringify({ b: ls.belowMinCount, m: ls.monitoredCount }));
  check('produk di bawah minimum tampil paling atas', ls.products[0].productName === 'Toner T2' && ls.products[0].belowMin && ls.products[0].minStock === '2.0000');
  check('Serum di atas minimum tidak ditandai', !ls.products.find((x) => x.productName === 'Serum 9').belowMin);
  const { req: r2 } = require('./_helpers');
  await ProductService.updateProduct(B, { minStock: '' });
  const [[cleared]] = await r2('config/db').query('SELECT min_stock FROM products WHERE id = ?', [B]);
  check('stok minimum bisa dikosongkan (tidak dipantau)', cleared.min_stock === null);

});
