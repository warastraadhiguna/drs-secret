import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Image as ImageIcon, Copy, Share2, Download } from 'lucide-react';
import { elementToBlob, downloadBlob, canCopyImage, copyBlob, canShareFiles, shareBlob } from '../utils/shareImage.js';

// Tombol "gambar" utk satu dokumen: Unduh / Salin / Bagikan.
// `render` = fungsi yang mengembalikan dokumennya (mis. <InvoiceDocument />).
// Dokumen dirender di luar layar (tidak terlihat, tapi tetap di-layout
// supaya bisa difoto html2canvas), terpisah dari pratinjau di halaman —
// jadi pratinjau boleh disembunyikan / diskalakan tanpa mempengaruhi hasil.
export default function ImageShareActions({ render, filename, shareText, onMessage, onError, compact = false }) {
  const holderRef = useRef(null);
  const [busy, setBusy] = useState(null);
  const shareable = canShareFiles();
  const copyable = canCopyImage();

  async function makeBlob() {
    const target = holderRef.current?.firstElementChild;
    if (!target) throw new Error('Dokumen belum siap');
    return elementToBlob(target);
  }

  async function act(kind) {
    setBusy(kind);
    try {
      const blob = await makeBlob();
      if (kind === 'download') {
        downloadBlob(blob, filename);
        onMessage?.('Gambar diunduh — kirim lewat WhatsApp sebagai foto');
      } else if (kind === 'copy') {
        await copyBlob(blob);
        onMessage?.('Gambar disalin — buka chat WhatsApp lalu tekan Ctrl+V');
      } else if (kind === 'share') {
        await shareBlob(blob, filename, shareText);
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

  return (
    <>
      {shareable && btn('share', Share2, compact ? 'Bagikan' : 'Bagikan gambar', 'Kirim gambar langsung ke WhatsApp / aplikasi lain')}
      {copyable && btn('copy', Copy, compact ? 'Salin' : 'Salin gambar', 'Salin gambar, lalu tempel (Ctrl+V) di WhatsApp Web')}
      {btn('download', compact ? Download : ImageIcon, compact ? 'Unduh' : 'Unduh gambar', 'Unduh sebagai gambar PNG')}
      {createPortal(
        <div ref={holderRef} className="image-export-holder" aria-hidden="true">{render()}</div>,
        document.body,
      )}
    </>
  );
}
