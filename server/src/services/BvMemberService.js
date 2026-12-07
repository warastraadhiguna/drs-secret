// Nama member BWL milik owner (sementara 3 nama). Belanja ke pusat dicatat
// atas nama salah satunya (purchases.bv_member_id) -> BV pembelian per nama
// dipantau terhadap target poin. Tidak ada hapus: nama yang sudah tidak
// dipakai dinonaktifkan (riwayat pembelian tetap menunjuk ke sana).
const { v4: uuidv4 } = require('uuid');
const Decimal = require('decimal.js');
const pool = require('../config/db');
const HttpError = require('../utils/HttpError');

function mapRow(r) {
  return {
    id: r.id,
    name: r.name,
    memberCode: r.member_code,
    monthlyTarget: r.monthly_target === null ? null : new Decimal(r.monthly_target).toFixed(2),
    isActive: !!r.is_active,
  };
}

async function listMembers({ includeInactive = false } = {}) {
  const [rows] = await pool.query(
    `SELECT * FROM bv_members ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY is_active DESC, name`
  );
  return rows.map(mapRow);
}

function clean({ name, memberCode, monthlyTarget }) {
  const n = String(name || '').trim();
  if (!n) throw new HttpError(400, 'bad_request', 'Nama member wajib diisi');
  if (n.length > 100) throw new HttpError(400, 'bad_request', 'Nama member maksimal 100 karakter');
  let target = null;
  if (monthlyTarget !== undefined && monthlyTarget !== null && monthlyTarget !== '') {
    const t = Number(monthlyTarget);
    if (!Number.isFinite(t) || t < 0) throw new HttpError(400, 'bad_request', 'Target BV harus angka >= 0');
    target = t > 0 ? new Decimal(t).toFixed(2) : null;
  }
  return { name: n, memberCode: String(memberCode || '').trim() || null, target };
}

async function rejectDuplicate(name, exceptId = null) {
  const [[dup]] = await pool.query(`SELECT id FROM bv_members WHERE name = ? AND id <> ?`, [name, exceptId || '']);
  if (dup) throw new HttpError(409, 'duplicate_member', `Nama member "${name}" sudah ada`);
}

async function createMember(input) {
  const c = clean(input);
  await rejectDuplicate(c.name);
  const id = uuidv4();
  await pool.query(
    `INSERT INTO bv_members (id, name, member_code, monthly_target) VALUES (?, ?, ?, ?)`,
    [id, c.name, c.memberCode, c.target]
  );
  const [[row]] = await pool.query(`SELECT * FROM bv_members WHERE id = ?`, [id]);
  return mapRow(row);
}

async function updateMember(id, input) {
  const [[current]] = await pool.query(`SELECT * FROM bv_members WHERE id = ?`, [id]);
  if (!current) throw new HttpError(404, 'member_not_found', 'Member tidak ditemukan');
  const c = clean({ name: current.name, memberCode: current.member_code, monthlyTarget: current.monthly_target, ...input });
  await rejectDuplicate(c.name, id);
  const isActive = input.isActive === undefined ? current.is_active : input.isActive ? 1 : 0;
  await pool.query(
    `UPDATE bv_members SET name = ?, member_code = ?, monthly_target = ?, is_active = ? WHERE id = ?`,
    [c.name, c.memberCode, c.target, isActive, id]
  );
  const [[row]] = await pool.query(`SELECT * FROM bv_members WHERE id = ?`, [id]);
  return mapRow(row);
}

module.exports = { listMembers, createMember, updateMember };
