import { useEffect, useState } from 'react';
import { api } from '../api.js';

// Kurir toko (mis. "Sukiman"). Dipilih di invoice kalau cara kirimnya
// "Kurir"; daftar Invoice bisa difilter per kurir (cek kiriman & ongkir).
// Tidak ada hapus: kurir yang berhenti dinonaktifkan.
const empty = { name: '', phone: '' };

export default function CouriersCard({ onError, onInfo }) {
  const [couriers, setCouriers] = useState([]);
  const [draft, setDraft] = useState(empty);
  const [editId, setEditId] = useState(null);

  function reload() {
    api.listCouriers({ all: true }).then((d) => setCouriers(d.couriers)).catch((err) => onError(err.message));
  }
  useEffect(reload, []);

  function cancel() {
    setEditId(null);
    setDraft(empty);
  }

  async function save(e) {
    e.preventDefault();
    try {
      if (editId) await api.updateCourier(editId, draft);
      else await api.createCourier(draft);
      onInfo(editId ? 'Data kurir diperbarui' : `Kurir "${draft.name.trim()}" ditambahkan`);
      cancel();
      reload();
    } catch (err) {
      onError(err.message);
    }
  }

  async function toggleActive(c) {
    try {
      await api.updateCourier(c.id, { isActive: !c.isActive });
      onInfo(c.isActive ? `Kurir "${c.name}" dinonaktifkan` : `Kurir "${c.name}" diaktifkan lagi`);
      reload();
    } catch (err) {
      onError(err.message);
    }
  }

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Kurir</h3>
      <p style={{ color: '#666', fontSize: 13 }}>
        Nama kurir toko. Saat cara kirim invoice diisi <em>Kurir</em>, pilih nama kurirnya. Di halaman Invoice bisa
        difilter per kurir untuk melihat kiriman & total ongkirnya.
      </p>
      <table style={{ marginBottom: 12 }}>
        <thead><tr><th>Nama</th><th>No. HP</th><th></th></tr></thead>
        <tbody>
          {couriers.map((c) => (
            <tr key={c.id} style={c.isActive ? undefined : { color: '#999' }}>
              <td>{c.name}{!c.isActive && ' (nonaktif)'}</td>
              <td>{c.phone || '-'}</td>
              <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                <button type="button" className="btn-secondary" onClick={() => { setEditId(c.id); setDraft({ name: c.name, phone: c.phone || '' }); }}>Ubah</button>{' '}
                <button type="button" className="btn-secondary" onClick={() => toggleActive(c)}>{c.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>
              </td>
            </tr>
          ))}
          {couriers.length === 0 && <tr><td colSpan={3} style={{ textAlign: 'center', color: '#999', padding: 12 }}>Belum ada kurir</td></tr>}
        </tbody>
      </table>
      <form onSubmit={save} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 8, alignItems: 'end' }}>
        <label style={{ fontSize: 12, fontWeight: 600 }}>Nama kurir
          <input className="input" style={{ width: '100%', boxSizing: 'border-box' }} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="mis. Sukiman" />
        </label>
        <label style={{ fontSize: 12, fontWeight: 600 }}>No. HP
          <input className="input" style={{ width: '100%', boxSizing: 'border-box' }} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder="opsional" />
        </label>
        <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8 }}>
          <button className="btn-primary" type="submit" disabled={!draft.name.trim()}>{editId ? 'Simpan Perubahan' : '+ Tambah Kurir'}</button>
          {editId && <button type="button" className="btn-secondary" onClick={cancel}>Batal</button>}
        </div>
      </form>
    </div>
  );
}
