import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api.js';
import Banner from '../components/Banner.jsx';
import MoneyInput from '../components/MoneyInput.jsx';
import InvoiceDocument from '../components/InvoiceDocument.jsx';
import ReceiptDocument, { receiptFigures } from '../components/ReceiptDocument.jsx';
import ImageShareActions from '../components/ImageShareActions.jsx';
import { safeFilePart } from '../utils/shareImage.js';
import {
  rupiah, qty, longDate, shortDate, dateTime, todayStr, isPickup, isCourier, shippingLabel, groupInvoiceLines, componentsText,
  PAYMENT_STATUS_LABEL, SHIPPING_STATUS_LABEL, paymentBadgeStyle, shippingBadgeStyle,
} from '../utils/format.js';

// Ringkasan teks utk ditempel ke chat WA pelanggan.
function buildWaText(order) {
  const s = order.invoiceSettings || {};
  const lines = [`*Invoice #${order.invoiceNumber}* — ${longDate(order.invoiceDate)}`, `Kepada: ${order.customerName}${order.customerCity ? ` (${order.customerCity})` : ''}`, ''];
  for (const it of groupInvoiceLines(order.items)) {
    const indentTag = it.isIndent ? ' (indent)' : '';
    lines.push(it.isBonus
      ? `• ${it.productName} × ${qty(it.quantity)}${indentTag} — FREE`
      : `• ${it.productName} × ${qty(it.quantity)}${indentTag} — ${rupiah(it.subtotal)}`);
    if (it.kind === 'bundle') lines.push(`   (isi: ${componentsText(it.components)})`);
  }
  lines.push('');
  if (Number(order.discountTotal) > 0) lines.push(`Diskon: -${rupiah(order.discountTotal)}`);
  if (Number(order.ppnAmount) > 0) lines.push(`PPN: ${rupiah(order.ppnAmount)}`);
  if (Number(order.shippingFee) > 0) lines.push(`Ongkir${order.shippingMethod ? ` (${shippingLabel(order)})` : ''}: ${rupiah(order.shippingFee)}`);
  lines.push(`*Total: ${rupiah(order.totalDue)}*`);
  if (Number(order.returnCredit || 0) > 0) lines.push(`Retur barang: -${rupiah(order.returnCredit)}`);
  if ((Number(order.amountPaid) > 0 || Number(order.returnCredit || 0) > 0) && Number(order.outstanding) > 0) {
    if (Number(order.amountPaid) > 0) lines.push(`Sudah dibayar: ${rupiah(order.amountPaid)}`);
    lines.push(`*Sisa: ${rupiah(order.outstanding)}*`);
  }
  if (order.notes) lines.push('', order.notes);
  if (s.bankInfo && Number(order.outstanding) > 0) lines.push('', 'Transfer ke:', s.bankInfo);
  if (order.paymentStatus === 'paid') lines.push('', 'Status: LUNAS — terima kasih 🙏');
  if (order.trackingNumber) lines.push(`Resi ${order.shippingMethod || ''}: ${order.trackingNumber}`.trim());
  return lines.join('\n');
}

export default function OrderDetailScreen({ orderId, onBack, onOpenCustomer, onCopy }) {
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [shippingMethods, setShippingMethods] = useState([]);
  const [payForm, setPayForm] = useState({ paymentMethodId: '', amount: '', paymentDate: todayStr(), notes: '' });
  const [shipForm, setShipForm] = useState({ shippingMethod: '', courierId: '', trackingNumber: '', shippingAddress: '' });
  const [couriers, setCouriers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  // Bukti pembayaran yang sedang ditampilkan (id pembayaran) — diambil dari
  // order.payments supaya selalu data terbaru.
  const [receiptId, setReceiptId] = useState(null);

  function applyOrder(o) {
    setOrder(o);
    setPayForm((p) => ({ ...p, amount: o.outstanding }));
    setShipForm({ shippingMethod: o.shippingMethod || '', courierId: o.courierId || '', trackingNumber: o.trackingNumber || '', shippingAddress: o.shippingAddress || '' });
  }

  useEffect(() => {
    api.getOrder(orderId).then((d) => applyOrder(d.order)).catch((err) => setError(err.message));
    api.listActivePaymentMethods().then((d) => {
      setPaymentMethods(d.methods);
      if (d.methods[0]) setPayForm((p) => ({ ...p, paymentMethodId: p.paymentMethodId || d.methods[0].id }));
    }).catch(() => {});
    api.listShippingMethods().then((d) => setShippingMethods(d.methods)).catch(() => {});
    api.listCouriers().then((d) => setCouriers(d.couriers)).catch(() => {});
  }, [orderId]);

  async function run(fn, successMsg) {
    setBusy(true);
    try {
      const d = await fn();
      applyOrder(d.order);
      setError(null);
      if (successMsg) setInfo(successMsg);
      return d;
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function addPayment(e) {
    e.preventDefault();
    const d = await run(() => api.recordOrderPayment(orderId, {
      paymentMethodId: payForm.paymentMethodId,
      amount: Number(payForm.amount),
      paymentDate: payForm.paymentDate,
      notes: payForm.notes || undefined,
    }), 'Pembayaran dicatat — bukti pembayaran siap dikirim ke pelanggan');
    setPayForm((p) => ({ ...p, notes: '' }));
    // Langsung tampilkan bukti pembayaran yang baru dicatat.
    const active = d?.order?.payments?.filter((p) => p.status === 'active') || [];
    if (active.length > 0) setReceiptId(active[active.length - 1].id);
  }

  function printReceipt() {
    const cleanup = () => {
      document.body.classList.remove('printing-receipt');
      window.removeEventListener('afterprint', cleanup);
    };
    document.body.classList.add('printing-receipt');
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => window.print(), 50);
  }

  function voidPayment(p) {
    const reason = window.prompt(`Batalkan pembayaran ${rupiah(p.amount)} (${p.paymentMethodName})?\nTulis alasannya:`);
    if (!reason || !reason.trim()) return;
    run(() => api.voidOrderPayment(orderId, p.id, reason.trim()), 'Pembayaran dibatalkan');
  }

  function saveShipping(statusOverride) {
    run(() => api.updateOrderShipping(orderId, {
      ...shipForm,
      courierId: isCourier(shipForm.shippingMethod) ? shipForm.courierId || null : null,
      ...(statusOverride ? { shippingStatus: statusOverride } : {}),
    }), statusOverride === 'shipped' ? 'Ditandai sudah dikirim' : statusOverride === 'pending' ? 'Status kirim dikembalikan' : 'Info pengiriman disimpan');
  }

  function voidOrder() {
    const reason = window.prompt(`Void Invoice #${order.invoiceNumber}? Stok akan dikembalikan dan jurnal dibalik.\nTulis alasannya:`);
    if (!reason || !reason.trim()) return;
    run(() => api.voidOrder(orderId, reason.trim()), 'Invoice di-void');
  }

  // Koreksi = void invoice ini (tercatat, nomornya tidak dipakai ulang) lalu
  // langsung buka salinannya di Buat Invoice utk dibetulkan. Invoice yang
  // tersimpan tidak pernah diedit langsung (jurnal & stok sudah tercatat).
  async function correctOrder() {
    const reason = window.prompt(
      `Koreksi Invoice #${order.invoiceNumber}:\ninvoice ini akan di-VOID (stok kembali, jurnal dibalik), lalu salinannya dibuka untuk dibetulkan dan disimpan sebagai invoice BARU (nomor baru).\n\nTulis alasan koreksi:`
    );
    if (!reason || !reason.trim()) return;
    setBusy(true);
    try {
      const d = await api.voidOrder(orderId, `Koreksi: ${reason.trim()}`);
      onCopy(d.order);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  function printInvoice() {
    const cleanup = () => {
      document.body.classList.remove('printing-invoice');
      window.removeEventListener('afterprint', cleanup);
    };
    document.body.classList.add('printing-invoice');
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => window.print(), 50);
  }

  async function copyWa() {
    try {
      await navigator.clipboard.writeText(buildWaText(order));
      setInfo('Ringkasan invoice disalin — tinggal tempel di WhatsApp');
    } catch {
      setError('Gagal menyalin ke clipboard');
    }
  }

  if (!order) {
    return (
      <div>
        <button className="btn-secondary" onClick={onBack}>‹ Kembali</button>
        <Banner type="error" message={error} onClose={() => setError(null)} />
        {!error && <p>Memuat…</p>}
      </div>
    );
  }

  const voided = order.status === 'voided';
  const activePayments = order.payments.filter((p) => p.status === 'active');
  const pendingLines = groupInvoiceLines(order.items).filter((l) => l.isIndent);
  const receiptPayment = receiptId ? order.payments.find((p) => p.id === receiptId && p.status === 'active') : null;

  function fulfill(itemIds) {
    const what = itemIds ? 'barang ini' : 'SEMUA barang indent';
    if (!window.confirm(`Penuhi ${what}? Stok akan dipotong sekarang.`)) return;
    run(() => api.fulfillOrderIndent(orderId, itemIds || undefined), 'Barang indent dipenuhi — stok sudah dipotong');
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button className="btn-secondary" onClick={onBack}>‹ Kembali</button>
        <h2 style={{ margin: 0 }}>Invoice #{order.invoiceNumber}</h2>
        {voided ? (
          <span className="status-pill" style={{ background: '#fee2e2', color: '#991b1b' }}>VOID</span>
        ) : (
          <>
            <span className="status-pill" style={paymentBadgeStyle(order.paymentStatus)}>{PAYMENT_STATUS_LABEL[order.paymentStatus]}</span>
            <span className="status-pill" style={shippingBadgeStyle(order.shippingStatus)}>{isPickup(order.shippingMethod) && order.shippingStatus === 'shipped' ? 'Sudah diambil' : SHIPPING_STATUS_LABEL[order.shippingStatus]}</span>
          </>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ImageShareActions
            render={() => <InvoiceDocument order={order} />}
            filename={`Invoice-${order.invoiceNumber}-${safeFilePart(order.customerName)}.png`}
            shareText={`Invoice #${order.invoiceNumber} — total ${rupiah(order.totalDue)}`}
            pdfFilename={`Invoice-${order.invoiceNumber}-${safeFilePart(order.customerName)}.pdf`}
            onMessage={setInfo}
            onError={setError}
          />
          <button className="btn-secondary" onClick={copyWa}>Salin teks WA</button>
          <button className="btn-primary" onClick={printInvoice}>Cetak</button>
        </div>
      </div>
      <div style={{ height: 12 }} />
      <Banner type="error" message={error} onClose={() => setError(null)} />
      <Banner type="success" message={info} onClose={() => setInfo(null)} />

      {voided && (
        <div className="error-banner">
          Di-void {dateTime(order.voidedAt)}{order.voidedByName ? ` oleh ${order.voidedByName}` : ''}. Alasan: {order.voidReason}
        </div>
      )}

      <div className="summary-tiles">
        <div className="summary-tile">
          <div className="label">Pelanggan</div>
          <div className="value" style={{ fontSize: 16 }}>
            {onOpenCustomer && order.customerId
              ? <a href="#" onClick={(e) => { e.preventDefault(); onOpenCustomer(order.customerId); }}>{order.customerName}</a>
              : order.customerName}
          </div>
          <div style={{ fontSize: 12, color: '#666' }}>{[order.customerCity, order.customerPhone].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="summary-tile"><div className="label">Total tagihan</div><div className="value">{rupiah(order.totalDue)}</div></div>
        <div className="summary-tile">
          <div className="label">Sudah dibayar</div><div className="value">{rupiah(order.amountPaid)}</div>
          {Number(order.returnedAmount || 0) > 0 && (
            <div style={{ fontSize: 12, color: '#666' }}>
              Retur {rupiah(order.returnedAmount)}
              {Number(order.returnCredit) > 0 ? ` (potong tagihan ${rupiah(order.returnCredit)})` : ' (dikembalikan)'}
            </div>
          )}
        </div>
        <div className="summary-tile"><div className="label">Sisa</div><div className="value" style={{ color: Number(order.outstanding) > 0 && !voided ? '#b91c1c' : undefined }}>{rupiah(order.outstanding)}</div></div>
        <div className="summary-tile"><div className="label">Laba kotor</div><div className="value" style={{ fontSize: 16 }}>{rupiah(order.grossProfit)}</div><div style={{ fontSize: 12, color: '#666' }}>BV {Number(order.bvTotal)}</div></div>
      </div>

      {!voided && pendingLines.length > 0 && (
        <div className="card" style={{ marginBottom: 16, borderLeft: '4px solid #7c3aed' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0 }}>Barang indent (belum dikirim)</h3>
            {pendingLines.length > 1 && (
              <button className="btn-primary" style={{ marginLeft: 'auto' }} onClick={() => fulfill(null)} disabled={busy}>Penuhi semua</button>
            )}
          </div>
          <p style={{ fontSize: 13, color: '#666', margin: '6px 0 10px' }}>
            Stok barang ini belum dipotong. Klik <strong>Penuhi</strong> saat barangnya sudah ada dan siap dikirim — stok dipotong & HPP dicatat saat itu.
          </p>
          <table>
            <tbody>
              {pendingLines.map((l) => (
                <tr key={l.key}>
                  <td>
                    {l.productName}
                    {l.kind === 'bundle' && <div style={{ fontSize: 12, color: '#666' }}>Isi: {componentsText(l.components)}</div>}
                  </td>
                  <td style={{ textAlign: 'right' }}>{qty(l.quantity)} {l.unitName}</td>
                  <td style={{ textAlign: 'right', width: 110 }}>
                    <button className="btn-secondary" onClick={() => fulfill(l.itemIds)} disabled={busy}>Penuhi</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, alignItems: 'start' }}>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Pembayaran</h3>
          <table>
            <thead><tr><th>Tanggal</th><th>Metode</th><th style={{ textAlign: 'right' }}>Jumlah</th><th></th></tr></thead>
            <tbody>
              {order.payments.map((p) => (
                <tr key={p.id} style={p.status === 'voided' ? { color: '#999' } : undefined}>
                  <td>
                    {shortDate(p.paymentDate)}
                    {p.notes && <div style={{ fontSize: 12, color: '#666' }}>{p.notes}</div>}
                  </td>
                  <td>{p.paymentMethodName}</td>
                  <td style={{ textAlign: 'right', textDecoration: p.status === 'voided' ? 'line-through' : undefined }}>{rupiah(p.amount)}</td>
                  <td style={{ textAlign: 'right' }}>
                    {p.status === 'voided'
                      ? <span title={`${p.voidReason || ''} — ${p.voidedByName || ''}`} style={{ fontSize: 12 }}>dibatalkan</span>
                      : (
                        <span style={{ display: 'inline-flex', gap: 6 }}>
                          <button className="btn-primary" style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => setReceiptId(p.id)}>Bukti bayar</button>
                          <button className="btn-secondary" style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => voidPayment(p)} disabled={busy}>Batalkan</button>
                        </span>
                      )}
                  </td>
                </tr>
              ))}
              {order.payments.length === 0 && <tr><td colSpan={4} style={{ color: '#999', textAlign: 'center' }}>Belum ada pembayaran</td></tr>}
            </tbody>
          </table>

          {!voided && Number(order.outstanding) > 0 && (
            <form onSubmit={addPayment} style={{ borderTop: '1px solid #eee', marginTop: 12, paddingTop: 12 }}>
              <div className="form-grid">
                <div>
                  <label>Metode</label>
                  <select className="input" value={payForm.paymentMethodId} onChange={(e) => setPayForm({ ...payForm, paymentMethodId: e.target.value })}>
                    {paymentMethods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </div>
                <div><label>Jumlah</label><MoneyInput value={payForm.amount} onChange={(v) => setPayForm({ ...payForm, amount: v })} /></div>
                <div><label>Tanggal</label><input className="input" type="date" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} /></div>
                <div><label>Catatan</label><input className="input" value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })} placeholder="opsional" /></div>
              </div>
              <button className="btn-primary" type="submit" style={{ marginTop: 10 }} disabled={busy || !Number(payForm.amount)}>Catat pembayaran</button>
            </form>
          )}
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Pengiriman</h3>
          <div className="form-grid">
            <div>
              <label>Cara kirim</label>
              <input className="input" list="detail-shipping-methods" value={shipForm.shippingMethod} onChange={(e) => setShipForm({ ...shipForm, shippingMethod: e.target.value })} disabled={voided} />
              <datalist id="detail-shipping-methods">{shippingMethods.map((m) => <option key={m} value={m} />)}</datalist>
            </div>
            {isCourier(shipForm.shippingMethod) && (
              <div>
                <label>Nama kurir</label>
                <select className="input" value={shipForm.courierId} onChange={(e) => setShipForm({ ...shipForm, courierId: e.target.value })} disabled={voided}>
                  <option value="">— pilih kurir —</option>
                  {couriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  {/* kurir tersimpan yg sekarang sudah nonaktif tetap tampil */}
                  {order.courierId && !couriers.some((c) => c.id === order.courierId) && <option value={order.courierId}>{order.courierName} (nonaktif)</option>}
                </select>
              </div>
            )}
            <div>
              <label>No. resi</label>
              <input className="input" value={shipForm.trackingNumber} onChange={(e) => setShipForm({ ...shipForm, trackingNumber: e.target.value })} disabled={voided} />
            </div>
          </div>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <div>
              <label>Alamat kirim</label>
              <textarea className="input" style={{ minHeight: 60, fontFamily: 'inherit' }} value={shipForm.shippingAddress} onChange={(e) => setShipForm({ ...shipForm, shippingAddress: e.target.value })} disabled={voided} />
            </div>
          </div>
          <div style={{ fontSize: 13, color: '#555', marginTop: 8 }}>
            Ongkir ditagih: <strong>{rupiah(order.shippingFee)}</strong>
            {order.shippedAt && <> · dikirim {dateTime(order.shippedAt)}</>}
          </div>
          {!voided && (
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button className="btn-secondary" onClick={() => saveShipping()} disabled={busy}>Simpan</button>
              {order.shippingStatus === 'pending' ? (
                <button className="btn-primary" onClick={() => saveShipping('shipped')} disabled={busy}>
                  {isPickup(shipForm.shippingMethod) ? 'Tandai sudah diambil' : 'Tandai sudah dikirim'}
                </button>
              ) : (
                <button className="btn-secondary" onClick={() => saveShipping('pending')} disabled={busy}>Kembalikan ke belum dikirim</button>
              )}
            </div>
          )}
          {!voided && order.shippingStatus === 'pending' && pendingLines.length > 0 && (
            <div style={{ fontSize: 12, color: '#7c3aed', marginTop: 8 }}>
              Masih ada barang indent. Kalau sebagian dikirim dulu, tandai terkirim sekarang dan penuhi indentnya nanti.
            </div>
          )}
          {!voided && order.shippingStatus === 'pending' && order.paymentStatus !== 'paid' && (
            <div style={{ fontSize: 12, color: '#b45309', marginTop: 8 }}>Invoice belum lunas — pastikan memang boleh dikirim dulu (piutang).</div>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <h3 style={{ margin: 0 }}>Pratinjau invoice</h3>
          <button className="btn-secondary" style={{ padding: '2px 10px', fontSize: 12 }} onClick={() => setShowPreview((v) => !v)}>{showPreview ? 'Sembunyikan' : 'Tampilkan'}</button>
          <span style={{ marginLeft: 'auto', fontSize: 12, color: '#888' }}>
            Dibuat {dateTime(order.createdAt)}{order.createdByName ? ` oleh ${order.createdByName}` : ''}
          </span>
        </div>
        {showPreview && (
          <div style={{ background: '#e5e7eb', padding: 16, marginTop: 12, borderRadius: 8, overflowX: 'auto' }}>
            <div style={{ margin: '0 auto', width: 'fit-content' }}>
              <InvoiceDocument order={order} />
            </div>
          </div>
        )}
      </div>

      <div style={{ marginTop: 16, display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        {onCopy && (
          <button className="btn-secondary" onClick={() => onCopy(order)} disabled={busy} title="Buat invoice baru berisi barang yang sama (mis. pelanggan pesan lagi)">
            Salin ke invoice baru
          </button>
        )}
        {!voided && onCopy && (
          <button className="btn-secondary" onClick={correctOrder} disabled={busy || activePayments.length > 0} title="Void invoice ini lalu buat ulang dengan isi yang dibetulkan">
            Koreksi invoice
          </button>
        )}
        {!voided && <button className="btn-danger" onClick={voidOrder} disabled={busy}>Void invoice</button>}
      </div>
      {!voided && activePayments.length > 0 && (
        <div style={{ fontSize: 12, color: '#888', marginTop: 4, textAlign: 'right' }}>
          Koreksi/void: batalkan semua pembayaran dulu (lalu catat lagi di invoice yang baru).
        </div>
      )}

      {receiptPayment && (
        <div className="modal-overlay" onClick={() => setReceiptId(null)}>
          <div className="card" style={{ maxWidth: '95vw', maxHeight: '92vh', overflow: 'auto', background: '#f3f4f6' }} onClick={(e) => e.stopPropagation()}>
            <button type="button" className="modal-close-btn" onClick={() => setReceiptId(null)} aria-label="Tutup">×</button>
            <h3 style={{ marginTop: 0 }}>Bukti pembayaran {order.invoiceNumber}/{receiptFigures(order, receiptPayment).seq}</h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              <ImageShareActions
                render={() => <ReceiptDocument order={order} payment={receiptPayment} />}
                filename={`Bukti-Bayar-${order.invoiceNumber}-${receiptFigures(order, receiptPayment).seq}-${safeFilePart(order.customerName)}.png`}
                shareText={`Bukti pembayaran Invoice #${order.invoiceNumber} — ${rupiah(receiptPayment.amount)}`}
                pdfFilename={`Bukti-Bayar-${order.invoiceNumber}-${receiptFigures(order, receiptPayment).seq}.pdf`}
                onMessage={setInfo}
                onError={setError}
              />
              <button type="button" className="btn-secondary" onClick={printReceipt}>Cetak</button>
            </div>
            <Banner type="success" message={info} onClose={() => setInfo(null)} />
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <ReceiptDocument order={order} payment={receiptPayment} />
            </div>
          </div>
        </div>
      )}

      {createPortal(
        <div className="invoice-print-root"><InvoiceDocument order={order} /></div>,
        document.body,
      )}
      {receiptPayment && createPortal(
        <div className="receipt-print-root"><ReceiptDocument order={order} payment={receiptPayment} /></div>,
        document.body,
      )}
    </div>
  );
}
