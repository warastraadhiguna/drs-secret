// Nama member BWL owner utk BV pembelian. Daftar: dipakai form Pembelian
// (purchases.view). Tambah/ubah/nonaktifkan: Pengaturan Toko (store_settings.edit).
const express = require('express');
const BvMemberService = require('../services/BvMemberService');
const asyncHandler = require('../utils/asyncHandler');
const { requireAuth, requirePermission } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get(
  '/',
  requirePermission('purchases', 'view'),
  asyncHandler(async (req, res) => {
    const members = await BvMemberService.listMembers({ includeInactive: req.query.all === '1' });
    res.json({ members });
  })
);

router.post(
  '/',
  requirePermission('store_settings', 'edit'),
  asyncHandler(async (req, res) => {
    const member = await BvMemberService.createMember(req.body || {});
    res.status(201).json({ member });
  })
);

router.put(
  '/:id',
  requirePermission('store_settings', 'edit'),
  asyncHandler(async (req, res) => {
    const member = await BvMemberService.updateMember(req.params.id, req.body || {});
    res.json({ member });
  })
);

module.exports = router;
