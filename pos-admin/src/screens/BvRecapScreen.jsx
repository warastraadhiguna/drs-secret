import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Banner from '../components/Banner.jsx';
import { rupiah, qty } from '../utils/format.js';
import { exportToExcel } from '../utils/export.js';

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const pad = (n) => String(n).padStart(2, '0');
  return { startDate: `${y}-${pad(m)}-01`, endDate: `${y}-${pad(m)}-${pad(last)}` };
}

function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

const bvFmt = (v) => Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 });

// Kemajuan BV satu nama member thd target bulanannya (kalau diisi).
function MemberProgress({ m }) {
  const target = m.monthlyTarget === null ? null : Number(m.monthlyTarget);
  const pct = target ? Math.min(100, (Number(m.bv) / target) * 100) : null;
  const reached = target !== null && Number(m.bv) >= target;
  return (
    <div className="card" style={{ padding: 14 }}>
      <div style={{ fontWeight: 700 }}>{m.name}{m.memberCode ? <span style={{ color: '#888', fontWeight: 400 }}> · {m.memberCode}</span> : null}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color: '#2563eb', margin: '4px 0' }}>{bvFmt(m.bv)} <span style={{ fontSize: 13, color: '#666', fontWeight: 400 }}>BV</span></div>
      {target !== null ? (
        <>
          <div style={{ height: 8, background: '#e5e7eb', borderRadius: 4, overflow: 'hidden' }}>
            <div style={{ width: `${pct}%`, height: '100%', background: reached ? '#16a34a' : '#2563eb' }} />
          </div>
          <div style={{ fontSize: 12, color: reached ? '#16a34a' : '#666', marginTop: 4 }}>
            {reached ? `Target ${bvFmt(target)} tercapai ✓` : `Target ${bvFmt(target)} — kurang ${bvFmt(target - Number(m.bv))}`}
          </div>
        </>
      ) : (
        <div style={{ fontSize: 12, color: '#999' }}>Belum ada target</div>
      )}
      <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>{m.purchaseCount} nota pembelian{!m.isActive ? ' · nonaktif' : ''}</div>
    </div>
  );
}

// Rekap poin BV per bulan, dua sisi:
//  - Penjualan: BV dari invoice (tidak termasuk void) — per pelanggan & produk.
//  - Pembelian: BV belanja ke BWL pusat atas nama member owner (3 nama) vs
//    target bulanan — cuma tampil kalau role boleh melihat pembelian.
export default function BvRecapScreen() {
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('sales');
  const [memberFilter, setMemberFilter] = useState('');

  useEffect(() => {
    if (!month) return;
    const { startDate, endDate } = monthRange(month);
    api.getBvRecap({ startDate, endDate }).then((d) => setReport(d.report)).catch((err) => setError(err.message));
  }, [month]);

  function exportExcel() {
    exportToExcel(
      `Rekap-BV-${month}.xlsx`,
      'Per produk',
      [
        { header: 'Produk', key: 'productName', width: 36 },
        { header: 'Kode', key: 'sku', width: 12 },
        { header: 'Qty', key: 'qty', width: 10 },
        { header: 'Satuan', key: 'unit', width: 10 },
        { header: 'BV', key: 'bv', width: 10 },
        { header: 'Nilai jual', key: 'value', width: 16 },
      ],
      report.products.map((p) => ({
        productName: p.productName, sku: p.sku || '', qty: Number(p.qtyBase), unit: p.baseUnitName, bv: Number(p.bv), value: Number(p.goodsValue),
      })),
    );
  }

  function exportPurchaseExcel() {
    const p = report.purchases;
    const nameOf = Object.fromEntries(p.members.map((m) => [m.memberId, m.name]));
    exportToExcel(
      `Rekap-BV-Pembelian-${month}.xlsx`,
      'BV pembelian',
      [
        { header: 'Atas nama', key: 'member', width: 22 },
        { header: 'Produk', key: 'productName', width: 36 },
        { header: 'Kode', key: 'sku', width: 12 },
        { header: 'Qty', key: 'qty', width: 10 },
        { header: 'Satuan', key: 'unit', width: 10 },
        { header: 'BV', key: 'bv', width: 10 },
      ],
      p.products.map((r) => ({
        member: nameOf[r.memberId] || '', productName: r.productName, sku: r.sku || '', qty: Number(r.qtyBase), unit: r.baseUnitName, bv: Number(r.bv),
      })),
    );
  }

  const purchases = report?.purchases || null;
  const purchaseProducts = purchases ? purchases.products.filter((r) => !memberFilter || r.memberId === memberFilter) : [];

  return (
    <div>
      <h2>Rekap Poin BV</h2>
      <Banner type="error" message={error} onClose={() => setError(null)} />
      <div className="inline-form">
        <label style={{ fontSize: 13 }}>Bulan <input className="input" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
        {purchases && (
          <div style={{ display: 'flex', gap: 6 }}>
            <button className={tab === 'sales' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('sales')}>Penjualan (pelanggan)</button>
            <button className={tab === 'purchases' ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab('purchases')}>Pembelian (atas nama owner)</button>
          </div>
        )}
        {tab === 'sales' && report && report.products.length > 0 && <button className="btn-secondary" onClick={exportExcel} style={{ marginLeft: 'auto' }}>Unduh Excel</button>}
        {tab === 'purchases' && purchases && purchases.products.length > 0 && <button className="btn-secondary" onClick={exportPurchaseExcel} style={{ marginLeft: 'auto' }}>Unduh Excel</button>}
      </div>

      {tab === 'purchases' && purchases && (
        <>
          {purchases.unassignedCount > 0 && (
            <div className="error-banner" style={{ marginTop: 12 }}>
              {purchases.unassignedCount} nota pembelian bulan ini (BV {bvFmt(purchases.unassignedBv)}) belum dicatat atas nama siapa pun — tidak dihitung di sini.
            </div>
          )}
          {purchases.members.length === 0 ? (
            <p style={{ color: '#999', marginTop: 16 }}>Belum ada nama member. Tambahkan di Pengaturan Toko → Nama Member BWL, lalu pilih "Atas nama (BV)" saat input Pembelian.</p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginTop: 12 }}>
              {purchases.members.map((m) => <MemberProgress key={m.memberId} m={m} />)}
            </div>
          )}
          <div className="card" style={{ marginTop: 16 }}>
            <div className="inline-form" style={{ justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0 }}>Per produk — {monthLabel(month)} (total {bvFmt(purchases.totalBv)} BV)</h3>
              <select className="input" value={memberFilter} onChange={(e) => setMemberFilter(e.target.value)}>
                <option value="">Semua nama</option>
                {purchases.members.map((m) => <option key={m.memberId} value={m.memberId}>{m.name}</option>)}
              </select>
            </div>
            <table style={{ marginTop: 8 }}>
              <thead><tr><th>Atas nama</th><th>Produk</th><th style={{ textAlign: 'right' }}>Qty</th><th style={{ textAlign: 'right' }}>BV</th></tr></thead>
              <tbody>
                {purchaseProducts.map((r) => (
                  <tr key={`${r.memberId}-${r.productId}`}>
                    <td>{purchases.members.find((m) => m.memberId === r.memberId)?.name}</td>
                    <td>{r.productName}{r.sku ? <span style={{ color: '#888' }}> · {r.sku}</span> : null}</td>
                    <td style={{ textAlign: 'right' }}>{qty(r.qtyBase)} {r.baseUnitName}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>{bvFmt(r.bv)}</td>
                  </tr>
                ))}
                {purchaseProducts.length === 0 && <tr><td colSpan={4} style={{ textAlign: 'center', color: '#999', padding: 16 }}>Belum ada pembelian ber-BV bulan ini</td></tr>}
              </tbody>
            </table>
          </div>
          <p style={{ fontSize: 12, color: '#888' }}>
            BV pembelian dihitung dari nota pembelian yang tidak di-void, menurut tanggal nota, dan dikelompokkan menurut "Atas nama (BV)". BV tiap baris = BV produk saat beli (bisa diubah di form Pembelian). Retur pembelian tidak mengurangi angka ini.
          </p>
        </>
      )}

      {tab === 'sales' && report && (
        <>
          <div className="summary-tiles">
            <div className="summary-tile"><div className="label">Total BV — {monthLabel(month)}</div><div className="value">{bvFmt(report.totalBv)}</div></div>
            <div className="summary-tile"><div className="label">Invoice</div><div className="value">{report.invoiceCount}</div></div>
            <div className="summary-tile"><div className="label">Nilai jual barang</div><div className="value">{rupiah(report.goodsValue)}</div></div>
            {Number(report.pendingBv) > 0 && (
              <div className="summary-tile"><div className="label">Termasuk BV barang indent (belum dikirim)</div><div className="value" style={{ color: '#7c3aed' }}>{bvFmt(report.pendingBv)}</div></div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 16, alignItems: 'start' }}>
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Per produk</h3>
              <table>
                <thead><tr><th>Produk</th><th style={{ textAlign: 'right' }}>Qty</th><th style={{ textAlign: 'right' }}>BV</th></tr></thead>
                <tbody>
                  {report.products.map((p) => (
                    <tr key={p.productId}>
                      <td>{p.productName}{p.sku ? <span style={{ color: '#888' }}> · {p.sku}</span> : null}</td>
                      <td style={{ textAlign: 'right' }}>{qty(p.qtyBase)} {p.baseUnitName}</td>
                      <td style={{ textAlign: 'right', fontWeight: 600 }}>{bvFmt(p.bv)}</td>
                    </tr>
                  ))}
                  {report.products.length === 0 && <tr><td colSpan={3} style={{ textAlign: 'center', color: '#999', padding: 16 }}>Belum ada penjualan bulan ini</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Per pelanggan</h3>
              <table>
                <thead><tr><th>Pelanggan</th><th style={{ textAlign: 'right' }}>Invoice</th><th style={{ textAlign: 'right' }}>Nilai</th><th style={{ textAlign: 'right' }}>BV</th></tr></thead>
                <tbody>
                  {report.customers.map((c) => (
                    <tr key={c.customerId || c.customerName}>
                      <td>{c.customerName}{c.customerCity ? <span style={{ color: '#888' }}> — {c.customerCity}</span> : null}</td>
                      <td style={{ textAlign: 'right' }}>{c.invoiceCount}</td>
                      <td style={{ textAlign: 'right' }}>{rupiah(c.goodsValue)}</td>
                      <td style={{ textAlign: 'right', fontWeight: 600 }}>{bvFmt(c.bv)}</td>
                    </tr>
                  ))}
                  {report.customers.length === 0 && <tr><td colSpan={4} style={{ textAlign: 'center', color: '#999', padding: 16 }}>-</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
          <p style={{ fontSize: 12, color: '#888' }}>
            BV dihitung dari invoice yang tidak di-void, menurut tanggal invoice. BV tiap barang = poin BV produk (per satuan dasar) saat invoice dibuat; barang bonus tidak dapat BV.
          </p>
        </>
      )}
    </div>
  );
}
