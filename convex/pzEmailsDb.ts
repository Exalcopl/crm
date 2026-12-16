import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  internalMutation,
  internalQuery,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { createDocument } from "./_lib/wmsCore";
import { matchCsvLinesCore } from "./_lib/pzOrderMatcher";
import { importPzFromCsvCore } from "./wmsCsvImport";

export const PZ_IMAP_SYNC_KEY = "pz_mail_imap_state";

const attachmentValidator = v.object({
  fileName: v.string(),
  contentType: v.optional(v.string()),
  sizeBytes: v.optional(v.number()),
  storageId: v.optional(v.id("_storage")),
});

const aiAnalysisValidator = v.object({
  isPz: v.boolean(),
  confidence: v.optional(v.string()),
  documentType: v.optional(v.string()),
  reason: v.optional(v.string()),
  supplier: v.optional(v.string()),
  externalDocNumber: v.optional(v.string()),
  deliveryDate: v.optional(v.string()),
  provider: v.optional(v.string()),
  analyzedAt: v.number(),
});

const pzEmailLineInput = v.object({
  quantityPieces: v.number(),
  widthMm: v.optional(v.number()),
  heightMm: v.optional(v.number()),
  thicknessMm: v.optional(v.number()),
  weightKg: v.optional(v.number()),
  ssccCode: v.optional(v.string()),
  externalCode: v.optional(v.string()),
  heatNumber: v.optional(v.string()),
  customAttributes: v.optional(v.any()),
  note: v.optional(v.string()),
  matchedOrderId: v.optional(v.id("orders")),
  matchedMaterialOrderId: v.optional(v.id("orderMaterialOrders")),
  matchedItemLp: v.optional(v.number()),
  matchConfidence: v.optional(
    v.union(
      v.literal("EXACT"),
      v.literal("DIMENSION_EXACT"),
      v.literal("DIMENSION_TOLERANCE"),
      v.literal("AI_HIGH"),
      v.literal("AI_SUGGESTION"),
      v.literal("MANUAL"),
      v.literal("UNMATCHED"),
    ),
  ),
  matchReason: v.optional(v.string()),
});

async function resolveSystemUserId(
  ctx: QueryCtx | MutationCtx,
  preferredUserId?: Id<"users">,
): Promise<Id<"users">> {
  if (preferredUserId) {
    const u = await ctx.db.get(preferredUserId);
    if (u) return u._id;
  }
  const firstUser = await ctx.db.query("users").first();
  if (!firstUser) {
    throw new Error("Brak użytkowników w systemie do przypisania szkicu PZ.");
  }
  return firstUser._id;
}

async function resolveCanonicalSupplierName(
  ctx: QueryCtx | MutationCtx,
  rawSupplier?: string,
  fromEmail?: string,
): Promise<string | undefined> {
  const trimmed = rawSupplier?.trim();
  const allSuppliers = await ctx.db.query("suppliers").collect();
  const active = allSuppliers.filter((s) => s.isActive !== false);

  // 1. Dopasowanie po adresie e-mail nadawcy (jeśli pokrywa się z dostawcą)
  const senderLower = fromEmail?.trim().toLowerCase() || "";
  if (senderLower) {
    const byEmail = active.find(
      (s) =>
        s.email?.trim().toLowerCase() === senderLower ||
        s.orderEmail?.trim().toLowerCase() === senderLower,
    );
    if (byEmail) return byEmail.name;
  }

  // 2. Dopasowanie po nazwie wyekstrahowanej przez AI / z presetu
  if (trimmed) {
    const norm = trimmed.toLowerCase();
    const exact = active.find((s) => s.name.trim().toLowerCase() === norm);
    if (exact) return exact.name;
    const partial = active.find((s) => {
      const sn = s.name.trim().toLowerCase();
      return sn.includes(norm) || norm.includes(sn);
    });
    if (partial) return partial.name;
    return trimmed;
  }

  return undefined;
}

export async function getPzImapSyncStateCore(ctx: QueryCtx) {
  const row = await ctx.db
    .query("systemSettings")
    .withIndex("by_key", (q) => q.eq("key", PZ_IMAP_SYNC_KEY))
    .first();
  return (
    (row?.value as
      | { lastUid: number; uidValidity: number; lastSyncedAt: number }
      | undefined) ?? null
  );
}

export async function savePzImapSyncStateCore(
  ctx: MutationCtx,
  state: { lastUid: number; uidValidity: number; lastSyncedAt: number },
) {
  const existing = await ctx.db
    .query("systemSettings")
    .withIndex("by_key", (q) => q.eq("key", PZ_IMAP_SYNC_KEY))
    .first();
  if (existing) {
    await ctx.db.patch(existing._id, { value: state });
  } else {
    await ctx.db.insert("systemSettings", { key: PZ_IMAP_SYNC_KEY, value: state });
  }
}

export const _getPzImapSyncState = internalQuery({
  args: {},
  handler: async (ctx) => getPzImapSyncStateCore(ctx),
});

export const _savePzImapSyncState = internalMutation({
  args: {
    lastUid: v.number(),
    uidValidity: v.number(),
    lastSyncedAt: v.number(),
  },
  handler: async (ctx, state) => {
    await savePzImapSyncStateCore(ctx, state);
  },
});

export const _hasProcessedMessage = internalQuery({
  args: {
    messageId: v.string(),
    imapUid: v.optional(v.number()),
  },
  handler: async (ctx, { messageId, imapUid }) => {
    const byMsg = await ctx.db
      .query("pzInboxEmails")
      .withIndex("by_messageId", (q) => q.eq("messageId", messageId))
      .first();
    if (byMsg) return true;
    if (imapUid !== undefined) {
      const byUid = await ctx.db
        .query("pzInboxEmails")
        .withIndex("by_imapUid", (q) => q.eq("imapUid", imapUid))
        .first();
      if (byUid) return true;
    }
    return false;
  },
});

export const _getCsvProfileBySignature = internalQuery({
  args: { headerSignature: v.string() },
  handler: async (ctx, { headerSignature }) => {
    return ctx.db
      .query("wms_csv_import_profiles")
      .withIndex("by_signature", (q) => q.eq("headerSignature", headerSignature))
      .first();
  },
});

export const _matchLinesDeterministic = internalQuery({
  args: {
    supplierHint: v.optional(v.string()),
    lines: v.array(
      v.object({
        rowIndex: v.number(),
        productionJob: v.optional(v.string()),
        recipientOrderNumber: v.optional(v.string()),
        supplierOrderNumber: v.optional(v.string()),
        positionNo: v.optional(v.string()),
        widthMm: v.optional(v.number()),
        heightMm: v.optional(v.number()),
        quantityPieces: v.number(),
        ssccCode: v.optional(v.string()),
        description: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { lines, supplierHint }) => {
    return matchCsvLinesCore(ctx, lines, supplierHint);
  },
});

export async function createDraftPzFromEmailCore(
  ctx: MutationCtx,
  args: {
    triggeredByUserId?: Id<"users">;
    messageId: string;
    imapUid?: number;
    from: string;
    to: string[];
    subject: string;
    textBody: string;
    sentAt: number;
    supplier?: string;
    externalDocNumber?: string;
    notes?: string;
    attachments?: Array<{
      fileName: string;
      contentType?: string;
      sizeBytes?: number;
      storageId?: Id<"_storage">;
    }>;
    aiAnalysis: {
      isPz: boolean;
      confidence?: string;
      documentType?: string;
      reason?: string;
      supplier?: string;
      externalDocNumber?: string;
      deliveryDate?: string;
      provider?: string;
      analyzedAt: number;
    };
    lines: Array<{
      quantityPieces: number;
      widthMm?: number;
      heightMm?: number;
      thicknessMm?: number;
      weightKg?: number;
      ssccCode?: string;
      externalCode?: string;
      heatNumber?: string;
      customAttributes?: unknown;
      note?: string;
      matchedOrderId?: Id<"orders">;
      matchedMaterialOrderId?: Id<"orderMaterialOrders">;
      matchedItemLp?: number;
      matchConfidence?:
        | "EXACT"
        | "DIMENSION_EXACT"
        | "DIMENSION_TOLERANCE"
        | "AI_HIGH"
        | "AI_SUGGESTION"
        | "MANUAL"
        | "UNMATCHED";
      matchReason?: string;
    }>;
  },
): Promise<{
  duplicate: boolean;
  emailId: Id<"pzInboxEmails">;
  pzDocumentId?: Id<"wms_documents">;
  pzNumber?: string;
}> {
  const existing = await ctx.db
    .query("pzInboxEmails")
    .withIndex("by_messageId", (q) => q.eq("messageId", args.messageId))
    .first();
  if (existing) {
    return {
      duplicate: true,
      emailId: existing._id,
      pzDocumentId: existing.pzDocumentId,
    };
  }

  const userId = await resolveSystemUserId(ctx, args.triggeredByUserId);
  const resolvedSupplier = await resolveCanonicalSupplierName(
    ctx,
    args.supplier ?? args.aiAnalysis.supplier,
    args.from,
  );
  const extDoc = (args.externalDocNumber ?? args.aiAnalysis.externalDocNumber)?.trim() || undefined;

  const baseNoteParts = [
    `Import z e-maila wz@exalco.pl`,
    `Od: ${args.from}`,
    `Temat: ${args.subject}`,
    args.lines.length === 0
      ? "Wymaga ręcznego uzupełnienia pozycji — oryginalny załącznik WZ dostępny w podglądzie."
      : null,
    args.notes?.trim() || null,
  ].filter(Boolean);
  const notes = baseNoteParts.join(" | ");

  let pzDocumentId: Id<"wms_documents">;
  let pzNumber: string;

  if (args.lines.length > 0) {
    const created = await importPzFromCsvCore(ctx, userId, {
      supplier: resolvedSupplier,
      externalDocNumber: extDoc,
      notes,
      lines: args.lines,
    });
    pzDocumentId = created.documentId;
    pzNumber = created.number;
  } else {
    const created = await createDocument(ctx, userId, {
      type: "PZ",
      supplier: resolvedSupplier,
      externalDocNumber: extDoc,
      notes,
    });
    pzDocumentId = created.id;
    pzNumber = created.number;
  }

  const emailId = await ctx.db.insert("pzInboxEmails", {
    messageId: args.messageId,
    imapUid: args.imapUid,
    from: args.from,
    to: args.to,
    subject: args.subject,
    textBody: args.textBody.slice(0, 8000),
    sentAt: args.sentAt,
    status: "draft_created",
    pzDocumentId,
    attachments: args.attachments,
    aiAnalysis: args.aiAnalysis,
    createdAt: Date.now(),
  });

  return { duplicate: false, emailId, pzDocumentId, pzNumber };
}

export async function recordSkippedOrFailedPzEmailCore(
  ctx: MutationCtx,
  args: {
    messageId: string;
    imapUid?: number;
    from: string;
    to: string[];
    subject: string;
    textBody: string;
    sentAt: number;
    status: "skipped" | "failed";
    aiAnalysis?: {
      isPz: boolean;
      confidence?: string;
      documentType?: string;
      reason?: string;
      supplier?: string;
      externalDocNumber?: string;
      deliveryDate?: string;
      provider?: string;
      analyzedAt: number;
    };
    errorMessage?: string;
  },
): Promise<{ duplicate: boolean; emailId: Id<"pzInboxEmails"> }> {
  const existing = await ctx.db
    .query("pzInboxEmails")
    .withIndex("by_messageId", (q) => q.eq("messageId", args.messageId))
    .first();
  if (existing) {
    return { duplicate: true, emailId: existing._id };
  }

  const emailId = await ctx.db.insert("pzInboxEmails", {
    messageId: args.messageId,
    imapUid: args.imapUid,
    from: args.from,
    to: args.to,
    subject: args.subject,
    textBody: args.textBody.slice(0, 4000),
    sentAt: args.sentAt,
    status: args.status,
    aiAnalysis: args.aiAnalysis,
    errorMessage: args.errorMessage,
    createdAt: Date.now(),
  });

  return { duplicate: false, emailId };
}

export const _createDraftPzFromEmail = internalMutation({
  args: {
    triggeredByUserId: v.optional(v.id("users")),
    messageId: v.string(),
    imapUid: v.optional(v.number()),
    from: v.string(),
    to: v.array(v.string()),
    subject: v.string(),
    textBody: v.string(),
    sentAt: v.number(),
    supplier: v.optional(v.string()),
    externalDocNumber: v.optional(v.string()),
    notes: v.optional(v.string()),
    attachments: v.optional(v.array(attachmentValidator)),
    aiAnalysis: aiAnalysisValidator,
    lines: v.array(pzEmailLineInput),
  },
  handler: async (ctx, args) => createDraftPzFromEmailCore(ctx, args),
});

export const _recordSkippedOrFailedPzEmail = internalMutation({
  args: {
    messageId: v.string(),
    imapUid: v.optional(v.number()),
    from: v.string(),
    to: v.array(v.string()),
    subject: v.string(),
    textBody: v.string(),
    sentAt: v.number(),
    status: v.union(v.literal("skipped"), v.literal("failed")),
    aiAnalysis: v.optional(aiAnalysisValidator),
    errorMessage: v.optional(v.string()),
  },
  handler: async (ctx, args) => recordSkippedOrFailedPzEmailCore(ctx, args),
});

export const getByPzDocument = query({
  args: { documentId: v.id("wms_documents") },
  handler: async (ctx, { documentId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    const record = await ctx.db
      .query("pzInboxEmails")
      .withIndex("by_pzDocumentId", (q) => q.eq("pzDocumentId", documentId))
      .first();
    if (!record) return null;

    const attachments = await Promise.all(
      (record.attachments ?? []).map(async (att) => ({
        ...att,
        url: att.storageId ? await ctx.storage.getUrl(att.storageId) : null,
      })),
    );

    return {
      _id: record._id,
      from: record.from,
      subject: record.subject,
      sentAt: record.sentAt,
      aiAnalysis: record.aiAnalysis,
      attachments,
    };
  },
});

export const getSyncStatus = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    const state = await getPzImapSyncStateCore(ctx);
    const since24h = Date.now() - 24 * 60 * 60 * 1000;
    const recent = await ctx.db
      .query("pzInboxEmails")
      .withIndex("by_sentAt", (q) => q.gte("sentAt", since24h))
      .collect();

    return {
      lastSyncedAt: state?.lastSyncedAt ?? null,
      draftsLast24h: recent.filter((r) => r.status === "draft_created").length,
      skippedLast24h: recent.filter((r) => r.status === "skipped").length,
    };
  },
});
