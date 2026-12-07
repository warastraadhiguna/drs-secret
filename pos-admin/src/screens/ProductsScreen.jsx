import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Banner from '../components/Banner.jsx';
import { todayStr } from '../utils/format.js';
import { downloadPriceListPdf } from '../utils/priceListPdf.js';
import ImageShareActions from '../components/ImageShareActions.jsx';
import PriceListImagePages, { priceListPages } from '../components/PriceListImagePages.jsx';
import { safeFilePart } from '../utils/shareImage.js';

const PAGE_SIZE = 20;

export default function ProductsScreen({ onSelectProduct }) {
  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [categories, setCategories] = useState([]);
  const [units, setUnits] = useState([]);
  const [error, setError] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', sku: '', categoryId: '', baseUnitId: '', isService: false });
  // Cetak daftar harga (PDF utk pelanggan). Pilihan level & kategori diambil
  // dari jalur daftar harga sendiri (izin sama dgn halaman ini).
  const [showPrint, setShowPrint] = useState(false);
  const [printOptions, setPrintOptions] = useState(null);
  const [printForm, setPrintForm] = useState({ priceLevelIds: [], categoryId: '', showBv: true, includeBundles: true, effectiveDate: todayStr() });
  const [printing, setPrinting] = useState(false);
  // Daftar harga yang sudah disiapkan sbg gambar (WhatsApp). Dikosongkan
  // tiap kali pilihan cetak berubah supaya gambar tidak basi.
  const [imageList, setImageList] = useState(null);
  const [info, setInfo] = useState(null);
  useEffect(() => { setImageList(null); }, [printForm]);

  function reload(targetPage = page) {
    api.listProducts({ q: query, page: targetPage, limit: PAGE_SIZE })
      .then((d) => {
        setProducts(d.products);
        setTotal(d.total);
        setPage(d.page);
      })
      .catch((err) => setError(err.message));
  }

  // Search-as-you-type dgn debounce, sama pola dgn search-select lain di
  // admin panel — reset ke halaman 1 tiap kali kata kuncinya berubah
  // (hasil pencarian baru, halaman lama sudah tidak relevan). Load
  // PERTAMA (mount) sengaja TIDAK ikut nunggu debounce — biar daftar
  // langsung tampil begitu halaman dibuka, tidak delay 300ms utk kosong.
  const isFirstRun = useRef(true);
  useEffect(() => {
    if (isFirstRun.current) {
      isFirstRun.current = false;
      reload(1);
      return;
    }
    const timer = setTimeout(() => reload(1), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    api.listCategories().then((d) => setCategories(d.categories));
    api.listUnits().then((d) => setUnits(d.units));
  }, []);

  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1);

  function openPrint() {
    setShowPrint(true);
    setShowCreate(false);
    if (printOptions) return;
    api.getPriceListOptions()
      .then((opts) => {
        setPrintOptions(opts);
        const ecer = opts.priceLevels.find((l) => l.name.toLowerCase() === 'ecer') || opts.priceLevels[0];
        setPrintForm((f) => ({ ...f, priceLevelIds: ecer ? [ecer.id] : [] }));
      })
      .catch((err) => setError(err.message));
  }

  function togglePrintLevel(id) {
    setPrintForm((f) => ({
      ...f,
      priceLevelIds: f.priceLevelIds.includes(id) ? f.priceLevelIds.filter((x) => x !== id) : [...f.priceLevelIds, id],
    }));
  }

  async function fetchPriceList() {
    // Urutan kolom harga ikut urutan level di daftar, bukan urutan klik.
    const orderedIds = printOptions.priceLevels.map((l) => l.id).filter((id) => printForm.priceLevelIds.includes(id));
    const { priceList } = await api.getPriceList({
      priceLevelIds: orderedIds,
      categoryId: printForm.categoryId || null,
      includeBundles: printForm.includeBundles && !printForm.categoryId,
    });
    return priceList;
  }

  async function prepareImages() {
    if (printForm.priceLevelIds.length === 0) {
      setError('Pilih minimal satu level harga');
      return;
    }
    setPrinting(true);
    try {
      const priceList = await fetchPriceList();
      setImageList({ priceList, effectiveDate: printForm.effectiveDate || todayStr(), showBv: printForm.showBv });
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setPrinting(false);
    }
  }

  async function submitPrint(e) {
    e.preventDefault();
    if (printForm.priceLevelIds.length === 0) {
      setError('Pilih minimal satu level harga');
      return;
    }
    setPrinting(true);
    try {
      const priceList = await fetchPriceList();
      await downloadPriceListPdf(priceList, { effectiveDate: printForm.effectiveDate || todayStr(), showBv: printForm.showBv });
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setPrinting(false);
    }
  }

  async function submitCreate(e) {
    e.preventDefault();
    if (!form.name.trim() || !form.baseUnitId) {
      setError('Nama dan satuan dasar wajib diisi');
      return;
    }
    try {
      const created = await api.createProduct(form);
      setShowCreate(false);
      setForm({ name: '', sku: '', categoryId: '', baseUnitId: '', isService: false });
      setError(null);
      reload();
      onSelectProduct(created.product.id);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <h2>Produk</h2>
      <Banner type="error" message={error} onClose={() => setError(null)} />

      {showPrint && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>Cetak Daftar Harga (PDF)</h3>
          <p style={{ fontSize: 13, color: '#666', marginTop: -6 }}>
            Untuk dikirim ke pelanggan: kode, nama, satuan, harga jual{printForm.showBv ? ', dan poin BV' : ''}. Harga beli, HPP, dan stok tidak ikut.
            Hanya produk aktif yang sudah punya harga; produk jasa tidak dicetak.
          </p>
          {!printOptions ? (
            <p style={{ fontSize: 13, color: '#666' }}>Memuat pilihan...</p>
          ) : (
            <form onSubmit={submitPrint}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Level harga</div>
                  {printOptions.priceLevels.map((l) => (
                    <label key={l.id} style={{ display: 'block', fontSize: 13 }}>
                      <input type="checkbox" checked={printForm.priceLevelIds.includes(l.id)} onChange={() => togglePrintLevel(l.id)} /> {l.name}
                    </label>
                  ))}
                </div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Kategori</div>
                  <select className="input" value={printForm.categoryId} onChange={(e) => setPrintForm({ ...printForm, categoryId: e.target.value })}>
                    <option value="">Semua kategori</option>
                    {printOptions.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Berlaku mulai</div>
                  <input className="input" type="date" value={printForm.effectiveDate} onChange={(e) => setPrintForm({ ...printForm, effectiveDate: e.target.value })} />
                </div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Isi</div>
                  <label style={{ display: 'block', fontSize: 13 }}>
                    <input type="checkbox" checked={printForm.showBv} onChange={(e) => setPrintForm({ ...printForm, showBv: e.target.checked })} /> Tampilkan poin BV
                  </label>
                  <label
                    style={{ display: 'block', fontSize: 13, color: printForm.categoryId || printOptions.activeBundleCount === 0 ? '#999' : undefined }}
                    title={printForm.categoryId ? 'Paket promo hanya ikut kalau mencetak semua kategori' : printOptions.activeBundleCount === 0 ? 'Belum ada paket promo aktif' : undefined}
                  >
                    <input
                      type="checkbox"
                      checked={printForm.includeBundles && !printForm.categoryId && printOptions.activeBundleCount > 0}
                      disabled={!!printForm.categoryId || printOptions.activeBundleCount === 0}
                      onChange={(e) => setPrintForm({ ...printForm, includeBundles: e.target.checked })}
                    /> Sertakan paket promo ({printOptions.activeBundleCount})
                  </label>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <button className="btn-primary" type="submit" disabled={printing}>{printing ? 'Memproses...' : 'Unduh PDF'}</button>
                <button className="btn-secondary" type="button" onClick={prepareImages} disabled={printing}>Buat gambar (WhatsApp)</button>
                <button className="btn-secondary" type="button" onClick={() => setShowPrint(false)}>Tutup</button>
              </div>
            </form>
          )}

          {imageList && (() => {
            const pageCount = priceListPages(imageList.priceList, imageList.showBv).length;
            const render = () => <PriceListImagePages {...imageList} />;
            return (
              <div style={{ borderTop: '1px solid #eee', marginTop: 16, paddingTop: 14 }}>
                <div style={{ fontSize: 13, marginBottom: 8 }}>
                  Gambar siap: <strong>{pageCount} halaman</strong>
                  {pageCount > 1 ? ' — kirim semua gambar ke pelanggan.' : '.'}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                  <ImageShareActions
                    render={render}
                    pageCount={pageCount}
                    filename={`Daftar-Harga-${safeFilePart(imageList.priceList.header?.storeName)}-${imageList.effectiveDate}.png`}
                    shareText={`Daftar harga berlaku mulai ${imageList.effectiveDate}`}
                    onMessage={setInfo}
                    onError={setError}
                  />
                </div>
                <Banner type="success" message={info} onClose={() => setInfo(null)} />
                <div style={{ background: '#e5e7eb', padding: 12, borderRadius: 8, maxHeight: 520, overflow: 'auto' }}>
                  <div style={{ width: 'fit-content', margin: '0 auto' }}>{render()}</div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {showCreate && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>Produk Baru</h3>
          <form onSubmit={submitCreate}>
            <div className="inline-form">
              <input className="input" placeholder="Nama produk" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input className="input" placeholder="SKU (opsional)" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
              <select className="input" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                <option value="">(tanpa kategori)</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select className="input" value={form.baseUnitId} onChange={(e) => setForm({ ...form, baseUnitId: e.target.value })}>
                <option value="">Pilih satuan dasar</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
              <label style={{ fontSize: 13 }} title="Jasa/non-stok, mis. Konsultasi — tidak punya stok">
                <input type="checkbox" checked={form.isService} onChange={(e) => setForm({ ...form, isService: e.target.checked })} /> Jasa / non-stok
              </label>
              <button className="btn-primary" type="submit">Simpan</button>
              <button className="btn-secondary" type="button" onClick={() => setShowCreate(false)}>Batal</button>
            </div>
          </form>
        </div>
      )}

      <div className="card">
        <div className="inline-form" style={{ marginBottom: 12 }}>
          <input
            className="input"
            style={{ width: '100%', maxWidth: 360 }}
            placeholder="Cari nama/SKU produk..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="btn-primary" onClick={() => { setShowCreate(true); setShowPrint(false); }}>+ Tambah Produk</button>
          <button className="btn-secondary" onClick={openPrint}>Cetak Daftar Harga (PDF)</button>
        </div>
        <table>
          <thead><tr><th>SKU</th><th>Nama</th><th>Kategori</th><th>Satuan Dasar</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td>{p.sku || '-'}</td>
                <td>{p.name}</td>
                <td>{p.category_name || '-'}</td>
                <td>{p.base_unit_name}</td>
                <td><span className={`badge ${p.is_active ? 'active' : 'inactive'}`}>{p.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
                <td><button className="btn-secondary" onClick={() => onSelectProduct(p.id)}>Kelola</button></td>
              </tr>
            ))}
            {products.length === 0 && (
              <tr><td colSpan={6} style={{ textAlign: 'center', color: '#999', padding: 20 }}>
                {query ? 'Tidak ada produk yang cocok' : 'Belum ada produk'}
              </td></tr>
            )}
          </tbody>
        </table>

        {total > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
            <span style={{ fontSize: 13, color: '#666' }}>
              {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} dari {total} produk
            </span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button className="btn-secondary" disabled={page <= 1} onClick={() => reload(page - 1)}>&larr; Sebelumnya</button>
              <span style={{ fontSize: 13, color: '#666' }}>Halaman {page} / {totalPages}</span>
              <button className="btn-secondary" disabled={page >= totalPages} onClick={() => reload(page + 1)}>Berikutnya &rarr;</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
