// Kurir toko (mis. "Sukiman"). Dipilih di invoice kalau cara kirimnya
// "Kurir" (sales.courier_id). Tidak ada hapus: kurir yang berhenti
// dinonaktifkan, riwayat kirimannya tetap.
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/db');
const HttpError = require('../utils/HttpError');

// Cara kirim yang memakai kurir toko -> wajib/boleh menyebut nama kurir.
function isCourierMethod(method) {
  return /kurir/i.test(String(method || ''));
}

function mapRow(r) {
  return { id: r.id, name: r.name, phone: r.phone, isActive: !!r.is_active };
}

async function listCouriers({ includeInactive = false } = {}) {
  const [rows] = await pool.query(
    `SELECT * FROM couriers ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY is_active DESC, name`
  );
  return rows.map(mapRow);
}

function clean({ name, phone }) {
  const n = String(name || '').trim();
  if (!n) throw new HttpError(400, 'bad_request', 'Nama kurir wajib diisi');
  if (n.length > 100) throw new HttpError(400, 'bad_request', 'Nama kurir maksimal 100 karakter');
  return { name: n, phone: String(phone || '').trim().slice(0, 30) || null };
}

async function rejectDuplicate(name, exceptId = null) {
  const [[dup]] = await pool.query(`SELECT id FROM couriers WHERE name = ? AND id <> ?`, [name, exceptId || '']);
  if (dup) throw new HttpError(409, 'duplicate_courier', `Kurir "${name}" sudah ada`);
}

async function createCourier(input) {
  const c = clean(input);
  await rejectDuplicate(c.name);
  const id = uuidv4();
  await pool.query(`INSERT INTO couriers (id, name, phone) VALUES (?, ?, ?)`, [id, c.name, c.phone]);
  const [[row]] = await pool.query(`SELECT * FROM couriers WHERE id = ?`, [id]);
  return mapRow(row);
}

async function updateCourier(id, input) {
  const [[current]] = await pool.query(`SELECT * FROM couriers WHERE id = ?`, [id]);
  if (!current) throw new HttpError(404, 'courier_not_found', 'Kurir tidak ditemukan');
  const c = clean({ name: current.name, phone: current.phone, ...input });
  await rejectDuplicate(c.name, id);
  const isActive = input.isActive === undefined ? current.is_active : input.isActive ? 1 : 0;
  await pool.query(`UPDATE couriers SET name = ?, phone = ?, is_active = ? WHERE id = ?`, [c.name, c.phone, isActive, id]);
  const [[row]] = await pool.query(`SELECT * FROM couriers WHERE id = ?`, [id]);
  return mapRow(row);
}

// Dipakai OrderService: courierId hanya disimpan kalau cara kirimnya kurir.
// `currentId` = kurir yg sudah tersimpan (boleh tetap walau sudah nonaktif).
async function resolveCourierId(conn, { method, courierId, currentId = null }) {
  if (!isCourierMethod(method) || !courierId) return null;
  if (courierId === currentId) return courierId;
  const [[row]] = await conn.query(`SELECT is_active FROM couriers WHERE id = ?`, [courierId]);
  if (!row || !row.is_active) throw new HttpError(400, 'invalid_courier', 'Kurir tidak valid atau sudah nonaktif');
  return courierId;
}

module.exports = { isCourierMethod, listCouriers, createCourier, updateCourier, resolveCourierId };
