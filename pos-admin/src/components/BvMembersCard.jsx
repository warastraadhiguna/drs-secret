import { useEffect, useState } from 'react';
import { api } from '../api.js';

// Nama member BWL milik owner (sementara 3 nama). Pembelian ke pusat dicatat
// "atas nama" salah satunya -> BV-nya direkap per nama (Rekap Poin BV) &
// dibandingkan dgn target bulanan. Tidak ada hapus: nama lama dinonaktifkan
// (riwayat pembelian tetap menunjuk ke sana).
const empty = { name: '', memberCode: '', monthlyTarget: '' };

export default function BvMembersCard({ onError, onInfo }) {
  const [members, setMembers] = useState([]);
  const [draft, setDraft] = useState(empty);
  const [editId, setEditId] = useState(null);

  function reload() {
    api.listBvMembers({ all: true }).then((d) => setMembers(d.members)).catch((err) => onError(err.message));
  }
  useEffect(reload, []);

  function startEdit(m) {
    setEditId(m.id);
    setDraft({ name: m.name, memberCode: m.memberCode || '', monthlyTarget: m.monthlyTarget === null ? '' : String(Number(m.monthlyTarget)) });
  }
  function cancel() {
    setEditId(null);
    setDraft(empty);
  }

  async function save(e) {
    e.preventDefault();
    try {
      if (editId) await api.updateBvMember(editId, draft);
      else await api.createBvMember(draft);
      onInfo(editId ? 'Nama member diperbarui' : `Nama member "${draft.name.trim()}" ditambahkan`);
      cancel();
      reload();
    } catch (err) {
      onError(err.message);
    }
  }

  async function toggleActive(m) {
    try {
      await api.updateBvMember(m.id, { isActive: !m.isActive });
      onInfo(m.isActive ? `"${m.name}" dinonaktifkan` : `"${m.name}" diaktifkan lagi`);
      reload();
    } catch (err) {
      onError(err.message);
    }
  }

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Nama Member BWL (BV pembelian)</h3>
      <p style={{ color: '#666', fontSize: 13 }}>
        Nama-nama yang dipakai saat belanja ke BWL pusat. Di form Pembelian pilih <em>Atas nama (BV)</em>, lalu BV tiap nama
        terlihat di Laporan → Rekap Poin BV dan Dashboard. Target BV per bulan boleh dikosongkan.
      </p>
      <table style={{ marginBottom: 12 }}>
        <thead><tr><th>Nama</th><th>Kode</th><th style={{ textAlign: 'right' }}>Target/bulan</th><th></th></tr></thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id} style={m.isActive ? undefined : { color: '#999' }}>
              <td>{m.name}{!m.isActive && ' (nonaktif)'}</td>
              <td>{m.memberCode || '-'}</td>
              <td style={{ textAlign: 'right' }}>{m.monthlyTarget === null ? '-' : Number(m.monthlyTarget).toLocaleString('id-ID')}</td>
              <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                <button type="button" className="btn-secondary" onClick={() => startEdit(m)}>Ubah</button>{' '}
                <button type="button" className="btn-secondary" onClick={() => toggleActive(m)}>{m.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>
              </td>
            </tr>
          ))}
          {members.length === 0 && <tr><td colSpan={4} style={{ textAlign: 'center', color: '#999', padding: 12 }}>Belum ada nama</td></tr>}
        </tbody>
      </table>
      <form onSubmit={save} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 8, alignItems: 'end' }}>
        <label style={{ fontSize: 12, fontWeight: 600 }}>Nama
          <input className="input" style={{ width: '100%', boxSizing: 'border-box' }} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="mis. Elsje Yoshida" />
        </label>
        <label style={{ fontSize: 12, fontWeight: 600 }}>Kode member
          <input className="input" style={{ width: '100%', boxSizing: 'border-box' }} value={draft.memberCode} onChange={(e) => setDraft({ ...draft, memberCode: e.target.value })} placeholder="opsional" />
        </label>
        <label style={{ fontSize: 12, fontWeight: 600 }}>Target BV/bulan
          <input className="input" type="number" min="0" step="any" style={{ width: '100%', boxSizing: 'border-box' }} value={draft.monthlyTarget} onChange={(e) => setDraft({ ...draft, monthlyTarget: e.target.value })} placeholder="opsional" />
        </label>
        <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8 }}>
          <button className="btn-primary" type="submit" disabled={!draft.name.trim()}>{editId ? 'Simpan Perubahan' : '+ Tambah Nama'}</button>
          {editId && <button type="button" className="btn-secondary" onClick={cancel}>Batal</button>}
        </div>
      </form>
    </div>
  );
}
