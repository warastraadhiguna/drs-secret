import { rupiah, qty, longDate } from '../utils/format.js';
import { titleCase, formatBv, priceCell } from '../utils/priceListPdf.js';

// Daftar harga sbg GAMBAR utk WhatsApp — isi sama dgn PDF
// (utils/priceListPdf.js, helper harga dipakai bersama), tapi dipecah jadi
// beberapa halaman berukuran pas layar HP. Satu gambar sangat panjang akan
// diperkecil WhatsApp sampai tulisannya tidak terbaca.
//
// Tiap halaman = elemen ".export-page" -> satu gambar (ImageShareActions).

// Bobot baris ≈ tinggi relatif, dipakai memecah halaman.
const PAGE_BUDGET = 22;

function buildRows(priceList, showBv) {
  const levels = priceList.priceLevels;
  const rows = [];
  for (const cat of priceList.categories) {
    rows.push({ type: 'category', key: `c-${cat.id || 'x'}`, name: cat.name, weight: 1.2 });
    for (const p of cat.products) {
      p.units.forEach((u, idx) => {
        const cells = levels.map((l) => priceCell(u.prices[l.id], u));
        const lines = Math.max(1, ...cells.map((c) => c.split('\n').length));
        rows.push({
          type: 'product',
          key: `p-${p.id}-${u.unitId}`,
          // Kode & nama diulang di baris satuan berikutnya hanya kalau baris itu
          // jatuh di awal halaman baru (diatur saat paginasi).
          first: idx === 0,
          sku: p.sku,
          name: p.name,
          unitName: u.unitName,
          cells,
          bv: showBv ? formatBv(u.bvPoints) : null,
          weight: 0.6 + 0.4 * lines,
        });
      });
    }
  }
  if (priceList.bundles && priceList.bundles.length > 0) {
    rows.push({ type: 'bundle-head', key: 'bh', weight: 1.6 });
    for (const b of priceList.bundles) {
      rows.push({ type: 'bundle', key: `b-${b.id}`, bundle: b, weight: 1.8 + (b.notes ? 0.5 : 0) });
    }
  }
  return rows;
}

function paginate(rows) {
  const pages = [];
  let current = [];
  let used = 0;
  for (const r of rows) {
    // Judul kategori / judul paket jangan jadi baris terakhir di halaman.
    const reserve = r.type === 'category' || r.type === 'bundle-head' ? 1.5 : 0;
    if (current.length > 0 && used + r.weight + reserve > PAGE_BUDGET) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current.push(r);
    used += r.weight;
  }
  if (current.length > 0) pages.push(current);
  return pages.length > 0 ? pages : [[]];
}

export function priceListPages(priceList, showBv) {
  return paginate(buildRows(priceList, showBv));
}

function Page({ priceList, rows, pageIndex, pageCount, effectiveDate, showBv, isFirst, isLast }) {
  const s = priceList.header || {};
  const levels = priceList.priceLevels;
  const priceHeads = levels.length === 1 ? ['Harga'] : levels.map((l) => `Harga ${titleCase(l.name)}`);
  const productRows = rows.filter((r) => r.type !== 'bundle-head' && r.type !== 'bundle');
  const bundleRows = rows.filter((r) => r.type === 'bundle');
  const hasBundleHead = rows.some((r) => r.type === 'bundle-head') || (bundleRows.length > 0 && !productRows.length);
  const notes = [priceList.ppnNote, 'Harga dapat berubah sewaktu-waktu tanpa pemberitahuan.', s.footerNote].filter(Boolean);

  return (
    <div className="export-page pricelist-sheet">
      <div className="invoice-head" style={{ marginBottom: 12, paddingBottom: 8 }}>
        <div className="invoice-brand">
          {isFirst && s.logo && <img src={s.logo} alt="" className="invoice-logo" style={{ maxHeight: 48 }} />}
          <div>
            <div className="invoice-store-name">{s.storeName}</div>
            {isFirst && s.storeAddress && <div>{s.storeAddress}</div>}
            {isFirst && s.storePhone && <div>{s.storePhone}</div>}
          </div>
        </div>
        <div className="invoice-title-block">
          <div className="invoice-title" style={{ fontSize: 22 }}>DAFTAR HARGA</div>
          <div style={{ fontSize: 12.5 }}>Berlaku mulai {longDate(effectiveDate)}</div>
          {pageCount > 1 && <div style={{ fontSize: 12, color: '#6b7280' }}>Hal. {pageIndex + 1} / {pageCount}</div>}
        </div>
      </div>

      {productRows.length > 0 && (
        <table className="invoice-items pricelist-table">
          <thead>
            <tr>
              <th style={{ width: 70 }}>Kode</th>
              <th>Nama Produk</th>
              <th style={{ width: 64 }}>Satuan</th>
              {priceHeads.map((h) => <th key={h} style={{ textAlign: 'right' }}>{h}</th>)}
              {showBv && <th style={{ width: 52, textAlign: 'right' }}>BV</th>}
            </tr>
          </thead>
          <tbody>
            {productRows.map((r, i) => {
              if (r.type === 'category') {
                return (
                  <tr key={r.key} className="pricelist-cat">
                    <td colSpan={3 + levels.length + (showBv ? 1 : 0)}>{r.name}</td>
                  </tr>
                );
              }
              // Baris satuan lanjutan: kode & nama dikosongkan, kecuali jadi
              // baris pertama di halaman ini (supaya tidak yatim).
              const showName = r.first || i === 0 || productRows[i - 1]?.type === 'category';
              return (
                <tr key={r.key}>
                  <td>{showName ? r.sku || '' : ''}</td>
                  <td>{showName ? r.name : ''}</td>
                  <td>{r.unitName}</td>
                  {r.cells.map((c, ci) => (
                    <td key={ci} style={{ textAlign: 'right', whiteSpace: 'pre-line' }}>
                      {c.split('\n').map((line, li) => (
                        <div key={li} className={li === 0 ? '' : 'pricelist-tier'}>{line}</div>
                      ))}
                    </td>
                  ))}
                  {showBv && <td style={{ textAlign: 'right' }}>{r.bv}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {bundleRows.length > 0 && (
        <>
          {hasBundleHead && <div className="pricelist-section">Paket Promo</div>}
          <table className="invoice-items pricelist-table">
            <thead>
              <tr>
                <th style={{ width: 70 }}>Kode</th>
                <th>Nama Paket</th>
                <th style={{ width: 120, textAlign: 'right' }}>Harga Paket</th>
                {showBv && <th style={{ width: 52, textAlign: 'right' }}>BV</th>}
              </tr>
            </thead>
            <tbody>
              {bundleRows.map(({ key, bundle: b }) => (
                <tr key={key}>
                  <td>{b.code || ''}</td>
                  <td>
                    <strong>{b.name}</strong>
                    <div className="invoice-sub">Isi: {b.items.map((it) => `${it.productName} ${qty(it.quantity)} ${it.unitName}`).join(', ')}</div>
                    {b.notes && <div className="invoice-sub">{b.notes}</div>}
                  </td>
                  <td style={{ textAlign: 'right' }}>{rupiah(b.price)}</td>
                  {showBv && <td style={{ textAlign: 'right' }}>{formatBv(b.bvPoints)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {rows.length === 0 && <div className="dash-empty">Belum ada produk dengan harga di level yang dipilih.</div>}

      {isLast && (
        <div className="pricelist-notes">
          {notes.map((n) => <div key={n}>{n}</div>)}
        </div>
      )}
    </div>
  );
}

export default function PriceListImagePages({ priceList, effectiveDate, showBv }) {
  const pages = priceListPages(priceList, showBv);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {pages.map((rows, i) => (
        <Page
          key={i}
          priceList={priceList}
          rows={rows}
          pageIndex={i}
          pageCount={pages.length}
          effectiveDate={effectiveDate}
          showBv={showBv}
          isFirst={i === 0}
          isLast={i === pages.length - 1}
        />
      ))}
    </div>
  );
}
