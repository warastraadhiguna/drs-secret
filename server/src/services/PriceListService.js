// Daftar harga utk pelanggan (PDF dibuat di browser, lihat
// pos-admin/src/utils/priceListPdf.js). Read-only.
//
// Isinya SENGAJA cuma yang boleh dilihat pelanggan: kode, nama, satuan,
// harga jual per level, BV. TIDAK ADA harga beli / HPP / stok.
//
// - Produk aktif & bukan jasa, dikelompokkan per kategori (kategori nonaktif
//   / tanpa kategori masuk "Lainnya").
// - Satu baris per satuan produk yang punya harga di salah satu level yang
//   diminta; satuan tanpa harga sama sekali dilewati (belum dijual di level
//   itu — jangan dicetak "Rp0").
// - Harga bertingkat (min_qty_base): tier terendah = harga utama, tier lain
//   ikut sebagai daftar "mulai qty X". Dibulatkan ke rupiah sama spt invoice.
// - BV per satuan = products.bv_points (per base unit) x konversi — rumus
//   yang sama dgn OrderService.computeOrder.
// - Paket promo aktif (opsional): harga paket, isi, BV paket (bundles.bv_points
//   atau, kalau NULL, jumlah BV isinya — sama dgn OrderService.expandBundle).
const Decimal = require('decimal.js');
const pool = require('../config/db');
const HttpError = require('../utils/HttpError');
const StoreSettingsService = require('./StoreSettingsService');
const PricingSettingsService = require('./PricingSettingsService');

const UNCATEGORIZED = 'Lainnya';

const rp = (v) => new Decimal(v || 0).toFixed(0);
const bv = (v) => new Decimal(v || 0).toFixed(2);

async function getHeader() {
  const s = await StoreSettingsService.getSettings();
  return {
    storeName: s.store_name,
    storeAddress: s.store_address,
    storePhone: s.store_phone,
    footerNote: s.invoice_footer_note,
    logo: s.invoice_logo,
  };
}

// Catatan PPN di kaki daftar harga — supaya pelanggan tahu harga yang
// tercetak sudah/belum termasuk PPN (logika sama dgn
// SalesService.getEffectivePpnSettings: non-PKP = PPN mati).
async function getPpnNote() {
  const [ppn, store] = await Promise.all([PricingSettingsService.getSettings(), StoreSettingsService.getSettings()]);
  if (store.tax_mode === 'non_pkp' || !ppn.ppn_enabled) return null;
  const rate = Number(ppn.ppn_rate);
  return ppn.ppn_mode === 'included'
    ? `Harga sudah termasuk PPN ${rate}%.`
    : `Harga belum termasuk PPN ${rate}%.`;
}

async function getPriceList({ priceLevelIds, categoryId = null, includeBundles = true } = {}) {
  const ids = (Array.isArray(priceLevelIds) ? priceLevelIds : String(priceLevelIds || '').split(','))
    .map((s) => String(s).trim())
    .filter(Boolean);
  if (ids.length === 0) throw new HttpError(400, 'bad_request', 'Pilih minimal satu level harga');

  const [levels] = await pool.query(`SELECT id, name FROM price_levels WHERE id IN (?)`, [ids]);
  if (levels.length !== new Set(ids).size) throw new HttpError(400, 'bad_request', 'Level harga tidak ditemukan');
  // Urutan kolom ikut urutan pilihan user, bukan urutan DB.
  const priceLevels = ids.map((id) => levels.find((l) => l.id === id)).filter(Boolean);

  const productWhere = ['p.is_active = 1', 'p.is_service = 0'];
  const productParams = [];
  if (categoryId) {
    productWhere.push('p.category_id = ?');
    productParams.push(categoryId);
  }

  const [rows] = await pool.query(
    `SELECT p.id AS product_id, p.sku, p.name AS product_name, p.bv_points,
            c.id AS category_id, c.name AS category_name, c.is_active AS category_active,
            pu.unit_id, u.name AS unit_name, pu.conversion_factor, pu.is_base_unit,
            pp.price_level_id, pp.min_qty_base, pp.price
     FROM products p
     LEFT JOIN product_categories c ON c.id = p.category_id
     JOIN product_units pu ON pu.product_id = p.id
     JOIN units u ON u.id = pu.unit_id
     JOIN product_prices pp ON pp.product_id = p.id AND pp.unit_id = pu.unit_id AND pp.price_level_id IN (?)
     WHERE ${productWhere.join(' AND ')}
     ORDER BY p.name, pu.conversion_factor, pp.min_qty_base`,
    [ids, ...productParams]
  );

  // category -> product -> unit -> level -> tiers
  const categories = new Map();
  for (const r of rows) {
    const catKey = r.category_id && r.category_active ? r.category_id : UNCATEGORIZED;
    if (!categories.has(catKey)) {
      categories.set(catKey, { id: catKey === UNCATEGORIZED ? null : catKey, name: catKey === UNCATEGORIZED ? UNCATEGORIZED : r.category_name, products: new Map() });
    }
    const cat = categories.get(catKey);
    if (!cat.products.has(r.product_id)) {
      cat.products.set(r.product_id, { id: r.product_id, sku: r.sku, name: r.product_name, bvPerBase: r.bv_points, units: new Map() });
    }
    const prod = cat.products.get(r.product_id);
    if (!prod.units.has(r.unit_id)) {
      prod.units.set(r.unit_id, {
        unitId: r.unit_id,
        unitName: r.unit_name,
        conversionFactor: new Decimal(r.conversion_factor).toFixed(4),
        isBaseUnit: !!r.is_base_unit,
        bvPoints: bv(new Decimal(r.bv_points || 0).mul(r.conversion_factor)),
        prices: {},
      });
    }
    const unit = prod.units.get(r.unit_id);
    (unit.prices[r.price_level_id] ||= []).push({ minQtyBase: new Decimal(r.min_qty_base).toFixed(4), price: rp(r.price) });
  }

  const categoryList = [...categories.values()]
    .map((c) => ({
      id: c.id,
      name: c.name,
      products: [...c.products.values()].map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        units: [...p.units.values()],
      })),
    }))
    // "Lainnya" selalu di akhir, sisanya urut nama.
    .sort((a, b) => (a.id === null) - (b.id === null) || a.name.localeCompare(b.name, 'id'));

  let bundles = [];
  if (includeBundles && !categoryId) {
    const [bundleRows] = await pool.query(
      `SELECT id, code, name, price, bv_points, notes FROM bundles WHERE is_active = 1 ORDER BY name`
    );
    if (bundleRows.length > 0) {
      const [items] = await pool.query(
        `SELECT bi.bundle_id, bi.quantity, p.name AS product_name, p.bv_points, u.name AS unit_name, pu.conversion_factor
         FROM bundle_items bi
         JOIN products p ON p.id = bi.product_id
         JOIN units u ON u.id = bi.unit_id
         JOIN product_units pu ON pu.product_id = bi.product_id AND pu.unit_id = bi.unit_id
         WHERE bi.bundle_id IN (?)
         ORDER BY bi.sort_order, p.name`,
        [bundleRows.map((b) => b.id)]
      );
      bundles = bundleRows.map((b) => {
        const own = items.filter((i) => i.bundle_id === b.id);
        const contentBv = own.reduce(
          (sum, i) => sum.plus(new Decimal(i.bv_points || 0).mul(i.conversion_factor).mul(i.quantity)),
          new Decimal(0)
        );
        return {
          id: b.id,
          code: b.code,
          name: b.name,
          price: rp(b.price),
          bvPoints: bv(b.bv_points === null ? contentBv : b.bv_points),
          notes: b.notes,
          items: own.map((i) => ({ productName: i.product_name, quantity: new Decimal(i.quantity).toFixed(4), unitName: i.unit_name })),
        };
      });
    }
  }

  const [header, ppnNote] = await Promise.all([getHeader(), getPpnNote()]);
  return { header, ppnNote, priceLevels, categories: categoryList, bundles };
}

// Pilihan utk dialog cetak — disajikan lewat jalur daftar harga sendiri
// (izin products.edit) karena /price-levels & /categories butuh izin lain
// yang belum tentu dimiliki semua yang boleh membuka halaman Produk.
async function getOptions() {
  const [levels] = await pool.query(`SELECT id, name FROM price_levels ORDER BY name`);
  const [categories] = await pool.query(
    `SELECT id, name FROM product_categories WHERE is_active = 1 ORDER BY name`
  );
  const [[bundleCount]] = await pool.query(`SELECT COUNT(*) AS cnt FROM bundles WHERE is_active = 1`);
  return { priceLevels: levels, categories, activeBundleCount: Number(bundleCount.cnt) };
}

module.exports = { getPriceList, getOptions };
