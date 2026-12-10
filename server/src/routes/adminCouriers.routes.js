// Kurir toko. Daftar: dipakai form invoice (orders.view). Tambah/ubah/
// nonaktifkan: Pengaturan Toko (store_settings.edit).
const express = require('express');
const CourierService = require('../services/CourierService');
const asyncHandler = require('../utils/asyncHandler');
const { requireAuth, requirePermission } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/',
  requirePermission('orders', 'view'),
  asyncHandler(async (req, res) => {
    const couriers = await CourierService.listCouriers({ includeInactive: req.query.all === '1' });
    res.json({ couriers });
  })
);

router.post(
  '/',
  requirePermission('store_settings', 'edit'),
  asyncHandler(async (req, res) => {
    const courier = await CourierService.createCourier(req.body || {});
    res.status(201).json({ courier });
  })
);

router.put(
  '/:id',
  requirePermission('store_settings', 'edit'),
  asyncHandler(async (req, res) => {
    const courier = await CourierService.updateCourier(req.params.id, req.body || {});
    res.json({ courier });
  })
);

module.exports = router;
