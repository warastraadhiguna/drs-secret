// Nama kurir toko: cara kirim "Kurir" menyebut kurir yang mana (Sukiman, ...),
// bisa diganti saat pengiriman, dan invoice bisa difilter per kurir.
const { req, check, expectError, base, stockIn, runSuite } = require('./_helpers');
const ProductService = req('services/ProductService');
const CustomerService = req('services/CustomerService');
const OrderService = req('services/OrderService');
const CourierService = req('services/CourierService');

runSuite(async () => {
  const { admin2: user, pcs, level, warehouseId } = await base();
  const p = (await ProductService.createProduct({ name: 'Toner T2 50ml', sku: 'T2-50', baseUnitId: pcs.id })).product;
  await ProductService.addPrice(p.id, { unitId: pcs.id, priceLevelId: level.id, minQtyBase: 0, price: 495000 });
  await stockIn(warehouseId, p.id, 10, 300000);
  const cust = await CustomerService.createCustomer({ name: 'Mrs. Fong', city: 'Semarang', userId: user.id });

  const sukiman = await CourierService.createCourier({ name: 'Sukiman', phone: '0812' });
  const budi = await CourierService.createCourier({ name: 'Budi' });
  await expectError('nama kurir dobel ditolak', () => CourierService.createCourier({ name: 'Sukiman' }), 'duplicate_courier');
  check('2 kurir aktif', (await CourierService.listCouriers()).length === 2);

  const order = (extra) => OrderService.createOrder({
    userId: user.id, userRole: user.role, customerId: cust.id, shippingFee: 10000,
    items: [{ productId: p.id, unitId: pcs.id, quantity: 1, priceLevelId: level.id }], ...extra,
  });

  const o1 = await order({ shippingMethod: 'Kurir', courierId: sukiman.id });
  check('invoice kurir: tersimpan nama Sukiman', o1.courierName === 'Sukiman' && o1.courierId === sukiman.id);
  const o2 = await order({ shippingMethod: 'JNE', courierId: sukiman.id });
  check('cara kirim JNE: kurir diabaikan', o2.courierId === null && o2.courierName === null);
  const o3 = await order({ shippingMethod: 'Kurir', courierId: budi.id });

  let d = await OrderService.updateShipping(o3.id, { courierId: sukiman.id, shippingStatus: 'shipped', userId: user.id });
  check('ganti kurir saat kirim: Budi -> Sukiman', d.courierName === 'Sukiman' && d.shippingStatus === 'shipped');
  d = await OrderService.updateShipping(o1.id, { shippingMethod: 'Ambil sendiri', userId: user.id });
  check('ganti jadi Ambil sendiri: kurir dikosongkan', d.courierId === null);

  const list = await OrderService.listOrders({ courierId: sukiman.id });
  check('filter invoice per kurir: 1 (o3)', list.total === 1 && list.orders[0].id === o3.id && list.orders[0].courierName === 'Sukiman');
  check('ringkasan ongkir kurir: 10.000', list.summary.shippingFee === '10000', list.summary.shippingFee);
  check('ringkasan & baris membawa BV', list.summary.bvTotal === '0.00' && list.orders[0].bvTotal === '0.00');

  // Kurir nonaktif: tidak bisa dipilih utk kiriman baru, tapi yang lama tetap.
  await CourierService.updateCourier(budi.id, { isActive: false });
  await expectError('kurir nonaktif ditolak', () => order({ shippingMethod: 'Kurir', courierId: budi.id }), 'invalid_courier');
  const o4 = await order({ shippingMethod: 'Kurir', courierId: sukiman.id });
  await CourierService.updateCourier(sukiman.id, { isActive: false });
  d = await OrderService.updateShipping(o4.id, { trackingNumber: '-', userId: user.id });
  check('kurir yg sudah tersimpan tetap walau kini nonaktif', d.courierName === 'Sukiman');
  check('daftar default hanya yg aktif', (await CourierService.listCouriers()).length === 0 && (await CourierService.listCouriers({ includeInactive: true })).length === 2);
});
