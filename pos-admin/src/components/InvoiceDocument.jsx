import { qty, longDate, groupInvoiceLines, componentsText, shippingLabel } from '../utils/format.js';

// Lembar invoice A4 — mengikuti format NOTA LAMA toko (contoh: nota No. 0935):
// logo kiri, tanggal/pelanggan/alamat di tengah, "NO:" di kanan, kotak judul
// INVOICE, tabel Qty | Nama Produk | Harga | Jumlah (baris FREE merah, harga
// normalnya tetap tampil; paket = harga normal isi vs harga promo), lalu
// POTONGAN / ONGKIR / GRAND TOTAL, rekening, kotak TOTAL kuning, tanda tangan.
//
// SATU komponen ini dipakai utk layar, cetak, gambar WhatsApp, dan PDF
// (PDF = foto komponen ini), jadi semua bentuk invoice pasti seragam.

const MIN_ROWS = 10; // tinggi tabel minimum seperti nota lama

// Angka gaya nota: 1,850,000 (pemisah koma).
function num(value) {
  return Number(value || 0).toLocaleString('en-US');
}

function Money({ value, minus = false }) {
  return (
    <span className="nota-money">
      <span>Rp</span>
      <span>{minus ? '-' : ''}{num(value)}</span>
    </span>
  );
}

function qtyText(line) {
  // Jasa FREE (mis. konsultasi): tanpa qty, seperti "FREE konsultasi" di nota lama.
  if (line.isBonus && line.isService) return '';
  const n = qty(line.quantity);
  // Satuan cuma ditulis kalau bukan satuan "biasa" (nota: "2", "1 lembar").
  if (line.kind === 'bundle' || !line.unitName || line.unitName === 'pcs') return n;
  return `${n} ${line.unitName}`;
}

export default function InvoiceDocument({ order }) {
  const s = order.invoiceSettings || {};
  const lines = groupInvoiceLines(order.items);
  const discount = Number(order.discountTotal) || 0;
  const shipping = Number(order.shippingFee) || 0;
  const ppn = Number(order.ppnAmount) || 0;
  const returnCredit = Number(order.returnCredit || 0);
  const paid = Number(order.amountPaid) || 0;
  const outstanding = Number(order.outstanding) || 0;
  const showRemaining = (paid > 0 || returnCredit > 0) && outstanding > 0;
  const stamp = order.status === 'voided' ? 'BATAL' : order.paymentStatus === 'paid' ? 'LUNAS' : null;
  const fillers = Math.max(0, MIN_ROWS - lines.length);
  const invoiceNo = String(order.invoiceNumber || '').padStart(4, '0');

  return (
    <div className="invoice-sheet nota">
      {stamp && <div className={`invoice-stamp${order.status === 'voided' ? ' void' : ''}`}>{stamp}</div>}

      <div className="nota-head">
        <div className="nota-logo">
          {s.logo ? <img src={s.logo} alt={s.storeName || ''} /> : <div className="nota-store-name">{s.storeName}</div>}
        </div>
        <div className="nota-meta">
          <div>{s.place ? `${s.place}, ` : ''}{longDate(order.invoiceDate)}</div>
          <div>Kepada Yth : {order.customerName}{order.customerCity && !String(order.shippingAddress || '').toLowerCase().includes(order.customerCity.toLowerCase()) ? ` (${order.customerCity})` : ''}</div>
          <div>Telp : {order.customerPhone || '-'}</div>
          <div className="nota-address">Alamat kirim : {order.shippingAddress || '-'}</div>
          {order.dueDate && <div>Jatuh tempo : {longDate(order.dueDate)}</div>}
        </div>
        <div className="nota-no">NO: {invoiceNo}</div>
      </div>

      <div className="nota-title">INVOICE</div>

      <table className="nota-table">
        <colgroup>
          <col style={{ width: '13%' }} />
          <col style={{ width: '44%' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '21%' }} />
        </colgroup>
        <thead>
          <tr><th>Qty</th><th>Nama Produk</th><th>Harga</th><th>Jumlah</th></tr>
        </thead>
        <tbody>
          {lines.map((it) => {
            const free = it.isBonus;
            // Kolom Harga: barang biasa = harga jual; FREE = harga normalnya;
            // paket = jumlah harga normal isinya (kalau tercatat). Seperti nota
            // lama, harga satuan yg sama persis dgn Jumlah (qty 1, tanpa
            // diskon) tidak ditulis dua kali.
            const normal = free || it.kind === 'bundle' ? it.normalPrice : null;
            const sameAsTotal = Number(it.quantity) === 1 && !(Number(it.discountAmount) > 0);
            const price = normal ?? (free || sameAsTotal ? null : it.sellingPrice);
            return (
              <tr key={it.key} className={free ? 'nota-free' : ''}>
                <td className="nota-center">{qtyText(it)}</td>
                <td>
                  {it.productName}{free ? ' (FREE)' : ''}
                  {it.isIndent && <span className="invoice-free-tag invoice-indent-tag">INDENT</span>}
                  {it.kind === 'bundle' && <div className="nota-sub">Isi: {componentsText(it.components)}</div>}
                  {Number(it.discountAmount) > 0 && <div className="nota-sub">Diskon Rp {num(it.discountAmount)}</div>}
                </td>
                <td>{price !== null && price !== undefined && Number(price) > 0 ? <Money value={price} /> : null}</td>
                {/* FREE: kalau harga normalnya tampil, Jumlah dikosongkan (nota lama) */}
                <td>{free ? (normal ? null : <span className="nota-free-label">FREE</span>) : <Money value={it.subtotal} />}</td>
              </tr>
            );
          })}
          {Array.from({ length: fillers }).map((_, i) => (
            <tr key={`f${i}`} className="nota-filler"><td /><td /><td /><td /></tr>
          ))}
        </tbody>
      </table>

      <table className="nota-totals">
        <colgroup>
          <col style={{ width: '79%' }} />
          <col style={{ width: '21%' }} />
        </colgroup>
        <tbody>
          <tr className="nota-gap"><td /><td /></tr>
          {discount > 0 && <tr><td>POTONGAN</td><td><Money value={discount} /></td></tr>}
          {ppn > 0 && (
            <tr>
              <td>PPN {Number(order.ppnRate)}%{order.ppnMode === 'included' ? ' (sudah termasuk)' : ''}</td>
              <td><Money value={ppn} /></td>
            </tr>
          )}
          {shipping > 0 && <tr><td>ONGKIR{order.shippingMethod ? ` (${shippingLabel(order)})` : ''}</td><td><Money value={shipping} /></td></tr>}
          {returnCredit > 0 && <tr><td>RETUR BARANG</td><td><Money value={returnCredit} minus /></td></tr>}
          <tr className="nota-grand"><td>GRAND TOTAL</td><td><Money value={Number(order.totalDue) - returnCredit} /></td></tr>
        </tbody>
      </table>

      {order.notes && <div className="nota-notes">{order.notes}</div>}

      <div className="nota-footer">
        <div className="nota-bank">
          {s.bankInfo && (
            <>
              <div>Pembayaran transfer melalui :</div>
              <div className="nota-bank-info">{s.bankInfo}</div>
            </>
          )}
        </div>
        <div className="nota-right">
          {showRemaining && (
            <div className="nota-paid"><span>Sudah dibayar</span><Money value={paid} /></div>
          )}
          <div className="nota-total-box">
            <span>{showRemaining ? 'SISA' : 'TOTAL'}</span>
            <Money value={showRemaining ? outstanding : Number(order.totalDue) - returnCredit} />
          </div>
          <div className="nota-sign">
            <div>Dengan senang hati,</div>
            <div className="nota-sign-space">{s.signature && <img src={s.signature} alt="" />}</div>
            <div className="nota-sign-name">{s.signerName || ' '}</div>
          </div>
        </div>
      </div>

      {s.footerNote && <div className="invoice-footnote">{s.footerNote}</div>}
    </div>
  );
}
