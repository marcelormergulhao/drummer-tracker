export const MAX_IMAGE_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_IMAGE_EDGE_PX = 1400;
const OUTPUT_QUALITY = 0.82;

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
]);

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
    img.onerror = () => reject(new Error('Failed to decode image.'));
    img.src = src;
  });
}

function canUseCanvas2d(): boolean {
  if (typeof document === 'undefined') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    // Allow tests that explicitly stub HTMLCanvasElement.prototype.getContext to exercise canvas paths.
    const protoGetContext = HTMLCanvasElement.prototype.getContext as unknown as {
      _isMockFunction?: boolean;
      mock?: unknown;
    };
    if (!protoGetContext?._isMockFunction && !protoGetContext?.mock) {
      return false;
    }
  }
  try {
    const probe = document.createElement('canvas');
    return Boolean(probe.getContext && probe.getContext('2d'));
  } catch {
    return false;
  }
}

export async function compressImageFile(file: File): Promise<CompressedImageResult> {
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    throw new Error(
      `"${file.name}" is not a supported raster image (PNG, JPEG, WebP, GIF, AVIF, or BMP).`,
    );
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    throw new Error(`"${file.name}" exceeds the 15 MB limit.`);
  }

  const rawDataUrl = await readFileAsDataUrl(file);

  // Environments without 2D canvas (e.g., jsdom) return the validated raster data URL.
  if (!canUseCanvas2d()) {
    return {
      name: file.name,
      mimeType: mime,
      dataUrl: rawDataUrl,
    };
  }

  let img: HTMLImageElement;
  try {
    img = await loadHtmlImage(rawDataUrl);
  } catch {
    throw new Error(`"${file.name}" could not be decoded as a valid image.`);
  }

  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;
  if (!naturalWidth || !naturalHeight) {
    throw new Error(`"${file.name}" has invalid image dimensions.`);
  }

  const longestEdge = Math.max(naturalWidth, naturalHeight);
  const scale = longestEdge > MAX_IMAGE_EDGE_PX ? MAX_IMAGE_EDGE_PX / longestEdge : 1;
  const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
  const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error(`Canvas 2D context unavailable for "${file.name}".`);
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

    throw new Error(`Failed to encode compressed image for "${file.name}".`);
  } finally {
    // Explicitly release tablet GPU backing store immediately after encoding.
    canvas.width = 0;
    canvas.height = 0;
  }
}
