// Dashboard — ringkasan read-only kondisi toko utk halaman pertama admin
// panel. TIDAK PERNAH menulis apa pun. Satu panggilan = semua angka, supaya
// halaman tidak menembak belasan endpoint terpisah.
//
// Definisi angka sengaja SAMA dgn layar lain supaya tidak ada dua versi
// kebenaran:
// - Penjualan = invoice (channel 'order', status 'completed') per
//   invoice_date — sama dgn Invoice/Pesanan & Rekap BV.
// - Omzet = sales.grand_total (nilai barang, TANPA ongkir — ongkir bukan
//   pendapatan penjualan, lihat OrderService).
// - Laba kotor = sales.gross_profit. Baris indent yang belum dipenuhi masih
//   HPP 0 (lihat OrderService.fulfillIndent), jadi selama ada indent pending
//   di periode itu angkanya SEMENTARA — ditandai lewat pendingIndentValue.
// - Piutang = total_due - amount_paid - return_credit (termasuk ongkir), sama dgn
//   OrderService.listOrders.
//
// Semua SUM() dibungkus decimal.js sebelum dipakai (mysql2 mengembalikan
// agregat sebagai string).
const Decimal = require('decimal.js');
const pool = require('../config/db');
const SupplierPayableService = require('./SupplierPayableService');

const ORDER_WHERE = `s.channel = 'order' AND s.status = 'completed'`;
const SERIES_DAYS = 30;
const TOP_LIMIT = 5;
const LOW_STOCK_LIMIT = 8;

function pad(n) {
  return String(n).padStart(2, '0');
}

function dateStr(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toDateStr(d) {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  return dateStr(d);
}

const rp = (v) => new Decimal(v || 0).toFixed(0);
const bv = (v) => new Decimal(v || 0).toFixed(2);
const qty = (v) => new Decimal(v || 0).toFixed(4);

async function salesTotals(startDate, endDate) {
  const [[row]] = await pool.query(
    `SELECT COUNT(*) AS invoice_count,
            COALESCE(SUM(s.grand_total), 0) AS omzet,
            COALESCE(SUM(s.gross_profit), 0) AS gross_profit,
            COALESCE(SUM(s.bv_total), 0) AS bv,
            COALESCE(SUM(s.shipping_fee), 0) AS shipping
     FROM sales s
     WHERE ${ORDER_WHERE} AND s.invoice_date BETWEEN ? AND ?`,
    [startDate, endDate]
  );
  const [[pending]] = await pool.query(
    `SELECT COALESCE(SUM(si.subtotal), 0) AS value
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE ${ORDER_WHERE} AND s.invoice_date BETWEEN ? AND ? AND si.fulfillment_status = 'pending'`,
    [startDate, endDate]
  );
  return {
    startDate,
    endDate,
    invoiceCount: Number(row.invoice_count),
    omzet: rp(row.omzet),
    grossProfit: rp(row.gross_profit),
    bv: bv(row.bv),
    shipping: rp(row.shipping),
    pendingIndentValue: rp(pending.value),
  };
}

async function dailySeries(startDate, endDate) {
  const [rows] = await pool.query(
    `SELECT s.invoice_date AS d, COUNT(*) AS invoice_count, COALESCE(SUM(s.grand_total), 0) AS omzet
     FROM sales s
     WHERE ${ORDER_WHERE} AND s.invoice_date BETWEEN ? AND ?
     GROUP BY s.invoice_date`,
    [startDate, endDate]
  );
  const byDate = new Map(rows.map((r) => [toDateStr(r.d), r]));
  // Hari tanpa invoice tetap muncul (nilai 0) — grafik harian tidak boleh
  // melompati hari kosong, nanti terlihat seperti jualan tiap hari.
  const days = [];
  const cursor = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  while (cursor <= end) {
    const key = dateStr(cursor);
    const r = byDate.get(key);
    days.push({ date: key, invoiceCount: r ? Number(r.invoice_count) : 0, omzet: rp(r ? r.omzet : 0) });
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

async function actionItems(today) {
  const [[unpaid]] = await pool.query(
    `SELECT COUNT(*) AS cnt,
            COALESCE(SUM(s.total_due - s.amount_paid - s.return_credit), 0) AS outstanding,
            COALESCE(SUM(CASE WHEN s.due_date IS NOT NULL AND s.due_date < ? THEN 1 ELSE 0 END), 0) AS overdue
     FROM sales s
     WHERE ${ORDER_WHERE} AND s.payment_status <> 'paid'`,
    [today]
  );
  const [[toShip]] = await pool.query(
    `SELECT COUNT(*) AS cnt,
            COALESCE(SUM(CASE WHEN s.payment_status = 'paid' THEN 1 ELSE 0 END), 0) AS paid_cnt
     FROM sales s
     WHERE ${ORDER_WHERE} AND s.shipping_status = 'pending'`
  );
  const [[indent]] = await pool.query(
    `SELECT COUNT(DISTINCT s.id) AS cnt
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE ${ORDER_WHERE} AND si.fulfillment_status = 'pending'`
  );
  // Kebutuhan indent per produk vs stok gudang sekarang — "sudah cukup" =
  // stok >= total qty indent produk itu (semua pesanan sekaligus, bukan
  // alokasi per invoice).
  const [indentProducts] = await pool.query(
    `SELECT p.id AS product_id, p.name AS product_name, u.name AS base_unit_name,
            d.demand_qty, COALESCE(b.stock_qty, 0) AS stock_qty
     FROM (SELECT si.product_id, SUM(si.quantity_base) AS demand_qty
           FROM sale_items si JOIN sales s ON s.id = si.sale_id
           WHERE ${ORDER_WHERE} AND si.fulfillment_status = 'pending'
           GROUP BY si.product_id) d
     JOIN products p ON p.id = d.product_id
     JOIN units u ON u.id = p.base_unit_id
     LEFT JOIN (SELECT product_id, SUM(qty_base) AS stock_qty FROM stock_balances GROUP BY product_id) b
       ON b.product_id = d.product_id
     ORDER BY p.name`
  );
  const products = indentProducts.map((r) => ({
    productId: r.product_id,
    productName: r.product_name,
    baseUnitName: r.base_unit_name,
    demandQty: qty(r.demand_qty),
    stockQty: qty(r.stock_qty),
    ready: new Decimal(r.stock_qty).gte(r.demand_qty),
  }));
  return {
    unpaid: { count: Number(unpaid.cnt), outstanding: rp(unpaid.outstanding), overdueCount: Number(unpaid.overdue) },
    toShip: { count: Number(toShip.cnt), paidCount: Number(toShip.paid_cnt) },
    indent: { orderCount: Number(indent.cnt), readyProductCount: products.filter((p) => p.ready).length, products },
  };
}

async function topProducts(startDate, endDate) {
  const [rows] = await pool.query(
    `SELECT p.id AS product_id, p.name AS product_name, u.name AS base_unit_name,
            SUM(si.quantity_base) AS qty_base, SUM(si.subtotal) AS goods_value
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     JOIN products p ON p.id = si.product_id JOIN units u ON u.id = p.base_unit_id
     WHERE ${ORDER_WHERE} AND s.invoice_date BETWEEN ? AND ? AND si.is_bonus = 0
     GROUP BY p.id, p.name, u.name
     ORDER BY goods_value DESC, p.name
     LIMIT ?`,
    [startDate, endDate, TOP_LIMIT]
  );
  return rows.map((r) => ({
    productId: r.product_id,
    productName: r.product_name,
    baseUnitName: r.base_unit_name,
    qtyBase: qty(r.qty_base),
    goodsValue: rp(r.goods_value),
  }));
}

async function topCustomers(startDate, endDate) {
  const [rows] = await pool.query(
    `SELECT s.customer_id, MAX(s.customer_name) AS customer_name, MAX(s.customer_city) AS customer_city,
            COUNT(*) AS invoice_count, SUM(s.grand_total) AS omzet
     FROM sales s
     WHERE ${ORDER_WHERE} AND s.invoice_date BETWEEN ? AND ?
     GROUP BY s.customer_id
     ORDER BY omzet DESC
     LIMIT ?`,
    [startDate, endDate, TOP_LIMIT]
  );
  return rows.map((r) => ({
    customerId: r.customer_id,
    customerName: r.customer_name,
    customerCity: r.customer_city,
    invoiceCount: Number(r.invoice_count),
    omzet: rp(r.omzet),
  }));
}

// Barang aktif (bukan jasa) yang perlu diperhatikan: yang stoknya sudah di
// bawah/sama dgn stok minimum (products.min_stock, kalau diisi) tampil
// PALING ATAS, lalu sisanya urut stok paling sedikit (habis duluan).
const STOCK_JOIN = `LEFT JOIN (SELECT product_id, SUM(qty_base) AS stock_qty FROM stock_balances GROUP BY product_id) b
       ON b.product_id = p.id`;
async function lowStock() {
  const [rows] = await pool.query(
    `SELECT p.id AS product_id, p.name AS product_name, u.name AS base_unit_name, p.min_stock,
            COALESCE(b.stock_qty, 0) AS stock_qty,
            (p.min_stock IS NOT NULL AND COALESCE(b.stock_qty, 0) <= p.min_stock) AS below_min
     FROM products p
     JOIN units u ON u.id = p.base_unit_id
     ${STOCK_JOIN}
     WHERE p.is_active = 1 AND p.is_service = 0
     ORDER BY below_min DESC, stock_qty ASC, p.name
     LIMIT ?`,
    [LOW_STOCK_LIMIT]
  );
  const [[counts]] = await pool.query(
    `SELECT COALESCE(SUM(COALESCE(b.stock_qty, 0) <= 0), 0) AS out_cnt,
            COALESCE(SUM(p.min_stock IS NOT NULL AND COALESCE(b.stock_qty, 0) <= p.min_stock), 0) AS below_cnt,
            COALESCE(SUM(p.min_stock IS NOT NULL), 0) AS monitored_cnt
     FROM products p
     ${STOCK_JOIN}
     WHERE p.is_active = 1 AND p.is_service = 0`
  );
  return {
    outOfStockCount: Number(counts.out_cnt),
    belowMinCount: Number(counts.below_cnt),
    monitoredCount: Number(counts.monitored_cnt),
    products: rows.map((r) => ({
      productId: r.product_id,
      productName: r.product_name,
      baseUnitName: r.base_unit_name,
      stockQty: qty(r.stock_qty),
      minStock: r.min_stock === null ? null : qty(r.min_stock),
      belowMin: !!Number(r.below_min),
    })),
  };
}

// BV pembelian BULAN INI per nama member owner vs target bulanan (kalau ada).
async function memberBvThisMonth(monthStart, today) {
  const [rows] = await pool.query(
    `SELECT bm.id, bm.name, bm.monthly_target, COALESCE(SUM(p.bv_total), 0) AS bv, COUNT(p.id) AS purchase_count
     FROM bv_members bm
     LEFT JOIN purchases p ON p.bv_member_id = bm.id AND p.status = 'completed' AND p.purchase_date BETWEEN ? AND ?
     WHERE bm.is_active = 1
     GROUP BY bm.id, bm.name, bm.monthly_target
     ORDER BY bm.name`,
    [monthStart, today]
  );
  return rows.map((r) => ({
    memberId: r.id, name: r.name, bv: bv(r.bv), purchaseCount: Number(r.purchase_count),
    monthlyTarget: r.monthly_target === null ? null : bv(r.monthly_target),
  }));
}

async function getDashboard({ includePayables, includePurchaseBv = false }) {
  const now = new Date();
  const today = dateStr(now);
  const monthStart = dateStr(new Date(now.getFullYear(), now.getMonth(), 1));
  const lastMonthStart = dateStr(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const lastMonthEnd = dateStr(new Date(now.getFullYear(), now.getMonth(), 0));
  const seriesStart = dateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (SERIES_DAYS - 1)));

  const [todayTotals, monthTotals, lastMonthTotals, series, actions, products, customers, stock] = await Promise.all([
    salesTotals(today, today),
    salesTotals(monthStart, today),
    salesTotals(lastMonthStart, lastMonthEnd),
    dailySeries(seriesStart, today),
    actionItems(today),
    topProducts(monthStart, today),
    topCustomers(monthStart, today),
    lowStock(),
  ]);

  let payables = null;
  if (includePayables) {
    const summary = await SupplierPayableService.getSummary();
    const dues = summary.suppliers.map((s) => s.nearestDue).filter(Boolean).sort();
    payables = {
      totalNet: summary.totalNet,
      supplierCount: summary.suppliers.length,
      openCount: summary.suppliers.reduce((n, s) => n + s.openCount, 0),
      nearestDue: dues[0] || null,
    };
  }

  const memberBv = includePurchaseBv ? await memberBvThisMonth(monthStart, today) : null;

  return {
    today,
    memberBv,
    sales: { today: todayTotals, month: monthTotals, lastMonth: lastMonthTotals },
    dailySeries: series,
    actions,
    topProducts: products,
    topCustomers: customers,
    lowStock: stock,
    payables,
  };
}

module.exports = { getDashboard };
