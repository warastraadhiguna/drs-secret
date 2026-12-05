// Retur penjualan atas invoice: memotong sisa tagihan dulu (Kredit Piutang),
// kelebihannya baru dikembalikan sbg uang; invoice lunas = refund penuh.
const { req, check, trial, stockOf, base, stockIn, dateStr, runSuite } = require('./_helpers');
const ProductService = req('services/ProductService');
const CustomerService = req('services/CustomerService');
const OrderService = req('services/OrderService');
const SalesReturnService = req('services/SalesReturnService');
const DashboardService = req('services/DashboardService');

runSuite(async () => {
  const { admin2: user, pcs, level, bca, warehouseId } = await base();
  const today = dateStr();
  const p = await ProductService.createProduct({ name: 'Serum 9', sku: '#9', baseUnitId: pcs.id });
  const pid = p.product.id;
  await ProductService.addPrice(pid, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price: 500000 });
  await stockIn(warehouseId, pid, 10, 300000);
  const cust = await CustomerService.createCustomer({ name: 'Bu Ani', city: 'Pati', userId: user.id });
  const order = (q, extra = {}) => OrderService.createOrder({
    userId: user.id, userRole: user.role, customerId: cust.id,
    items: [{ productId: pid, unitId: pcs.id, quantity: q, priceLevelId: level.id }], ...extra,
  });
  const doReturn = async (inv, q, isCashRefund = true) => {
    const s = await SalesReturnService.getSaleForReturn(String(inv.invoiceNumber));
    return SalesReturnService.createSalesReturn({ saleNumber: String(inv.invoiceNumber), returnDate: today, isCashRefund, reason: 'rusak', userId: user.id, items: [{ saleItemId: s.items[0].id, quantity: q }] });
  };

  // 1) Invoice belum dibayar sama sekali: retur 1 dari 2 -> potong tagihan penuh.
  const o1 = await order(2);
  const look = await SalesReturnService.getSaleForReturn('#' + o1.invoiceNumber);
  check('cari retur pakai nomor invoice (#1132)', look.invoiceNumber === o1.invoiceNumber && look.outstanding === '1000000');
  let r = await doReturn(o1, 1);
  check('retur 500rb: potong tagihan 500rb, refund 0', r.receivableCredit === '500000' && r.refundAmount === '0');
  let d = await OrderService.getOrderDetail(o1.id);
  check('invoice: sisa 500rb, belum bayar, retur tercatat', d.outstanding === '500000' && d.paymentStatus === 'unpaid' && d.returnCredit === '500000' && d.returnedAmount === '500000');
  let t = await trial();
  check('jurnal: Piutang 500rb, Retur 500rb, kas/bank tidak tersentuh', t['1-201'] === 500000 && t['4-102'] === 500000 && !t['1-101'] && !t['1-102']);
  check('stok kembali 9', (await stockOf(pid)) === 9);

  // 2) Bayar sebagian lalu retur sisanya: potong sisa tagihan, kelebihan direfund.
  await OrderService.recordPayment(o1.id, { paymentMethodId: bca.id, amount: 300000, userId: user.id });
  r = await doReturn(o1, 1, false);
  check('retur 500rb saat sisa 200rb: potong 200rb, refund 300rb', r.receivableCredit === '200000' && r.refundAmount === '300000');
  d = await OrderService.getOrderDetail(o1.id);
  check('invoice jadi lunas, sisa 0', d.outstanding === '0' && d.paymentStatus === 'paid');
  t = await trial();
  check('jurnal: Piutang 0, Bank 300rb masuk - 300rb refund = 0', t['1-201'] === 0 && t['1-102'] === 0, `${t['1-201']}/${t['1-102']}`);
  await OrderService.recordPayment(o1.id, { paymentMethodId: bca.id, amount: 1, userId: user.id }).then(
    () => check('tidak bisa bayar lagi setelah lunas', false),
    (e) => check('tidak bisa bayar lagi setelah lunas', e.code === 'overpayment'),
  );

  // 3) Invoice lunas: retur = refund penuh (perilaku lama).
  const o2 = await order(1, { initialPayment: { paymentMethodId: bca.id, amount: 500000 } });
  r = await doReturn(o2, 1);
  check('invoice lunas: refund penuh 500rb', r.receivableCredit === '0' && r.refundAmount === '500000');
  check('kas keluar 500rb', (await trial())['1-101'] === -500000);

  // 4) Pembayaran berikutnya dihitung dari tagihan bersih.
  const o3 = await order(2, { initialPayment: { paymentMethodId: bca.id, amount: 100000 } });
  await doReturn(o3, 1); // tagihan 1jt, bayar 100rb, retur 500rb -> sisa 400rb
  d = await OrderService.getOrderDetail(o3.id);
  check('sisa tagihan 400rb', d.outstanding === '400000' && d.paymentStatus === 'partial');
  await OrderService.recordPayment(o3.id, { paymentMethodId: bca.id, amount: 400001, userId: user.id }).then(
    () => check('lebih bayar thd tagihan bersih ditolak', false),
    (e) => check('lebih bayar thd tagihan bersih ditolak', e.code === 'overpayment'),
  );
  d = await OrderService.recordPayment(o3.id, { paymentMethodId: bca.id, amount: 400000, userId: user.id });
  check('bayar sisa 400rb -> lunas', d.paymentStatus === 'paid');

  // 5) Angka pelanggan, daftar invoice & dashboard ikut tagihan bersih.
  const o4 = await order(2); // 1jt belum bayar
  await doReturn(o4, 1);     // sisa 500rb
  const c = await CustomerService.getCustomerDetail(cust.id);
  check('pelanggan: piutang 500rb', c.outstanding === '500000', c.outstanding);
  // Tagihan 1jt + 500rb + 1jt + 1jt = 3,5jt; retur 1jt + 500rb + 500rb + 500rb = 2,5jt.
  check('pelanggan: belanja bersih 3,5jt - 2,5jt retur = 1jt', c.totalSpent === '1000000', c.totalSpent);
  const list = await OrderService.listOrders({ paymentStatus: 'outstanding' });
  check('daftar belum lunas: 1 invoice, piutang toko 500rb', list.total === 1 && list.receivable.outstanding === '500000');
  const dash = await DashboardService.getDashboard({ includePayables: false });
  check('dashboard: piutang 500rb', dash.actions.unpaid.outstanding === '500000' && dash.actions.unpaid.count === 1);
  t = await trial();
  check('saldo Piutang Usaha = piutang di layar', t['1-201'] === 500000, String(t['1-201']));
});
