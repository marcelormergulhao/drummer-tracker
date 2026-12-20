import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_IMAGE_EDGE_PX, MAX_IMAGE_FILE_BYTES, compressImageFile } from './imageCompression';

describe('imageCompression trust-boundary validation', () => {
  const originalImage = globalThis.Image;

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.Image = originalImage;
  });

  // @rule F5-R2 (guard)
  it('rejects SVG and non-raster MIME types', async () => {
    const svg = new File(['<svg><script>alert(1)</script></svg>'], 'chart.svg', {
      type: 'image/svg+xml',
    });
    await expect(compressImageFile(svg)).rejects.toThrow(/not a supported raster image/i);

    const text = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(compressImageFile(text)).rejects.toThrow(/not a supported raster image/i);
  });

  // @rule F5-R2 (guard)
  it('rejects files larger than the 15 MB limit', async () => {
    const oversized = new File(['x'], 'huge.png', { type: 'image/png' });
    Object.defineProperty(oversized, 'size', { value: MAX_IMAGE_FILE_BYTES + 1 });

    await expect(compressImageFile(oversized)).rejects.toThrow(/exceeds the 15 MB limit/i);
  });

  // @rule F5-R2 (guard)
  it('rejects corrupt images instead of silently falling back to raw bytes when canvas is available', async () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);

    class BrokenImage {
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    globalThis.Image = BrokenImage as unknown as typeof Image;

    const corrupt = new File(['not-a-real-png'], 'corrupt.png', { type: 'image/png' });
    await expect(compressImageFile(corrupt)).rejects.toThrow(/could not be decoded as a valid image/i);
    expect(drawImage).not.toHaveBeenCalled();
  });

  it('scales down tall images using the longest edge and clears canvas dimensions after encoding', async () => {
    const drawImage = vi.fn();
    const createdCanvases: HTMLCanvasElement[] = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const el = origCreate(tag);
      if (tag === 'canvas') createdCanvases.push(el as HTMLCanvasElement);
      return el;
    }) as typeof document.createElement);

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/webp;base64,AAAA');

    class TallImage {
      naturalWidth = 1000;
      naturalHeight = 2800;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = TallImage as unknown as typeof Image;

    const tall = new File(['fake-png'], 'tall-chart.png', { type: 'image/png' });
    const result = await compressImageFile(tall);

    expect(result.mimeType).toBe('image/webp');
    expect(result.dataUrl).toBe('data:image/webp;base64,AAAA');
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 500, MAX_IMAGE_EDGE_PX);

    // Final canvas used for encoding was cleared to release GPU memory
    const encodeCanvas = createdCanvases[createdCanvases.length - 1];
    expect(encodeCanvas.width).toBe(0);
    expect(encodeCanvas.height).toBe(0);
  });
});
