export const MAX_IMAGE_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_IMAGE_WIDTH_PX = 1400;
const OUTPUT_QUALITY = 0.82;

export interface CompressedImageResult {
  name: string;
  mimeType: string;
  dataUrl: string;
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image for compression.'));
    img.src = src;
  });
}

function canUseCanvas2d(): boolean {
  if (typeof document === 'undefined') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
  try {
    const probe = document.createElement('canvas');
    return Boolean(probe.getContext && probe.getContext('2d'));
  } catch {
    return false;
  }
}

export async function compressImageFile(file: File): Promise<CompressedImageResult> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error(`"${file.name}" is not a supported image file.`);
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    throw new Error(`"${file.name}" exceeds the 15 MB limit.`);
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const fallbackMime = file.type || 'image/png';

  // jsdom / environments without 2D canvas fall back directly to the validated data URL.
  if (!canUseCanvas2d()) {
    return {
      name: file.name,
      mimeType: fallbackMime,
      dataUrl: rawDataUrl,
    };
  }

  try {
    const img = await loadHtmlImage(rawDataUrl);
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;
    if (!naturalWidth || !naturalHeight) {
      return { name: file.name, mimeType: fallbackMime, dataUrl: rawDataUrl };
    }

    const scale = naturalWidth > MAX_IMAGE_WIDTH_PX ? MAX_IMAGE_WIDTH_PX / naturalWidth : 1;
    const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { name: file.name, mimeType: fallbackMime, dataUrl: rawDataUrl };
    }

    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const webpUrl = canvas.toDataURL('image/webp', OUTPUT_QUALITY);
    if (webpUrl.startsWith('data:image/webp')) {
      return { name: file.name, mimeType: 'image/webp', dataUrl: webpUrl };
    }

    const jpegUrl = canvas.toDataURL('image/jpeg', OUTPUT_QUALITY);
    if (jpegUrl.startsWith('data:image/jpeg')) {
      return { name: file.name, mimeType: 'image/jpeg', dataUrl: jpegUrl };
    }

    return { name: file.name, mimeType: fallbackMime, dataUrl: rawDataUrl };
  } catch {
    return { name: file.name, mimeType: fallbackMime, dataUrl: rawDataUrl };
  }
}
