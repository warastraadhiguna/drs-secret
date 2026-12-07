// PDF daftar harga A4 utk pelanggan — dibuat di browser dgn jsPDF, gaya kop
// sama dgn kop invoice lama (jsPDF). Data dari GET /admin/products/price-list
// (PriceListService) — isinya sudah aman utk pelanggan (tanpa HPP/stok).
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { rupiah, qty, longDate } from './format.js';

function loadImageSize(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export function titleCase(s) {
  return String(s || '').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatBv(v) {
  const n = Number(v || 0);
  return n > 0 ? n.toLocaleString('id-ID', { maximumFractionDigits: 2 }) : '-';
}

// Isi sel harga: harga tier terendah, lalu tier lain sbg "mulai N satuan".
// min_qty_base dalam base unit -> dikonversi ke satuan baris ini.
export function priceCell(tiers, unit) {
  if (!tiers || tiers.length === 0) return '-';
  const conv = Number(unit.conversionFactor) || 1;
  const lines = [rupiah(tiers[0].price)];
  for (const t of tiers.slice(1)) {
    const minInUnit = Number(t.minQtyBase) / conv;
    if (minInUnit <= 1) continue;
    lines.push(`${qty(minInUnit)}+ ${unit.unitName}: ${rupiah(t.price)}`);
  }
  return lines.join('\n');
}

const HEAD_FILL = [55, 65, 81];
const CATEGORY_FILL = [235, 238, 243];

// options: { effectiveDate: 'YYYY-MM-DD', showBv: boolean }
export async function buildPriceListPdf(priceList, { effectiveDate, showBv }) {
  const s = priceList.header || {};
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 15;
  const right = pageW - margin;

  // --- Kop (halaman pertama saja) ---
  let textX = margin;
  if (s.logo) {
    const size = await loadImageSize(s.logo);
    if (size) {
      const h = 20;
      const w = Math.min((size.w / size.h) * h, 45);
      const format = s.logo.startsWith('data:image/png') ? 'PNG' : 'JPEG';
      try {
        doc.addImage(s.logo, format, margin, 12, w, h);
        textX = margin + w + 4;
      } catch {
        // logo rusak — lanjut tanpa logo
      }
    }
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(s.storeName || '', textX, 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  let headY = 23;
  for (const line of [s.storeAddress, s.storePhone].filter(Boolean)) {
    doc.text(doc.splitTextToSize(String(line), right - 70 - textX), textX, headY);
    headY += 4.5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('DAFTAR HARGA', right, 18, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Berlaku mulai ${longDate(effectiveDate)}`, right, 25, { align: 'right' });

  let y = Math.max(headY, 34) + 4;
  doc.setDrawColor(180);
  doc.line(margin, y, right, y);
  y += 5;

  // --- Tabel produk ---
  const levels = priceList.priceLevels;
  const priceHeads = levels.length === 1 ? ['Harga'] : levels.map((l) => `Harga ${titleCase(l.name)}`);
  const head = [['Kode', 'Nama Produk', 'Satuan', ...priceHeads, ...(showBv ? ['BV'] : [])]];
  const colCount = head[0].length;

  const body = [];
  for (const cat of priceList.categories) {
    body.push([{ content: cat.name, colSpan: colCount, styles: { fillColor: CATEGORY_FILL, fontStyle: 'bold', textColor: 30 } }]);
    for (const p of cat.products) {
      // Produk multi-satuan: sel kode & nama digabung (rowSpan) utk semua
      // baris satuannya, supaya baris satuan kedua tidak terlihat yatim.
      const span = p.units.length;
      p.units.forEach((u, idx) => {
        body.push([
          ...(idx === 0 ? [{ content: p.sku || '', rowSpan: span }, { content: p.name, rowSpan: span }] : []),
          u.unitName,
          ...levels.map((l) => priceCell(u.prices[l.id], u)),
          ...(showBv ? [formatBv(u.bvPoints)] : []),
        ]);
      });
    }
  }

  const firstPrice = 3;
  const columnStyles = {
    0: { cellWidth: 20 },
    2: { cellWidth: 22 },
  };
  for (let i = 0; i < levels.length; i += 1) columnStyles[firstPrice + i] = { cellWidth: levels.length > 2 ? 28 : 34, halign: 'right' };
  if (showBv) columnStyles[colCount - 1] = { cellWidth: 16, halign: 'right' };

  const tableStyle = {
    theme: 'grid',
    margin: { left: margin, right: margin, bottom: 18 },
    styles: { fontSize: 9.5, cellPadding: 2.2, valign: 'middle' },
    headStyles: { fillColor: HEAD_FILL, textColor: 255 },
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index >= firstPrice) data.cell.styles.halign = 'right';
    },
  };

  if (body.length > 0) {
    autoTable(doc, { ...tableStyle, startY: y, head, body, columnStyles });
    y = doc.lastAutoTable.finalY + 8;
  } else {
    doc.setFontSize(10);
    doc.setTextColor(110);
    doc.text('Belum ada produk dengan harga di level yang dipilih.', margin, y + 4);
    doc.setTextColor(0);
    y += 12;
  }

  // --- Paket promo ---
  if (priceList.bundles && priceList.bundles.length > 0) {
    if (y > pageH - 50) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Paket Promo', margin, y);
    doc.setFont('helvetica', 'normal');
    y += 3;
    const bundleBody = priceList.bundles.map((b) => [
      b.code || '',
      `${b.name}\nIsi: ${b.items.map((i) => `${i.productName} ${qty(i.quantity)} ${i.unitName}`).join(', ')}${b.notes ? `\n${b.notes}` : ''}`,
      rupiah(b.price),
      ...(showBv ? [formatBv(b.bvPoints)] : []),
    ]);
    autoTable(doc, {
      ...tableStyle,
      startY: y,
      head: [['Kode', 'Nama Paket', 'Harga Paket', ...(showBv ? ['BV'] : [])]],
      body: bundleBody,
      columnStyles: {
        0: { cellWidth: 20 },
        2: { cellWidth: 34, halign: 'right' },
        ...(showBv ? { 3: { cellWidth: 16, halign: 'right' } } : {}),
      },
      didParseCell: (data) => {
        if (data.section === 'head' && data.column.index >= 2) data.cell.styles.halign = 'right';
      },
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  // --- Catatan ---
  const notes = [priceList.ppnNote, 'Harga dapat berubah sewaktu-waktu tanpa pemberitahuan.', s.footerNote].filter(Boolean);
  doc.setFontSize(9);
  doc.setTextColor(110);
  for (const note of notes) {
    const lines = doc.splitTextToSize(note, pageW - margin * 2);
    if (y + lines.length * 4.5 > pageH - 18) {
      doc.addPage();
      y = 18;
    }
    doc.text(lines, margin, y);
    y += lines.length * 4.5 + 1;
  }

  // --- Nomor halaman ---
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8.5);
    doc.setTextColor(140);
    doc.text(`${s.storeName || ''} · Daftar harga berlaku mulai ${longDate(effectiveDate)}`, margin, pageH - 8);
    doc.text(`Hal. ${i} / ${pages}`, right, pageH - 8, { align: 'right' });
  }
  doc.setTextColor(0);

  return doc;
}

export async function downloadPriceListPdf(priceList, options) {
  const doc = await buildPriceListPdf(priceList, options);
  const store = (priceList.header?.storeName || 'Toko').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  doc.save(`Daftar-Harga-${store}-${options.effectiveDate}.pdf`);
}
