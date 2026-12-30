/**
 * SYNTH OS v2.0 — Client-Side Image Compression Utility (HTML5 Canvas)
 * Compresses uploaded cover images and schematics into compact Base64 data URLs
 * safe for Firestore 1 MB document limits.
 */

const MAX_RAW_FILE_BYTES = 15 * 1024 * 1024; // 15 MB raw safety cap

export function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${Math.round(num / 1024)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Obrázek se nepodařilo načíst. Zkontroluj formát souboru.'));
    };

    img.src = objectUrl;
  });
}

function encodeCanvas(canvas, quality) {
  const webpUrl = canvas.toDataURL('image/webp', quality);
  if (webpUrl && webpUrl.startsWith('data:image/webp')) {
    return { dataUrl: webpUrl, mimeType: 'image/webp' };
  }
  const jpegUrl = canvas.toDataURL('image/jpeg', quality);
  return { dataUrl: jpegUrl, mimeType: 'image/jpeg' };
}

function estimateDataUrlBytes(dataUrl) {
  const commaIdx = dataUrl.indexOf(',');
  const base64Len = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length;
  return Math.ceil((base64Len * 3) / 4);
}

/**
 * Compresses an image File into a Base64 data URL under maxBytes.
 * @param {File} file
 * @param {{ maxWidth?: number, maxHeight?: number, quality?: number, maxBytes?: number }} options
 * @returns {Promise<{ dataUrl: string, byteSize: number, width: number, height: number, mimeType: string }>}
 */
export async function compressImageFile(file, options = {}) {
  if (!file || !(file instanceof File)) {
    throw new Error('Nebyl vybrán žádný soubor.');
  }
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('Vyber prosím platný obrázek (PNG, JPG, WEBP).');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Zdrojový obrázek je větší než 15 MB.');
  }

  const maxWidth = options.maxWidth ?? 960;
  const maxHeight = options.maxHeight ?? 960;
  const startQuality = options.quality ?? 0.78;
  const maxBytes = options.maxBytes ?? 180 * 1024;

  const img = await loadImageFromFile(file);

  let targetW = img.naturalWidth || img.width;
  let targetH = img.naturalHeight || img.height;

  const scale = Math.min(1, maxWidth / targetW, maxHeight / targetH);
  targetW = Math.max(1, Math.round(targetW * scale));
  targetH = Math.max(1, Math.round(targetH * scale));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Prohlížeč nepodporuje HTML5 Canvas kompresi.');
  }

  let quality = startQuality;
  let result = null;
  let byteSize = Infinity;

  for (let attempt = 0; attempt < 6; attempt++) {
    canvas.width = targetW;
    canvas.height = targetH;

    ctx.clearRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    result = encodeCanvas(canvas, quality);
    byteSize = estimateDataUrlBytes(result.dataUrl);

    if (byteSize <= maxBytes) {
      break;
    }

    if (quality > 0.5) {
      quality = Number((quality - 0.1).toFixed(2));
    } else {
      targetW = Math.max(320, Math.round(targetW * 0.82));
      targetH = Math.max(180, Math.round(targetH * 0.82));
    }
  }

  if (!result || !result.dataUrl.startsWith('data:image/')) {
    throw new Error('Komprese obrázku selhala.');
  }

  if (result.dataUrl.length > 340000) {
    throw new Error('Obrázek se nepodařilo zkomprimovat pod cloudový limit. Zkus jiný soubor.');
  }

  return {
    dataUrl: result.dataUrl,
    byteSize,
    width: targetW,
    height: targetH,
    mimeType: result.mimeType
  };
}
