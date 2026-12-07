import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, Copy, Share2, Download, FileText } from 'lucide-react';
import { elementToBlob, downloadBlob, canCopyImage, copyBlob, canShareFiles, shareBlobs, blobsToPdf } from '../utils/shareImage.js';

// Tombol "gambar" utk satu dokumen: Bagikan / Salin / Unduh.
// `render` = fungsi yang mengembalikan dokumennya (mis. <InvoiceDocument />).
// Dokumen dirender di luar layar (tidak terlihat, tapi tetap di-layout
// supaya bisa difoto html2canvas), terpisah dari pratinjau di halaman —
// jadi pratinjau boleh disembunyikan / diskalakan tanpa mempengaruhi hasil.
//
// Dokumen BERHALAMAN (mis. daftar harga): tiap halaman diberi class
// "export-page" -> tiap halaman jadi satu gambar ("nama-1.png", "nama-2.png").
// Salin cuma bisa 1 gambar (batas clipboard), jadi disembunyikan kalau
// halamannya lebih dari satu.
// pdfFilename (opsional): tambah tombol "Unduh PDF" — PDF A4 dari gambar yang
// sama, jadi isinya identik dgn tampilan & gambar WhatsApp.
export default function ImageShareActions({ render, filename, shareText, onMessage, onError, compact = false, pageCount = 1, pdfFilename = null }) {
  const holderRef = useRef(null);
  const [busy, setBusy] = useState(null);
  const shareable = canShareFiles();
  const copyable = canCopyImage() && pageCount <= 1;

  function pageFilename(i, total) {
    if (total <= 1) return filename;
    return filename.replace(/\.png$/i, `-hal${i + 1}.png`);
  }

  async function makeBlobs() {
    const holder = holderRef.current;
    if (!holder) throw new Error('Dokumen belum siap');
    const pages = holder.querySelectorAll('.export-page');
    const targets = pages.length > 0 ? [...pages] : [holder.firstElementChild].filter(Boolean);
    if (targets.length === 0) throw new Error('Dokumen belum siap');
    const blobs = [];
    for (const el of targets) blobs.push(await elementToBlob(el));
    return blobs;
  }

  async function act(kind) {
    setBusy(kind);
    try {
      const blobs = await makeBlobs();
      const names = blobs.map((_, i) => pageFilename(i, blobs.length));
      if (kind === 'download') {
        blobs.forEach((b, i) => setTimeout(() => downloadBlob(b, names[i]), i * 400));
        onMessage?.(blobs.length > 1
          ? `${blobs.length} gambar diunduh — kirim semuanya lewat WhatsApp sebagai foto`
          : 'Gambar diunduh — kirim lewat WhatsApp sebagai foto');
      } else if (kind === 'copy') {
        await copyBlob(blobs[0]);
        onMessage?.('Gambar disalin — buka chat WhatsApp lalu tekan Ctrl+V');
      } else if (kind === 'share') {
        await shareBlobs(blobs, names, shareText);
      } else if (kind === 'pdf') {
        await blobsToPdf(blobs, pdfFilename);
      }
    } catch (err) {
      if (err?.name !== 'AbortError') onError?.(`Gagal membuat gambar: ${err.message}`);
    } finally {
      setBusy(null);
    }
  }

  const btn = (kind, Icon, label, title) => (
    <button type="button" className="btn-secondary" onClick={() => act(kind)} disabled={!!busy} title={title}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <Icon size={14} /> {busy === kind ? '...' : label}
    </button>
  );

  const plural = pageCount > 1 ? ` (${pageCount})` : '';
  return (
    <>
      {shareable && btn('share', Share2, compact ? 'Bagikan' : `Bagikan gambar${plural}`, 'Kirim gambar langsung ke WhatsApp / aplikasi lain')}
      {copyable && btn('copy', Copy, compact ? 'Salin' : 'Salin gambar', 'Salin gambar, lalu tempel (Ctrl+V) di WhatsApp Web')}
      {btn('download', compact ? Download : ImageIcon, compact ? 'Unduh' : `Unduh gambar${plural}`, 'Unduh sebagai gambar PNG')}
      {pdfFilename && btn('pdf', FileText, 'Unduh PDF', 'Unduh sebagai PDF A4')}
      {createPortal(
        <div ref={holderRef} className="image-export-holder" aria-hidden="true">{render()}</div>,
        document.body,
      )}
    </>
  );
}
