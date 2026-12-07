// Ubah elemen dokumen (invoice, bukti bayar) jadi gambar PNG utk dikirim
// lewat WhatsApp: unduh, salin ke clipboard (tempel di WhatsApp Web), atau
// bagikan langsung (menu share HP, Web Share API).
import html2canvas from 'html2canvas';

// scale 2 = tajam di layar HP tanpa file jadi terlalu besar.
export async function elementToBlob(element) {
  const canvas = await html2canvas(element, {
    scale: 2,
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false,
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Gagal membuat gambar'))), 'image/png');
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function canCopyImage() {
  return typeof window !== 'undefined' && !!window.ClipboardItem && !!navigator.clipboard?.write;
}

export async function copyBlob(blob) {
  await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
}

// Web Share dgn file — praktis di HP (langsung pilih WhatsApp). Di laptop
// umumnya tidak didukung; tombolnya disembunyikan kalau begitu.
export function canShareFiles() {
  if (typeof navigator === 'undefined' || !navigator.canShare) return false;
  try {
    return navigator.canShare({ files: [new File([new Blob()], 'x.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
}

export async function shareBlob(blob, filename, text) {
  return shareBlobs([blob], [filename], text);
}

// Beberapa gambar sekaligus (mis. daftar harga berhalaman).
export async function shareBlobs(blobs, filenames, text) {
  const files = blobs.map((b, i) => new File([b], filenames[i], { type: 'image/png' }));
  await navigator.share({ files, ...(text ? { text } : {}) });
}

// PDF A4 dari gambar dokumen (1 gambar = 1 halaman) — supaya PDF identik
// dgn tampilan/gambar (satu sumber: komponen dokumennya).
export async function blobsToPdf(blobs, filename) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  for (let i = 0; i < blobs.length; i += 1) {
    const dataUrl = await new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.readAsDataURL(blobs[i]);
    });
    const size = await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.src = dataUrl;
    });
    // Lebar penuh A4; kalau terlalu tinggi, perkecil supaya muat 1 halaman.
    let w = pageW;
    let h = (size.h / size.w) * w;
    if (h > pageH) {
      h = pageH;
      w = (size.w / size.h) * h;
    }
    if (i > 0) doc.addPage();
    doc.addImage(dataUrl, 'PNG', (pageW - w) / 2, 0, w, h);
  }
  doc.save(filename);
}

export function safeFilePart(s) {
  return String(s || '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
