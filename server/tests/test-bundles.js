// Paket promo: pembagian harga & BV ke isi, stok, jurnal, HPP, nonaktif, void.
const { req, check, expectError, trial, stockOf, base, stockIn, runSuite } = require('./_helpers');
const ProductService = req('services/ProductService');
const CustomerService = req('services/CustomerService');
const BundleService = req('services/BundleService');
const OrderService = req('services/OrderService');

runSuite(async () => {
  const { admin2: user, pcs, level, warehouseId } = await base();
  async function mk(name, sku, price, cost, bv, stock) {
    const p = await ProductService.createProduct({ name, sku, baseUnitId: pcs.id, bvPoints: bv });
    if (price) await ProductService.addPrice(p.product.id, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price });
    await stockIn(warehouseId, p.product.id, stock, cost);
    return p.product.id;
  }
  const p7 = await mk('C15 Essence 7', '#7', 500000, 350000, 20, 10);
  const p5 = await mk('Sunscreen 5', '#5', 300000, 200000, 10, 10);
  const booster = await mk('Booster Essence', 'BO', null, 100000, 0, 10);

  const twin = await BundleService.createBundle({
    code: 'TWIN75', name: 'Promo Twin #7 + #5', price: 700000,
    items: [{ productId: p7, unitId: pcs.id, quantity: 1 }, { productId: p5, unitId: pcs.id, quantity: 1 }],
  });
  check('paket dibuat', twin.items.length === 2 && twin.normalTotal === '800000' && twin.costTotal === '550000', `${twin.normalTotal}/${twin.costTotal}`);
  check('BV paket otomatis = 30', twin.effectiveBv === '30.00', twin.effectiveBv);
  const freeBooster = await BundleService.createBundle({
    name: 'Promo Biosc free Booster', price: 300000, bvPoints: 25,
    items: [{ productId: p5, unitId: pcs.id, quantity: 1 }, { productId: booster, unitId: pcs.id, quantity: 1 }],
  });
  check('paket isi tanpa harga normal ditandai', freeBooster.missingNormalPrice === true);

  const cust = await CustomerService.createCustomer({ name: 'Uji Paket', city: 'Kudus', userId: user.id });
  const items = [
    { clientKey: 'a', bundleId: twin.id, quantity: 2, priceLevelId: level.id },
    { clientKey: 'b', productId: p5, unitId: pcs.id, quantity: 1, priceLevelId: level.id },
    { clientKey: 'c', bundleId: freeBooster.id, quantity: 1, priceLevelId: level.id },
  ];
  const q = await OrderService.previewOrder({ items, shippingFee: 10000 });
  const qb = q.items.find((i) => i.clientKey === 'a');
  check('preview: paket jadi 1 item', q.items.length === 3 && qb.isBundle && qb.components.length === 2);
  check('preview: subtotal paket 1.400.000', qb.subtotal === '1400000', qb.subtotal);
  check('preview: alokasi 875rb/525rb', qb.components[0].allocated === '875000' && qb.components[1].allocated === '525000');
  check('preview: total 2.010.000', q.totalDue === '2010000', q.totalDue);
  check('preview: BV 95', q.bvTotal === '95.00', q.bvTotal);

  const o = await OrderService.createOrder({ userId: user.id, userRole: user.role, customerId: cust.id, items, shippingFee: 10000 });
  check('invoice tersimpan', o.totalDue === '2010000');
  check('stok #7=8, #5=6, booster=9', (await stockOf(p7)) === 8 && (await stockOf(p5)) === 6 && (await stockOf(booster)) === 9);
  check('detail: 5 baris, 2 grup paket', o.items.length === 5 && new Set(o.items.filter((i) => i.bundleGroup).map((i) => i.bundleGroup)).size === 2);
  check('detail: urutan sesuai input', o.items.map((i) => i.bundleName || i.productName).join('|') === 'Promo Twin #7 + #5|Promo Twin #7 + #5|Sunscreen 5|Promo Biosc free Booster|Promo Biosc free Booster');
  const fb = o.items.filter((i) => i.bundleName === 'Promo Biosc free Booster');
  check('tanpa harga normal -> sebanding HPP (200rb:100rb)', fb[0].subtotal === '200000' && fb[1].subtotal === '100000');
  check('BV paket override dibagi, jumlah 25', Number(fb[0].bvPoints) + Number(fb[1].bvPoints) === 25);
  const t = await trial();
  check('jurnal: Penjualan 2jt, HPP 1,6jt', t['4-101'] === -2000000 && t['5-101'] === 1600000, `${t['4-101']} / ${t['5-101']}`);

  await BundleService.updateBundle(twin.id, { price: 500000 });
  await expectError('paket di bawah HPP ditolak', () => OrderService.createOrder({
    userId: user.id, userRole: user.role, customerId: cust.id, items: [{ bundleId: twin.id, quantity: 1, priceLevelId: level.id }],
  }), 'below_cost');
  await expectError('qty paket pecahan ditolak', () => OrderService.previewOrder({ items: [{ bundleId: twin.id, quantity: 1.5 }] }), 'bad_request');
  await BundleService.updateBundle(twin.id, { isActive: false });
  await expectError('paket nonaktif ditolak', () => OrderService.previewOrder({ items: [{ bundleId: twin.id, quantity: 1, priceLevelId: level.id }] }), 'bundle_inactive');
  check('ubah harga paket tidak mengubah invoice lama', (await OrderService.getOrderDetail(o.id)).items[0].bundlePrice === '700000');

  await OrderService.voidOrder(o.id, { reason: 'uji', userId: user.id });
  check('void: stok kembali 10/10/10', (await stockOf(p7)) === 10 && (await stockOf(p5)) === 10 && (await stockOf(booster)) === 10);
  const nz = Object.entries(await trial()).filter(([, v]) => Math.abs(v) > 0.0001);
  check('void: semua akun nol', nz.length === 0, JSON.stringify(nz));
});
