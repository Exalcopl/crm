"use client";

import { useCallback, useMemo } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import {
  OfferItemsSharepointOcrModal,
  type SharePointEntry,
} from "../../../_components/offer-items-sharepoint-ocr-modal";
import {
  extractAndUploadDrawingsFromPdf,
  mergeUploadedDrawingsIntoItems,
} from "../../../_lib/pdf-drawings";
import type { QuoteItem } from "../../../_lib/quotes";

const ORDER_OCR_COPY = {
  rootLabel: "Folder zlecenia",
  missingSharepointText:
    "Folder SharePoint nie jest jeszcze utworzony dla tego zlecenia. Otwórz zakładkę „Szczegóły”, aby sprawdzić status plików.",
  existingEntityLabel: "Zlecenie",
  autoSavedAppendText: "dopisane do zlecenia",
  autoSavedReplaceText: "zapisane na zleceniu",
  saveButtonTargetText: "pozycji zlecenia",
};

export function OrderItemsSharePointOcrModal({
  order,
  quote,
  existingItemsCount,
  vatRate,
  canReplace,
  onClose,
  onApplyItems,
}: {
  order: Doc<"orders">;
  quote?: {
    _id: Doc<"quotes">["_id"];
    sharepoint?: { subfolderItemId?: string; driveId?: string };
  } | null;
  existingItemsCount: number;
  vatRate: number;
  canReplace: boolean;
  onClose: () => void;
  onApplyItems: (items: QuoteItem[], mode: "replace" | "append") => Promise<void>;
}) {
  const listQuoteFolder = useAction(api.sharepoint.listFolderContents);
  const listOrderFolder = useAction(api.sharepoint.listOrderFolderContents);
  const runOrderItemsOcr = useAction(api.sharepoint.runOrderItemsOcrForFile);
  const getOfferPdfForOrder = useAction(api.sharepoint.getOfferPdfForOrder);
  const detectItemDrawings = useAction(api.sharepoint.detectItemDrawingsFromPageImages);
  const generateUploadUrl = useMutation(api.orders.generateDrawingUploadUrl);
  const attachDrawingsToResult = useMutation(api.orderOcr.attachDrawingsToResult);

  const orderOcrRaw = useQuery(api.orderOcr.listByOrder, { orderId: order._id });
  const quoteOcrRaw = useQuery(
    api.quoteOcr.listByQuote,
    quote?._id ? { quoteId: quote._id } : "skip",
  );
  const quoteVersionsRaw = useQuery(
    api.quoteVersions.listByQuote,
    quote?._id ? { quoteId: quote._id } : "skip",
  );

  const hasQuoteSp = Boolean(quote?.sharepoint?.subfolderItemId && quote?.sharepoint?.driveId);
  const hasOrderSp = Boolean(order.sharepoint?.subfolderItemId && order.sharepoint?.driveId);
  const sourceType: "quote" | "order" | null = hasQuoteSp
    ? "quote"
    : hasOrderSp
      ? "order"
      : null;

  const ocrByFileId = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of (quoteOcrRaw ?? []) as Array<{ fileItemId: string; processedAt: number }>) {
      map.set(r.fileItemId, r.processedAt);
    }
    for (const r of orderOcrRaw ?? []) {
      map.set(r.fileItemId, r.processedAt);
    }
    return map;
  }, [quoteOcrRaw, orderOcrRaw]);

  const savedItemsByFileId = useMemo(() => {
    const map = new Map<string, QuoteItem[]>();
    const versions = (quoteVersionsRaw ?? []) as Array<{
      source?: string;
      fileItemId?: string;
      items?: QuoteItem[];
    }>;
    for (const v of versions) {
      if (v.source === "ocr" && v.fileItemId && !map.has(v.fileItemId)) {
        map.set(v.fileItemId, Array.isArray(v.items) ? v.items : []);
      }
    }
    // Nowsze skany bezpośrednio ze zlecenia mają pierwszeństwo
    const sortedOrderOcr = [...(orderOcrRaw ?? [])].sort(
      (a, b) => b.processedAt - a.processedAt,
    );
    for (const r of sortedOrderOcr) {
      map.set(r.fileItemId, r.items);
    }
    return map;
  }, [quoteVersionsRaw, orderOcrRaw]);

  const listFolder = useCallback(
    async (folderId?: string) => {
      const res =
        sourceType === "quote" && quote
          ? await listQuoteFolder({ quoteId: quote._id, folderId })
          : await listOrderFolder({ orderId: order._id, folderId });
      return Array.isArray(res) ? (res as SharePointEntry[]) : [];
    },
    [sourceType, quote, order._id, listQuoteFolder, listOrderFolder],
  );

  const runOcr = useCallback(
    async (file: { fileItemId: string; fileName: string }) => {
      return (await runOrderItemsOcr({
        orderId: order._id,
        fileItemId: file.fileItemId,
        fileName: file.fileName,
      })) as { items?: QuoteItem[] };
    },
    [runOrderItemsOcr, order._id],
  );

  const extractDrawingsForFile = useCallback(
    async ({
      fileItemId,
      items,
    }: {
      fileItemId: string;
      fileName: string;
      items: QuoteItem[];
    }) => {
      const pdf = await getOfferPdfForOrder({ orderId: order._id, fileId: fileItemId });
      const uploaded = await extractAndUploadDrawingsFromPdf({
        pdfBase64: pdf.base64,
        fileItemId,
        items,
        detectDrawings: detectItemDrawings,
        generateUploadUrl,
      });
      if (uploaded.length > 0) {
        await attachDrawingsToResult({
          orderId: order._id,
          fileItemId,
          drawings: uploaded.map((u) => ({
            lp: u.lp,
            drawingStorageId: u.drawingStorageId,
            drawingPage: u.drawingPage,
            drawingBbox: u.drawingBbox,
          })),
        });
      }
      return mergeUploadedDrawingsIntoItems(items, uploaded);
    },
    [
      getOfferPdfForOrder,
      order._id,
      detectItemDrawings,
      generateUploadUrl,
      attachDrawingsToResult,
    ],
  );

  return (
    <OfferItemsSharepointOcrModal
      sourceKey={`order:${order._id}:${sourceType ?? "none"}`}
      hasSharepoint={Boolean(sourceType)}
      existingItemsCount={existingItemsCount}
      vatRate={vatRate}
      canReplace={canReplace}
      copy={ORDER_OCR_COPY}
      listFolder={listFolder}
      runOcr={runOcr}
      extractDrawingsForFile={extractDrawingsForFile}
      ocrByFileId={ocrByFileId}
      savedItemsByFileId={savedItemsByFileId}
      onClose={onClose}
      onApplyItems={onApplyItems}
    />
  );
}
