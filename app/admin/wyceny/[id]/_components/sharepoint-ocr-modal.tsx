"use client";

import { useCallback, useMemo } from "react";
import { useAction, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  OfferItemsSharepointOcrModal,
  type SharePointEntry,
} from "../../../_components/offer-items-sharepoint-ocr-modal";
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

  return (
    <OfferItemsSharepointOcrModal
      sourceKey={`quote:${quote._id}`}
      hasSharepoint={hasSharepoint}
      existingItemsCount={existingItemsCount}
      vatRate={vatRate}
      copy={QUOTE_OCR_COPY}
      listFolder={listFolder}
      runOcr={runOcr}
      ocrByFileId={ocrByFileId}
      savedItemsByFileId={savedItemsByFileId}
      onClose={onClose}
      onApplyItems={onApplyItems}
    />
  );
}
