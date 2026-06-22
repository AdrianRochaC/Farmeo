/** Extensión con punto a partir de MIME (adjuntos Cloudinary, etc.). */
function extensionFromMimetype(mimetype) {
  if (!mimetype || typeof mimetype !== 'string') return '';
  const m = mimetype.split(';')[0].trim().toLowerCase();
  if (!m || m === 'application/octet-stream') return '';

  const exact = {
    'application/pdf': '.pdf',
    'application/msword': '.doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
    'application/vnd.ms-excel': '.xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
    'text/plain': '.txt',
    'application/zip': '.zip'
  };
  if (exact[m]) return exact[m];

  if (m.includes('pdf')) return '.pdf';
  if (m.includes('wordprocessing') || m.includes('msword')) return '.doc';
  if (m.includes('spreadsheet') || m.includes('excel')) return '.xlsx';
  if (m.includes('zip')) return '.zip';
  if (m.includes('text/plain')) return '.txt';

  const parts = m.split('/');
  if (parts.length === 2 && parts[1]) {
    let sub = parts[1].replace(/^vnd\./, '').split('+')[0];
    if (sub === 'plain') return '.txt';
    if (sub.length <= 8 && !sub.includes('octet-stream')) return `.${sub}`;
  }
  return '';
}

function looksLikeFileExtension(name) {
  return /\.[a-z0-9]{2,5}$/i.test(name || '');
}

/**
 * Descarga por URL con nombre final que incluye extensión cuando falta (p. ej. material de curso en Cloudinary).
 */
export async function downloadAttachment(url, displayName, mimetypeHint = null) {
  if (!url || !url.startsWith('http')) {
    window.open(url || '#', '_blank');
    return;
  }

  const safeBase = (displayName || 'documento').replace(/[/\\?%*:|"<>]/g, '_').trim() || 'documento';

  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Error al descargar');

    const blob = await response.blob();
    let extension = extensionFromMimetype(mimetypeHint);

    if (!extension && !looksLikeFileExtension(safeBase)) {
      try {
        const pathname = new URL(url).pathname.split('?')[0];
        if (pathname.includes('.')) {
          const ext = pathname.split('.').pop().toLowerCase();
          if (ext.length >= 2 && ext.length <= 5 && /^[a-z0-9]+$/.test(ext)) {
            extension = `.${ext}`;
          }
        }
      } catch {
        /* ignorar */
      }
    }

    if (!extension && !looksLikeFileExtension(safeBase)) {
      const ct = response.headers.get('content-type');
      if (ct) extension = extensionFromMimetype(ct);
    }

    if (!extension && !looksLikeFileExtension(safeBase)) {
      if (blob.type && blob.type !== 'application/octet-stream') {
        extension = extensionFromMimetype(blob.type);
      }
    }

    const downloadName = looksLikeFileExtension(safeBase) ? safeBase : `${safeBase}${extension || ''}`;
    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = downloadName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(blobUrl);
  } catch {
    window.open(url, '_blank');
  }
}
