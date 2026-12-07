import { rupiah, longDate } from '../utils/format.js';

const SATUAN = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];

// 1250000 -> "satu juta dua ratus lima puluh ribu"
export function terbilang(value) {
  const n = Math.floor(Math.abs(Number(value) || 0));
  if (n === 0) return 'nol';
  function rec(x) {
    if (x < 12) return SATUAN[x];
    if (x < 20) return `${rec(x - 10)} belas`;
    if (x < 100) return `${rec(Math.floor(x / 10))} puluh ${rec(x % 10)}`;
    if (x < 200) return `seratus ${rec(x - 100)}`;
    if (x < 1000) return `${rec(Math.floor(x / 100))} ratus ${rec(x % 100)}`;
    if (x < 2000) return `seribu ${rec(x - 1000)}`;
    if (x < 1e6) return `${rec(Math.floor(x / 1000))} ribu ${rec(x % 1000)}`;
    if (x < 1e9) return `${rec(Math.floor(x / 1e6))} juta ${rec(x % 1e6)}`;
    if (x < 1e12) return `${rec(Math.floor(x / 1e9))} miliar ${rec(x % 1e9)}`;
    return `${rec(Math.floor(x / 1e12))} triliun ${rec(x % 1e12)}`;
  }
  return rec(n).replace(/\s+/g, ' ').trim();
}

// Hitung posisi pembayaran ini di antara pembayaran aktif invoice:
// nomor urut, total dibayar s/d pembayaran ini, sisa tagihan sesudahnya.
export function receiptFigures(order, payment) {
  const active = order.payments.filter((p) => p.status === 'active');
  const idx = active.findIndex((p) => p.id === payment.id);
  const upTo = active.slice(0, idx + 1).reduce((s, p) => s + Number(p.amount), 0);
  const netDue = Number(order.totalDue) - Number(order.returnCredit || 0);
  return {
    seq: idx + 1,
    paidUpTo: upTo,
    remaining: Math.max(netDue - upTo, 0),
    netDue,
  };
}

// Bukti pembayaran (kwitansi) utk 1 pembayaran invoice — dikirim ke
// pelanggan sbg gambar/dicetak. Ukuran lebih kecil dari invoice A4.
export default function ReceiptDocument({ order, payment }) {
  const s = order.invoiceSettings || {};
  const f = receiptFigures(order, payment);
  const voided = payment.status !== 'active';
  const paidOff = !voided && f.remaining === 0;

  return (
    <div className="receipt-sheet">
      {(paidOff || voided) && <div className={`invoice-stamp receipt-stamp${voided ? ' void' : ''}`}>{voided ? 'BATAL' : 'LUNAS'}</div>}
      <div className="invoice-head">
        <div className="invoice-brand">
          {s.logo && <img src={s.logo} alt="" className="invoice-logo" style={{ maxHeight: 52 }} />}
          <div>
            <div className="invoice-store-name">{s.storeName}</div>
            {s.storeAddress && <div>{s.storeAddress}</div>}
            {s.storePhone && <div>{s.storePhone}</div>}
          </div>
        </div>
        <div className="invoice-title-block">
          <div className="invoice-title" style={{ fontSize: 20 }}>BUKTI PEMBAYARAN</div>
          <table className="invoice-meta">
            <tbody>
              <tr><td>No.</td><td><strong>{order.invoiceNumber}/{voided ? '-' : f.seq}</strong></td></tr>
              <tr><td>Tanggal</td><td>{longDate(payment.paymentDate)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <table className="receipt-body">
        <tbody>
          <tr><td>Telah diterima dari</td><td><strong>{order.customerName}</strong>{order.customerCity ? ` — ${order.customerCity}` : ''}</td></tr>
          <tr><td>Sejumlah</td><td className="receipt-amount">{rupiah(payment.amount)}</td></tr>
          <tr><td>Terbilang</td><td><em style={{ textTransform: 'capitalize' }}>{terbilang(payment.amount)} rupiah</em></td></tr>
          <tr><td>Untuk pembayaran</td><td>Invoice No. {order.invoiceNumber} tanggal {longDate(order.invoiceDate)}</td></tr>
          <tr><td>Cara bayar</td><td>{payment.paymentMethodName}{payment.notes ? ` — ${payment.notes}` : ''}</td></tr>
        </tbody>
      </table>

      <div className="invoice-bottom" style={{ marginTop: 14 }}>
        <div className="invoice-notes" />
        <table className="invoice-totals">
          <tbody>
            <tr><td>Total tagihan</td><td>{rupiah(f.netDue)}</td></tr>
            <tr><td>Dibayar s/d pembayaran ini</td><td>{rupiah(f.paidUpTo)}</td></tr>
            <tr className="invoice-grand"><td>{paidOff ? 'LUNAS' : 'SISA TAGIHAN'}</td><td>{paidOff ? '' : rupiah(f.remaining)}</td></tr>
          </tbody>
        </table>
      </div>

      <div className="invoice-footer" style={{ marginTop: 18 }}>
        <div className="invoice-bank" style={{ fontSize: 12, color: '#6b7280' }}>
          {voided ? `Pembayaran ini dibatalkan${payment.voidReason ? `: ${payment.voidReason}` : ''}.` : 'Terima kasih atas pembayaran Anda.'}
        </div>
        <div className="invoice-sign">
          <div>Penerima,</div>
          <div className="invoice-sign-space" style={{ height: 48 }} />
          <div className="invoice-sign-name">{s.signerName || ' '}</div>
        </div>
      </div>
    </div>
  );
}
