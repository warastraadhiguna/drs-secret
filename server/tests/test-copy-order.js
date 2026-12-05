// Salin/Koreksi invoice: detail invoice memuat semua yang dibutuhkan layar
// Buat Invoice utk menyusun ulang isi yang SAMA (pemetaan di bawah = cerminan
// OrderCreateScreen.copyFrom). Koreksi = void lama + invoice baru bernomor baru.
const { req, check, expectError, base, stockIn, runSuite } = require('./_helpers');
const ProductService = req('services/ProductService');
const CustomerService = req('services/CustomerService');
const BundleService = req('services/BundleService');
const OrderService = req('services/OrderService');

// Sama dgn OrderCreateScreen: paket per bundleGroup, barang per baris,
// diskon baris = discountAmount, diskon total = discountTotal - diskon baris.
function payloadFromDetail(d, priceLevelId) {
  const items = [];
  const seen = new Set();
  let itemDiscount = 0;
  for (const it of d.items) {
    if (it.bundleGroup) {
      if (seen.has(it.bundleGroup)) continue;
      seen.add(it.bundleGroup);
      items.push({ bundleId: it.bundleId, quantity: Number(it.bundleQty), priceLevelId, isIndent: d.items.some((x) => x.bundleGroup === it.bundleGroup && x.fulfillmentStatus === 'pending') });
      continue;
    }
    const disc = Number(it.discountAmount) || 0;
    itemDiscount += disc;
    items.push({
      productId: it.productId, unitId: it.unitId, quantity: Number(it.quantity), isBonus: it.isBonus,
      isIndent: it.fulfillmentStatus === 'pending', priceLevelId: it.isBonus ? undefined : priceLevelId,
      discountType: disc > 0 ? 'rupiah' : undefined, discountValue: disc > 0 ? disc : undefined,
    });
  }
  const totalOnly = Number(d.discountTotal) - itemDiscount;
  return {
    customerId: d.customerId, items, shippingFee: Number(d.shippingFee), shippingMethod: d.shippingMethod,
    shippingAddress: d.shippingAddress, notes: d.notes,
    totalDiscountType: totalOnly > 0 ? 'rupiah' : null, totalDiscountValue: totalOnly > 0 ? totalOnly : 0,
  };
}

const summary = (d) => ({
  totalDue: d.totalDue, subtotal: d.subtotal, discountTotal: d.discountTotal, shippingFee: d.shippingFee,
  bv: d.bvTotal, notes: d.notes, method: d.shippingMethod, address: d.shippingAddress,
  lines: d.items.map((i) => [i.productId, i.unitId, i.quantity, i.isBonus, i.fulfillmentStatus, i.subtotal, i.bundleName || '']),
});

runSuite(async () => {
  const { admin2: user, pcs, level, bca, warehouseId } = await base();
  const [[dus]] = await req('config/db').query(`SELECT id FROM units WHERE name = 'dus'`);
  const mk = async (name, sku, price, stock) => {
    const p = await ProductService.createProduct({ name, sku, baseUnitId: pcs.id, bvPoints: 10 });
    await ProductService.addPrice(p.product.id, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price });
    if (stock) await stockIn(warehouseId, p.product.id, stock, Math.round(price / 2));
    return p.product.id;
  };
  const A = await mk('Serum 9', '#9', 500000, 50);
  const B = await mk('Toner T2', 'T2', 200000, 50);
  const C = await mk('Eye Cream', 'EC', 300000, 0);
  await ProductService.addProductUnit(A, { unitId: dus.id, conversionFactor: 6 });
  await ProductService.addPrice(A, { unitId: dus.id, priceLevelId: level.id, minQtyBase: 0, price: 2800000 });
  const kit = await BundleService.createBundle({ name: 'Twin', price: 650000, items: [{ productId: A, unitId: pcs.id, quantity: 1 }, { productId: B, unitId: pcs.id, quantity: 1 }] });
  const cust = await CustomerService.createCustomer({ name: 'Bu Ani', city: 'Pati', address: 'Jl. Lama 1', userId: user.id });

  const orig = await OrderService.createOrder({
    userId: user.id, userRole: user.role, customerId: cust.id,
    items: [
      { productId: A, unitId: dus.id, quantity: 1, priceLevelId: level.id, discountType: 'rupiah', discountValue: 50000 },
      { bundleId: kit.id, quantity: 2, priceLevelId: level.id },
      { productId: B, unitId: pcs.id, quantity: 1, isBonus: true },
      { productId: C, unitId: pcs.id, quantity: 1, priceLevelId: level.id, isIndent: true },
    ],
    totalDiscountType: 'rupiah', totalDiscountValue: 25000,
    shippingFee: 22000, shippingMethod: 'JNE', shippingAddress: 'Jl. Kirim 9, Pati', notes: 'FREE konsultasi',
  });
  const detail = await OrderService.getOrderDetail(orig.id);
  check('detail memuat unitId, bundleId, bundleQty, status indent', detail.items.every((i) => i.unitId) && detail.items.some((i) => i.bundleId && i.bundleQty === '2.0000') && detail.items.some((i) => i.fulfillmentStatus === 'pending'));

  // Salin -> invoice baru dgn isi identik.
  const copy = await OrderService.createOrder({ userId: user.id, userRole: user.role, ...payloadFromDetail(detail, level.id) });
  const copyDetail = await OrderService.getOrderDetail(copy.id);
  check('salinan: nomor baru', copy.invoiceNumber === orig.invoiceNumber + 1);
  check('salinan: isi & total identik', JSON.stringify(summary(copyDetail)) === JSON.stringify(summary(detail)), `${copyDetail.totalDue} vs ${detail.totalDue}`);

  // Koreksi: ditolak selama ada pembayaran; setelah dibatalkan -> void + salin.
  await OrderService.recordPayment(orig.id, { paymentMethodId: bca.id, amount: 100000, userId: user.id });
  await expectError('koreksi ditolak selama ada pembayaran', () => OrderService.voidOrder(orig.id, { reason: 'Koreksi: ongkir salah', userId: user.id }), 'has_payments');
  for (const p of (await OrderService.getOrderDetail(orig.id)).payments) await OrderService.voidPayment(orig.id, p.id, { reason: 'pindah ke invoice koreksi', userId: user.id });
  const voided = await OrderService.voidOrder(orig.id, { reason: 'Koreksi: ongkir salah', userId: user.id });
  check('invoice lama di-void dgn alasan koreksi', voided.status === 'voided' && voided.voidReason.startsWith('Koreksi'));
  const fixed = payloadFromDetail(voided, level.id);
  fixed.shippingFee = 15000; // yang dibetulkan
  const corrected = await OrderService.createOrder({ userId: user.id, userRole: user.role, ...fixed });
  check('invoice koreksi: total = asli - selisih ongkir 7rb', Number(corrected.totalDue) === Number(detail.totalDue) - 7000, corrected.totalDue);
  check('void invoice tidak menyalin pembayaran', corrected.paymentStatus === 'unpaid');
});
