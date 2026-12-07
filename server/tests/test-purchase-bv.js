// BV PEMBELIAN per nama member owner: belanja ke BWL pusat atas nama salah
// satu member -> BV disnapshot di nota, direkap per nama/bulan/produk
// (Rekap BV) & bulan ini vs target (Dashboard). Void tidak dihitung.
const { req, pool, check, expectError, base, dateStr, runSuite } = require('./_helpers');
const BvMemberService = req('services/BvMemberService');
const PurchaseService = req('services/PurchaseService');
const PurchaseDraftService = req('services/PurchaseDraftService');
const SupplierService = req('services/SupplierService');
const ProductService = req('services/ProductService');
const ReportService = req('services/ReportService');
const DashboardService = req('services/DashboardService');
const { v4: uuidv4 } = require('uuid');

runSuite(async () => {
  const { admin2, pcs } = await base();
  const today = dateStr();
  const monthStart = today.slice(0, 8) + '01';

  // Nama member
  const elsje = await BvMemberService.createMember({ name: 'Elsje', memberCode: 'ID001', monthlyTarget: 200 });
  const nama2 = await BvMemberService.createMember({ name: 'Nama Kedua' });
  const nama3 = await BvMemberService.createMember({ name: 'Nama Ketiga', monthlyTarget: '' });
  check('3 nama member, target opsional', (await BvMemberService.listMembers()).length === 3 && elsje.monthlyTarget === '200.00' && nama2.monthlyTarget === null);
  await expectError('nama dobel ditolak', () => BvMemberService.createMember({ name: 'Elsje' }), 'duplicate_member');

  // Produk: Serum BV 60/pcs; Eye Mask BV 3/lembar, dibeli per box isi 10.
  const sup = await SupplierService.createSupplier({ name: 'BWL Pusat' });
  const serum = (await ProductService.createProduct({ name: 'Refining Serum 9 90ml', sku: '#9-90', baseUnitId: pcs.id, bvPoints: 60 })).product;
  const [[lembar]] = await pool.query(`SELECT id FROM units WHERE name = 'lembar'`).then(async ([r]) => {
    if (r.length) return [r];
    const id = uuidv4();
    await pool.query(`INSERT INTO units (id, name) VALUES (?, 'lembar')`, [id]);
    return [[{ id }]];
  });
  let [[box]] = await pool.query(`SELECT id FROM units WHERE name = 'box'`);
  if (!box) { box = { id: uuidv4() }; await pool.query(`INSERT INTO units (id, name) VALUES (?, 'box')`, [box.id]); }
  const mask = (await ProductService.createProduct({ name: 'Vitalising Eye Mask', sku: 'VEM', baseUnitId: lembar.id, bvPoints: 3 })).product;
  await pool.query(`INSERT INTO product_units (id, product_id, unit_id, conversion_factor, is_base_unit) VALUES (?, ?, ?, 10, 0)`, [uuidv4(), mask.id, box.id]);

  const buy = (bvMemberId, items, date = today) => PurchaseService.createPurchase({
    supplierId: sup.id, purchaseDate: date, paymentType: 'cash', userId: admin2.id, bvMemberId, items,
  });

  const p1 = await buy(elsje.id, [
    { productId: serum.id, unitId: pcs.id, quantity: 2, costPerUnit: 1500000 },
    { productId: mask.id, unitId: box.id, quantity: 3, costPerUnit: 600000 },
  ]);
  check('BV nota: 2x60 + 3 box x 10 x 3 = 210', p1.bvTotal === '210.00', p1.bvTotal);
  const p2 = await buy(nama2.id, [{ productId: serum.id, unitId: pcs.id, quantity: 1, costPerUnit: 1500000, bvPerUnit: 45 }]);
  check('BV bisa ditimpa per satuan (promo pusat): 45', p2.bvTotal === '45.00');
  const p3 = await buy(null, [{ productId: serum.id, unitId: pcs.id, quantity: 1, costPerUnit: 1500000 }]);
  check('tanpa nama: BV tetap disnapshot (utk peringatan)', p3.bvTotal === '60.00');
  const pVoid = await buy(nama2.id, [{ productId: serum.id, unitId: pcs.id, quantity: 1, costPerUnit: 1500000 }]);
  await PurchaseService.voidPurchase({ purchaseId: pVoid.id, reason: 'salah input', userId: admin2.id });

  const detail = await PurchaseService.getPurchaseDetail(p1.id);
  check('detail pembelian: atas nama Elsje, BV per baris', detail.bv_member_name === 'Elsje' && detail.items.map((i) => Number(i.bv_points)).sort((a, b) => a - b).join(',') === '90,120');
  const list = await PurchaseService.listPurchases({});
  check('daftar pembelian membawa nama & BV', list.purchases.find((p) => p.id === p1.id).bv_member_name === 'Elsje');

  // Member nonaktif tidak bisa dipakai, tapi riwayat tetap.
  await BvMemberService.updateMember(nama3.id, { isActive: false });
  await expectError('member nonaktif ditolak', () => buy(nama3.id, [{ productId: serum.id, unitId: pcs.id, quantity: 1, costPerUnit: 1 }]), 'invalid_bv_member');
  check('daftar default hanya yg aktif', (await BvMemberService.listMembers()).length === 2 && (await BvMemberService.listMembers({ includeInactive: true })).length === 3);

  // Rekap BV
  const r = await ReportService.getBvRecap(monthStart, today, { includePurchases: true });
  const by = Object.fromEntries(r.purchases.members.map((m) => [m.name, m]));
  check('rekap: Elsje 210 (target 200), Nama Kedua 45 (void tidak dihitung)', by.Elsje.bv === '210.00' && by.Elsje.monthlyTarget === '200.00' && by['Nama Kedua'].bv === '45.00' && by['Nama Kedua'].purchaseCount === 1);
  check('rekap: member nonaktif tanpa pembelian disembunyikan', !by['Nama Ketiga']);
  check('rekap: total BV pembelian 255', r.purchases.totalBv === '255.00');
  check('rekap: peringatan 1 nota ber-BV tanpa nama (60)', r.purchases.unassignedCount === 1 && r.purchases.unassignedBv === '60.00');
  const maskRow = r.purchases.products.find((p) => p.productId === mask.id);
  check('rekap per produk: Eye Mask 30 lembar, BV 90', maskRow.memberId === elsje.id && Number(maskRow.qtyBase) === 30 && maskRow.bv === '90.00');
  check('rekap per bulan per nama', r.purchases.months.length === 2);
  const noPurch = await ReportService.getBvRecap(monthStart, today);
  check('tanpa izin pembelian: BV pembelian tidak ikut', noPurch.purchases === null);

  // Dashboard bulan ini
  const d = await DashboardService.getDashboard({ includePayables: false, includePurchaseBv: true });
  check('dashboard: BV bulan ini per nama aktif', d.memberBv.length === 2 && d.memberBv.find((m) => m.name === 'Elsje').bv === '210.00');
  const d2 = await DashboardService.getDashboard({ includePayables: false });
  check('dashboard tanpa izin: tidak ada BV pembelian', d2.memberBv === null);

  // Draft ikut menyimpan nama & BV per satuan
  const draft = await PurchaseDraftService.createDraft({
    userId: admin2.id, supplierId: sup.id, paymentType: 'cash', bvMemberId: elsje.id,
    items: [{ productId: serum.id, unitId: pcs.id, quantity: 1, costPerUnit: 1500000, bvPerUnit: 50 }],
  });
  const saved = (await PurchaseDraftService.listDrafts()).find((x) => x.id === draft.id);
  check('draft: nama member & BV per satuan tersimpan', saved.bvMemberId === elsje.id && saved.items[0].bvPerUnit === 50);
});
