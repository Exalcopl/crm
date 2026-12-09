import type { DrawingBbox } from "./itemSchema";

export type NormalizedOcrItem = {
  lp: number;
  description: string;
  quantity: number | null;
  unit?: string;
  priceNetto: number | null;
  valueNetto: number | null;
  drawingPage?: number;
  drawingBbox?: DrawingBbox;
};

export type RawOcrDrawing = {
  strona?: unknown;
  ymin?: unknown;
  xmin?: unknown;
  ymax?: unknown;
  xmax?: unknown;
};

export type RawOcrPayload = {
  pozycje?: Array<{
    lp?: unknown;
    opis?: unknown;
    ilosc?: unknown;
    jednostka?: unknown;
    cena_netto?: unknown;
    wartosc_netto?: unknown;
    rysunek?: RawOcrDrawing | null;
  }> | null;
  cena_calosciowa_netto?: unknown;
  podsumowanie?: {
    netto?: unknown;
    vat?: unknown;
    brutto?: unknown;
    waluta?: string | null;
  } | null;
};

export function parseDrawingMeta(raw: RawOcrDrawing | null | undefined): {
  drawingPage?: number;
  drawingBbox?: DrawingBbox;
} {
  if (!raw || typeof raw !== "object") return {};
  const strona = parseOcrNumeric(raw.strona);
  const ymin = parseOcrNumeric(raw.ymin);
  const xmin = parseOcrNumeric(raw.xmin);
  const ymax = parseOcrNumeric(raw.ymax);
  const xmax = parseOcrNumeric(raw.xmax);

  if (
    strona == null ||
    ymin == null ||
    xmin == null ||
    ymax == null ||
    xmax == null
  ) {
    return {};
  }

  const page = Math.floor(strona);
  if (page < 1) return {};

  const clamp = (val: number) => Math.max(0, Math.min(1000, Math.round(val)));
  const cYmin = clamp(ymin);
  const cXmin = clamp(xmin);
  const cYmax = clamp(ymax);
  const cXmax = clamp(xmax);

  if (cYmax - cYmin < 15 || cXmax - cXmin < 15) return {};

  return {
    drawingPage: page,
    drawingBbox: { ymin: cYmin, xmin: cXmin, ymax: cYmax, xmax: cXmax },
  };
}

export function parseOcrNumeric(val: unknown): number | null {
  if (typeof val === "number" && !isNaN(val)) return val;
  if (val == null) return null;
  const str = String(val)
    .replace(/\s+/g, "")
    .replace(/PLN|EUR|USD|zł|szt\.|szt|kpl\.|kpl|m2|mb|kg|usł\.|usł|m/gi, "")
    .replace(/,/g, ".");
  if (!str) return null;
  const num = parseFloat(str);
  return isNaN(num) ? null : num;
}

export function normalizeOcrItems(
  ocrJson: RawOcrPayload,
  vatRate: number,
): {
  items: NormalizedOcrItem[];
  valueNetto: number;
  valueVat: number;
  valueBrutto: number;
} {
  const rawItems = Array.isArray(ocrJson.pozycje) ? ocrJson.pozycje : [];

  const mapped: NormalizedOcrItem[] = [];
  for (const p of rawItems) {
    if (!p || typeof p !== "object") continue;
    const description = p.opis != null ? String(p.opis).trim() : "";
    const quantity = parseOcrNumeric(p.ilosc);
    const unit =
      p.jednostka != null && String(p.jednostka).trim()
        ? String(p.jednostka).trim()
        : undefined;
    const rawPrice = parseOcrNumeric(p.cena_netto);
    const rawVal = parseOcrNumeric(p.wartosc_netto);

    let priceNetto: number | null = rawPrice;
    let valueNetto: number | null = rawVal;

    if (valueNetto != null) {
      if (priceNetto == null && quantity != null && quantity > 0) {
        priceNetto = Number((valueNetto / quantity).toFixed(2));
      }
    } else if (quantity != null && priceNetto != null) {
      valueNetto = Number((quantity * priceNetto).toFixed(2));
    }

    if (!description && valueNetto == null && priceNetto == null) {
      continue;
    }

    const drawingMeta = parseDrawingMeta(p.rysunek);

    mapped.push({
      lp: mapped.length + 1,
      description,
      quantity,
      unit,
      priceNetto,
      valueNetto,
      ...drawingMeta,
    });
  }

  const anyItemHasValue = mapped.some((it) => it.valueNetto != null);
  const lumpSum = parseOcrNumeric(ocrJson.cena_calosciowa_netto);

  if (!anyItemHasValue && lumpSum != null && lumpSum > 0) {
    mapped.push({
      lp: mapped.length + 1,
      description: "Cena całościowa oferty",
      quantity: 1,
      unit: "kpl",
      priceNetto: lumpSum,
      valueNetto: lumpSum,
    });
  }

  const items = mapped.map((it, idx) => ({
    ...it,
    lp: idx + 1,
  }));

  const itemsSumNetto = Number(
    items.reduce((sum, it) => sum + (it.valueNetto ?? 0), 0).toFixed(2),
  );
  const hasAnyPricedItem = items.some((it) => it.valueNetto != null);
  const valueNetto = hasAnyPricedItem
    ? itemsSumNetto
    : (parseOcrNumeric(ocrJson.podsumowanie?.netto) ?? 0);
  const valueVat = Number(((valueNetto * vatRate) / 100).toFixed(2));
  const valueBrutto = Number((valueNetto + valueVat).toFixed(2));

  return {
    items,
    valueNetto,
    valueVat,
    valueBrutto,
  };
}
