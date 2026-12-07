const express = require('express');
const ReportService = require('../services/ReportService');
const DashboardService = require('../services/DashboardService');
const AuthService = require('../services/AuthService');
const asyncHandler = require('../utils/asyncHandler');
const { requireAuth, requirePermission } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth, requirePermission('reports', 'view'));

// GET /api/admin/reports/daily-sales?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD —
// read-only, tidak menyentuh logic transaksi sama sekali. Rentang inklusif
// di kedua ujung (WHERE DATE(created_at) BETWEEN startDate AND endDate).
router.get(
  '/daily-sales',
  asyncHandler(async (req, res) => {
    const report = await ReportService.getDailySalesReport(req.query.startDate, req.query.endDate);
    res.json({ report });
  })
);

// GET /api/admin/reports/transactions?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD —
// daftar nota dalam rentang tanggal (termasuk voided). Detail per-nota dipakai
// endpoint GET /api/sales/:id yang sudah ada (sama seperti dipakai kasir).
router.get(
  '/transactions',
  asyncHandler(async (req, res) => {
    const report = await ReportService.getTransactionsReport(req.query.startDate, req.query.endDate);
    res.json({ report });
  })
);

// GET /api/admin/reports/bv?startDate=&endDate= — rekap poin BV invoice.
router.get(
  '/bv',
  asyncHandler(async (req, res) => {
    // BV pembelian (atas nama member owner) cuma ikut kalau role ini juga
    // boleh melihat pembelian — sama pola dgn utang supplier di dashboard.
    const { isSuperadmin, permissions } = await AuthService.getRolePermissions(req.user.role);
    const includePurchases = isSuperadmin || permissions.some((p) => p.module === 'purchases' && p.action === 'view');
    const report = await ReportService.getBvRecap(req.query.startDate, req.query.endDate, { includePurchases });
    res.json({ report });
  })
);

// GET /api/admin/reports/dashboard — ringkasan halaman pertama admin panel.
// Utang supplier cuma ikut kalau role ini juga boleh supplier_payments.view
// (dicek live, sama seperti requirePermission) — dashboard tidak boleh jadi
// jalan pintas melihat data yang menunya sendiri tertutup.
router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const { isSuperadmin, permissions } = await AuthService.getRolePermissions(req.user.role);
    const includePayables =
      isSuperadmin || permissions.some((p) => p.module === 'supplier_payments' && p.action === 'view');
    const includePurchaseBv =
      isSuperadmin || permissions.some((p) => p.module === 'purchases' && p.action === 'view');
    const dashboard = await DashboardService.getDashboard({ includePayables, includePurchaseBv });
    res.json({ dashboard });
  })
);

module.exports = router;
