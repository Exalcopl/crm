"use client";

import { useCallback, useMemo } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  OfferItemsSharepointOcrModal,
  type SharePointEntry,
} from "../../../_components/offer-items-sharepoint-ocr-modal";
import {
  extractAndUploadDrawingsFromPdf,
  mergeUploadedDrawingsIntoItems,
} from "../../../_lib/pdf-drawings";
import type { Quote, QuoteItem } from "../../../_lib/quotes";

const QUOTE_OCR_COPY = {
  rootLabel: "Folder wyceny",
  missingSharepointText:
    "Folder SharePoint nie jest jeszcze utworzony dla tej wyceny. Otwórz zakładkę „Pliki”, aby sprawdzić status synchronizacji.",
  existingEntityLabel: "Wycena",
  autoSavedAppendText: "dopisane do wyceny",
  autoSavedReplaceText: "zapisane na wycenie",
  saveButtonTargetText: "pozycji wyceny",
};

export function SharePointOcrModal({
  quote,
  existingItemsCount,
  vatRate,
  onClose,
  onApplyItems,
}: {
  quote: Quote;
  existingItemsCount: number;
  vatRate: number;
  onClose: () => void;
  onApplyItems: (items: QuoteItem[], mode: "replace" | "append") => Promise<void>;
}) {
  const listContents = useAction(api.sharepoint.listFolderContents);
  const runOcrAction = useAction(api.sharepoint.runOcrForFile);
  const getFileForPreview = useAction(api.sharepoint.getFileForPreview);
  const detectItemDrawings = useAction(api.sharepoint.detectItemDrawingsFromPageImages);
  const generateUploadUrl = useMutation(api.orders.generateDrawingUploadUrl);
  const attachDrawingsToOcrVersion = useMutation(
    api.quoteVersions.attachDrawingsToOcrVersion,
  );
  const ocrResultsRaw = useQuery(api.quoteOcr.listByQuote, { quoteId: quote._id });
  const versionsRaw = useQuery(api.quoteVersions.listByQuote, { quoteId: quote._id });

  const ocrByFileId = useMemo(() => {
    const map = new Map<string, number>();
    const list = (ocrResultsRaw ?? []) as Array<{ fileItemId: string; processedAt: number }>;
    for (const r of list) {
      map.set(r.fileItemId, r.processedAt);
    }
    return map;
  }, [ocrResultsRaw]);

  const savedItemsByFileId = useMemo(() => {
    const map = new Map<string, QuoteItem[]>();
    const list = (versionsRaw ?? []) as Array<{
      source?: string;
      fileItemId?: string;
      items?: QuoteItem[];
    }>;
    // listByQuote is ordered desc, so the first OCR version per fileItemId is the latest
    for (const v of list) {
      if (v.source === "ocr" && v.fileItemId && !map.has(v.fileItemId)) {
        map.set(v.fileItemId, Array.isArray(v.items) ? v.items : []);
      }
    }
    return map;
  }, [versionsRaw]);

  const hasSharepoint = Boolean(quote.sharepoint?.subfolderItemId && quote.sharepoint?.driveId);

  const listFolder = useCallback(
    async (folderId?: string) => {
      const res = await listContents({ quoteId: quote._id, folderId });
      return Array.isArray(res) ? (res as SharePointEntry[]) : [];
    },
    [listContents, quote._id],
  );

  const runOcr = useCallback(
    async (file: { fileItemId: string; fileName: string }) => {
      return (await runOcrAction({
        quoteId: quote._id,
        fileItemId: file.fileItemId,
        fileName: file.fileName,
      })) as { items?: QuoteItem[] };
    },
    [runOcrAction, quote._id],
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
      const pdf = await getFileForPreview({ quoteId: quote._id, fileId: fileItemId });
      const uploaded = await extractAndUploadDrawingsFromPdf({
        pdfBase64: pdf.base64,
        fileItemId,
        items,
        detectDrawings: detectItemDrawings,
        generateUploadUrl,
      });
      if (uploaded.length > 0) {
        await attachDrawingsToOcrVersion({
          quoteId: quote._id,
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
      getFileForPreview,
      quote._id,
      detectItemDrawings,
      generateUploadUrl,
      attachDrawingsToOcrVersion,
    ],
  );

  return (
    <OfferItemsSharepointOcrModal
      sourceKey={`quote:${quote._id}`}
      hasSharepoint={hasSharepoint}
      existingItemsCount={existingItemsCount}
      vatRate={vatRate}
      copy={QUOTE_OCR_COPY}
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
