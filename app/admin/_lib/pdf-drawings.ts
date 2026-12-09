import type { Id } from "@/convex/_generated/dataModel";

export type DrawingBbox = {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
};

export type ExtractedDrawingUpload = {
  lp: number;
  drawingStorageId: Id<"_storage">;
  drawingFileItemId: string;
  drawingPage: number;
  drawingBbox: DrawingBbox;
};

export type RenderedPdfPage = {
  page: number;
  canvas: HTMLCanvasElement;
  imageBase64: string;
};

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function renderPdfPagesForDrawings(
  pdfBytes: Uint8Array,
  pageFilter?: Set<number>,
): Promise<RenderedPdfPage[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const pdfDoc = await pdfjs.getDocument({ data: pdfBytes.slice() }).promise;
  const pages: RenderedPdfPage[] = [];

  try {
    const scale = 2.0;
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      if (pageFilter && !pageFilter.has(pageNum)) continue;

      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      const ctx = canvas.getContext("2d");
      if (!ctx) continue;

      // White background prevents transparent PDF surfaces from turning black in JPEG
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvas, viewport }).promise;

      // Downscaled JPEG for fast vision box detection
      const maxDetectWidth = 860;
      const ratio = canvas.width > maxDetectWidth ? maxDetectWidth / canvas.width : 1;
      const detectCanvas = document.createElement("canvas");
      detectCanvas.width = Math.max(1, Math.floor(canvas.width * ratio));
      detectCanvas.height = Math.max(1, Math.floor(canvas.height * ratio));
      const dCtx = detectCanvas.getContext("2d");
      let imageBase64 = "";
      if (dCtx) {
        dCtx.fillStyle = "#ffffff";
        dCtx.fillRect(0, 0, detectCanvas.width, detectCanvas.height);
        dCtx.drawImage(canvas, 0, 0, detectCanvas.width, detectCanvas.height);
        const dataUrl = detectCanvas.toDataURL("image/jpeg", 0.7);
        imageBase64 = dataUrl.split(",")[1] ?? "";
      }
      detectCanvas.width = 0;
      detectCanvas.height = 0;

      pages.push({ page: pageNum, canvas, imageBase64 });
    }
  } finally {
    try {
      await (pdfDoc as { destroy?: () => Promise<void> }).destroy?.();
    } catch {
      /* noop */
    }
  }

  return pages;
}

export function disposeRenderedPages(pages: RenderedPdfPage[]) {
  for (const p of pages) {
    p.canvas.width = 0;
    p.canvas.height = 0;
  }
}

function isRowInk(
  data: Uint8ClampedArray,
  width: number,
  y: number,
  x0: number,
  x1: number,
): boolean {
  for (let x = x0; x <= x1; x++) {
    const idx = (y * width + x) * 4;
    if (data[idx] < 242 || data[idx + 1] < 242 || data[idx + 2] < 242) {
      return true;
    }
  }
  return false;
}

function isColInk(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y0: number,
  y1: number,
): boolean {
  for (let y = y0; y <= y1; y++) {
    const idx = (y * width + x) * 4;
    if (data[idx] < 242 || data[idx + 1] < 242 || data[idx + 2] < 242) {
      return true;
    }
  }
  return false;
}

/**
 * Crops the detected drawing box from a rendered PDF canvas, gently expanding an edge
 * if dark ink touches the border (up to a white gutter) and then trimming outer whitespace.
 */
export async function cropDrawingFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  bbox: DrawingBbox,
): Promise<Blob | null> {
  const ctx = sourceCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  const w = sourceCanvas.width;
  const h = sourceCanvas.height;

  const padX = Math.round(w * 0.008);
  const padY = Math.round(h * 0.008);

  let x0 = Math.max(0, Math.floor((bbox.xmin / 1000) * w) - padX);
  let y0 = Math.max(0, Math.floor((bbox.ymin / 1000) * h) - padY);
  let x1 = Math.min(w - 1, Math.ceil((bbox.xmax / 1000) * w) + padX);
  let y1 = Math.min(h - 1, Math.ceil((bbox.ymax / 1000) * h) + padY);

  if (x1 - x0 < 20 || y1 - y0 < 20) return null;

  const imgData = ctx.getImageData(0, 0, w, h).data;
  const maxExpand = 32;

  // Expand each edge slightly if it lands mid-stroke, stopping at a white gutter (>=4px)
  const expandEdge = (
    checkInk: (pos: number) => boolean,
    start: number,
    delta: -1 | 1,
    limit: number,
  ): number => {
    if (!checkInk(start)) return start;
    let cur = start;
    let whiteRun = 0;
    for (let step = 0; step < maxExpand; step++) {
      const next = cur + delta;
      if (next < 0 || next >= limit) break;
      cur = next;
      if (!checkInk(cur)) {
        whiteRun += 1;
        if (whiteRun >= 4) break;
      } else {
        whiteRun = 0;
      }
    }
    return cur;
  };

  y0 = expandEdge((y) => isRowInk(imgData, w, y, x0, x1), y0, -1, h);
  y1 = expandEdge((y) => isRowInk(imgData, w, y, x0, x1), y1, 1, h);
  x0 = expandEdge((x) => isColInk(imgData, w, x, y0, y1), x0, -1, w);
  x1 = expandEdge((x) => isColInk(imgData, w, x, y0, y1), x1, 1, w);

  // Trim excess empty whitespace inside the box
  while (y0 < y1 - 20 && !isRowInk(imgData, w, y0, x0, x1)) y0 += 1;
  while (y1 > y0 + 20 && !isRowInk(imgData, w, y1, x0, x1)) y1 -= 1;
  while (x0 < x1 - 20 && !isColInk(imgData, w, x0, y0, y1)) x0 += 1;
  while (x1 > x0 + 20 && !isColInk(imgData, w, x1, y0, y1)) x1 -= 1;

  const cropW = x1 - x0 + 1;
  const cropH = y1 - y0 + 1;
  if (cropW < 16 || cropH < 16) return null;

  const margin = 14;
  const outCanvas = document.createElement("canvas");
  outCanvas.width = cropW + margin * 2;
  outCanvas.height = cropH + margin * 2;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) return null;

  outCtx.fillStyle = "#ffffff";
  outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  outCtx.drawImage(sourceCanvas, x0, y0, cropW, cropH, margin, margin, cropW, cropH);

  const blob = await new Promise<Blob | null>((resolve) => {
    outCanvas.toBlob((b) => resolve(b), "image/png");
  });
  outCanvas.width = 0;
  outCanvas.height = 0;
  return blob;
}

export async function uploadDrawingPngBlob(
  blob: Blob,
  generateUploadUrl: () => Promise<string>,
): Promise<Id<"_storage">> {
  const uploadUrl = await generateUploadUrl();
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": "image/png" },
    body: blob,
  });
  if (!res.ok) {
    throw new Error(`Błąd zapisu rysunku w pamięci (${res.status})`);
  }
  const data = (await res.json()) as { storageId?: Id<"_storage"> };
  if (!data.storageId) {
    throw new Error("Nie otrzymano identyfikatora zapisanego rysunku");
  }
  return data.storageId;
}

export function mergeUploadedDrawingsIntoItems<
  T extends { lp: number }
>(items: T[], uploads: ExtractedDrawingUpload[]): Array<T & Partial<ExtractedDrawingUpload>> {
  if (uploads.length === 0) return items;
  const byLp = new Map<number, ExtractedDrawingUpload>();
  for (const u of uploads) byLp.set(u.lp, u);
  return items.map((item) => {
    const match = byLp.get(item.lp);
    return match ? { ...item, ...match } : item;
  });
}

export async function extractAndUploadDrawingsFromPdf(params: {
  pdfBase64: string;
  fileItemId: string;
  items: Array<{
    lp: number;
    description: string;
    drawingPage?: number;
    drawingBbox?: DrawingBbox;
  }>;
  detectDrawings: (args: {
    pageImages: Array<{ page: number; imageBase64: string; mimeType: string }>;
    items: Array<{ lp: number; description: string }>;
  }) => Promise<{
    drawings: Array<{
      lp: number;
      drawingPage: number;
      drawingBbox: DrawingBbox;
    }>;
  }>;
  generateUploadUrl: () => Promise<string>;
  skipVisionDetection?: boolean;
}): Promise<ExtractedDrawingUpload[]> {
  if (params.items.length === 0) return [];

  const bytes = base64ToUint8Array(params.pdfBase64);
  const pageFilter = params.skipVisionDetection
    ? new Set(
        params.items
          .map((it) => it.drawingPage)
          .filter((p): p is number => typeof p === "number" && p >= 1),
      )
    : undefined;

  const renderedPages = await renderPdfPagesForDrawings(
    bytes,
    pageFilter && pageFilter.size > 0 ? pageFilter : undefined,
  );
  if (renderedPages.length === 0) return [];

  try {
    const detectedByLp = new Map<
      number,
      { drawingPage: number; drawingBbox: DrawingBbox }
    >();

    const detectErrors: string[] = [];
    if (!params.skipVisionDetection) {
      // Batch 2 pages at a time so each payload stays compact (~200 KB)
      const chunkSize = 2;
      const detectItems = params.items.map((it) => ({
        lp: it.lp,
        description: it.description,
      }));
      for (let i = 0; i < renderedPages.length; i += chunkSize) {
        const chunk = renderedPages.slice(i, i + chunkSize).filter((p) => p.imageBase64);
        if (chunk.length === 0) continue;
        try {
          const res = await params.detectDrawings({
            pageImages: chunk.map((p) => ({
              page: p.page,
              imageBase64: p.imageBase64,
              mimeType: "image/jpeg",
            })),
            items: detectItems,
          });
          for (const d of res.drawings ?? []) {
            if (!detectedByLp.has(d.lp)) {
              detectedByLp.set(d.lp, {
                drawingPage: d.drawingPage,
                drawingBbox: d.drawingBbox,
              });
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          detectErrors.push(msg);
          console.warn("[pdf-drawings] Błąd precyzyjnej detekcji na obrazach stron:", err);
        }
      }
    }

    // Fallback to initial OCR coordinates for any item not refined on page images
    for (const item of params.items) {
      if (!detectedByLp.has(item.lp) && item.drawingPage && item.drawingBbox) {
        detectedByLp.set(item.lp, {
          drawingPage: item.drawingPage,
          drawingBbox: item.drawingBbox,
        });
      }
    }

    if (detectedByLp.size === 0 && detectErrors.length > 0) {
      throw new Error(detectErrors[0]);
    }

    const pageMap = new Map(renderedPages.map((p) => [p.page, p]));
    const uploaded: ExtractedDrawingUpload[] = [];

    for (const item of params.items) {
      const target = detectedByLp.get(item.lp);
      if (!target) continue;
      const pageEntry = pageMap.get(target.drawingPage);
      if (!pageEntry) continue;

      const blob = await cropDrawingFromCanvas(pageEntry.canvas, target.drawingBbox);
      if (!blob) continue;

      const storageId = await uploadDrawingPngBlob(blob, params.generateUploadUrl);
      uploaded.push({
        lp: item.lp,
        drawingStorageId: storageId,
        drawingFileItemId: params.fileItemId,
        drawingPage: target.drawingPage,
        drawingBbox: target.drawingBbox,
      });
    }

    return uploaded;
  } finally {
    disposeRenderedPages(renderedPages);
  }
}
