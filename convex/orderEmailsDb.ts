import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { computeMaterialOrderReceiptSummary } from "./orderMaterialOrders";

const IMAP_SYNC_KEY = "order_mail_imap_state";

export function buildThreadTokenForMaterialOrder(
  materialOrderId: Id<"orderMaterialOrders">,
  existingToken?: string
): string {
  if (existingToken && existingToken.trim()) return existingToken.trim();
  const suffix = String(materialOrderId).replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase();
  return `EX-ZAM-${suffix}`;
}

export async function resolveSupplierForMaterialOrder(
  ctx: QueryCtx | MutationCtx,
  matOrder: Doc<"orderMaterialOrders">
): Promise<{
  supplier: Doc<"suppliers"> | null;
  orderEmail: string | undefined;
  generalEmail: string | undefined;
}> {
  let supplier: Doc<"suppliers"> | null = matOrder.supplierId
    ? await ctx.db.get(matOrder.supplierId)
    : null;

  if (!supplier) {
    const targetLower = matOrder.supplierName.trim().toLowerCase();
    const allSuppliers = await ctx.db.query("suppliers").collect();
    supplier =
      allSuppliers.find((s) => s.name.trim().toLowerCase() === targetLower) ?? null;
  }

  return {
    supplier,
    orderEmail: supplier?.orderEmail?.trim() || undefined,
    generalEmail: supplier?.email?.trim() || undefined,
  };
}

export function extractThreadTokenFromText(text: string): string | null {
  const match = text.match(/\[(EX-ZAM-[A-Z0-9]+)\]/i) ?? text.match(/\b(EX-ZAM-[A-Z0-9]{4,12})\b/i);
  return match ? match[1]!.toUpperCase() : null;
}

export const listByMaterialOrder = query({
  args: { materialOrderId: v.id("orderMaterialOrders") },
  handler: async (ctx, { materialOrderId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    const matOrder = await ctx.db.get(materialOrderId);
    if (!matOrder) return null;

    const { supplier, orderEmail, generalEmail } = await resolveSupplierForMaterialOrder(
      ctx,
      matOrder
    );

    const rows = await ctx.db
      .query("materialOrderEmails")
      .withIndex("by_materialOrder", (q) => q.eq("materialOrderId", materialOrderId))
      .collect();

    rows.sort((a, b) => a.sentAt - b.sentAt);

    const emails = await Promise.all(
      rows.map(async (em) => {
        const attachmentsWithUrls = await Promise.all(
          (em.attachments ?? []).map(async (att) => ({
            ...att,
            url: att.storageId ? await ctx.storage.getUrl(att.storageId) : null,
          }))
        );
        return {
          ...em,
          attachments: attachmentsWithUrls,
        };
      })
    );

    return {
      emails,
      supplierId: supplier?._id ?? null,
      supplierName: matOrder.supplierName,
      supplierOrderEmail: orderEmail ?? null,
      supplierGeneralEmail: generalEmail ?? null,
      threadToken: buildThreadTokenForMaterialOrder(materialOrderId, matOrder.emailThreadToken),
      unreadRepliesCount: matOrder.unreadRepliesCount ?? 0,
    };
  },
});

export const getComposePreview = query({
  args: { materialOrderId: v.id("orderMaterialOrders") },
  handler: async (ctx, { materialOrderId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    const matOrder = await ctx.db.get(materialOrderId);
    if (!matOrder) return null;

    const order = await ctx.db.get(matOrder.orderId);
    if (!order) return null;

    const { supplier, orderEmail, generalEmail } = await resolveSupplierForMaterialOrder(
      ctx,
      matOrder
    );

    const existingEmails = await ctx.db
      .query("materialOrderEmails")
      .withIndex("by_materialOrder", (q) => q.eq("materialOrderId", materialOrderId))
      .collect();

    const threadToken = buildThreadTokenForMaterialOrder(
      materialOrderId,
      matOrder.emailThreadToken
    );

    const orderTag = order.customLabel
      ? `${order.orderNumber} (${order.customLabel})`
      : order.orderNumber;

    const defaultSubject = `Zamówienie ${orderTag} – ${matOrder.materialName} [${threadToken}]`;

    const defaultNote =
      `Dzień dobry,\n\n` +
      `przesyłamy zamówienie materiałów do zlecenia ${orderTag} (${matOrder.materialName}).\n\n` +
      `Prosimy o odpowiedź bezpośrednio w tym wątku e-mail z:\n` +
      `1. Potwierdzeniem przyjęcia zamówienia do realizacji,\n` +
      `2. Wskazaniem planowanej daty odbioru / dostawy.`;

    return {
      materialOrderId,
      orderId: order._id,
      orderNumber: order.orderNumber,
      customLabel: order.customLabel ?? null,
      materialName: matOrder.materialName,
      supplierId: supplier?._id ?? null,
      supplierName: supplier?.name ?? matOrder.supplierName,
      supplierOrderEmail: orderEmail ?? null,
      supplierGeneralEmail: generalEmail ?? null,
      senderEmail: "zamowienia@exalco.pl",
      threadToken,
      defaultSubject,
      defaultNote,
      expectedPickupDate: matOrder.expectedPickupDate ?? null,
      existingOutboundCount: existingEmails.filter(
        (e) => e.direction === "outbound" && e.status === "sent"
      ).length,
      items: matOrder.items.map((it) => ({
        lp: it.lp,
        sku: it.materialSku ?? null,
        description:
          it.description ||
          it.glassPosition ||
          (it.widthMm && it.heightMm ? `${it.widthMm} × ${it.heightMm} mm` : "Pozycja"),
        widthMm: it.widthMm ?? null,
        heightMm: it.heightMm ?? null,
        quantity: it.quantity,
        unit: it.unit || "szt.",
        pricePerUnit: it.pricePerUnit ?? null,
        priceTotal: it.priceTotal,
      })),
    };
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return ctx.storage.generateUploadUrl();
  },
});

export const markThreadRead = mutation({
  args: { materialOrderId: v.id("orderMaterialOrders") },
  handler: async (ctx, { materialOrderId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return;
    const matOrder = await ctx.db.get(materialOrderId);
    if (!matOrder) return;
    if ((matOrder.unreadRepliesCount ?? 0) > 0) {
      await ctx.db.patch(materialOrderId, { unreadRepliesCount: 0 });
    }
  },
});

export const saveSupplierOrderEmail = mutation({
  args: {
    supplierId: v.id("suppliers"),
    orderEmail: v.string(),
  },
  handler: async (ctx, { supplierId, orderEmail }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    const cleaned = orderEmail.trim();
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      throw new Error("Podaj prawidłowy adres e-mail na zamówienia.");
    }
    const supplier = await ctx.db.get(supplierId);
    if (!supplier) throw new Error("Dostawca nie istnieje.");
    await ctx.db.patch(supplierId, {
      orderEmail: cleaned,
      updatedAt: Date.now(),
    });
    return cleaned;
  },
});

export const _getSendContext = internalQuery({
  args: {
    materialOrderId: v.id("orderMaterialOrders"),
    callerId: v.union(v.id("users"), v.null()),
  },
  handler: async (ctx, { materialOrderId, callerId }) => {
    const matOrder = await ctx.db.get(materialOrderId);
    if (!matOrder) return null;

    const order = await ctx.db.get(matOrder.orderId);
    if (!order) return null;

    const { supplier, orderEmail, generalEmail } = await resolveSupplierForMaterialOrder(
      ctx,
      matOrder
    );

    const caller = callerId ? await ctx.db.get(callerId) : null;

    const existingEmails = await ctx.db
      .query("materialOrderEmails")
      .withIndex("by_materialOrder", (q) => q.eq("materialOrderId", materialOrderId))
      .collect();
    existingEmails.sort((a, b) => a.sentAt - b.sentAt);

    const messageIds = existingEmails
      .map((e) => e.messageId)
      .filter((id) => Boolean(id));

    return {
      matOrder,
      order,
      supplierId: supplier?._id ?? null,
      supplierOrderEmail: orderEmail ?? null,
      supplierGeneralEmail: generalEmail ?? null,
      callerName: caller?.name || caller?.email || "System",
      threadToken: buildThreadTokenForMaterialOrder(materialOrderId, matOrder.emailThreadToken),
      latestMessageId: messageIds[messageIds.length - 1] ?? null,
      references: messageIds.slice(-10),
    };
  },
});

export async function recordOutboundEmailCore(
  ctx: MutationCtx,
  args: {
    materialOrderId: Id<"orderMaterialOrders">;
    from: string;
    to: string[];
    subject: string;
    textBody: string;
    htmlBody?: string;
    messageId: string;
    inReplyTo?: string;
    references?: string[];
    status: "sent" | "failed";
    errorMessage?: string;
    sentByUserId?: Id<"users"> | null;
    sentByName?: string;
    attachments?: Array<{
      fileName: string;
      contentType?: string;
      sizeBytes?: number;
      storageId?: Id<"_storage">;
    }>;
    markAsOrdered?: boolean;
    threadToken?: string;
    supplierId?: Id<"suppliers"> | null;
    sentAt?: number;
  }
) {
  const matOrder = await ctx.db.get(args.materialOrderId);
  if (!matOrder) throw new Error("Zamówienie nie istnieje.");

  const now = args.sentAt ?? Date.now();
  const token = buildThreadTokenForMaterialOrder(
    args.materialOrderId,
    args.threadToken ?? matOrder.emailThreadToken
  );

  const emailId = await ctx.db.insert("materialOrderEmails", {
    materialOrderId: args.materialOrderId,
    orderId: matOrder.orderId,
    direction: "outbound",
    from: args.from,
    to: args.to,
    subject: args.subject,
    textBody: args.textBody,
    ...(args.htmlBody ? { htmlBody: args.htmlBody } : {}),
    messageId: args.messageId,
    ...(args.inReplyTo ? { inReplyTo: args.inReplyTo } : {}),
    ...(args.references && args.references.length > 0 ? { references: args.references } : {}),
    status: args.status,
    ...(args.errorMessage ? { errorMessage: args.errorMessage } : {}),
    ...(args.sentByUserId ? { sentByUserId: args.sentByUserId } : {}),
    ...(args.sentByName ? { sentByName: args.sentByName } : {}),
    ...(args.attachments && args.attachments.length > 0
      ? { attachments: args.attachments }
      : {}),
    sentAt: now,
    createdAt: now,
  });

  const patch: Record<string, unknown> = {
    emailThreadToken: token,
    lastEmailAt: now,
    emailsCount: (matOrder.emailsCount ?? 0) + 1,
    updatedAt: now,
  };
  if (args.supplierId && !matOrder.supplierId) {
    patch.supplierId = args.supplierId;
  }
  if (args.markAsOrdered && args.status === "sent") {
    patch.orderStatus = "zamowione";
    if (matOrder.pickedUp) {
      patch.pickedUp = false;
      patch.pickedUpAt = undefined;
    }
  }
  await ctx.db.patch(args.materialOrderId, patch);

  await ctx.db.insert("orderActivity", {
    orderId: matOrder.orderId,
    type: args.status === "sent" ? "material_order_email_sent" : "material_order_email_failed",
    title:
      args.status === "sent"
        ? `Wysłano e-mail z zamówieniem (${matOrder.supplierName})`
        : `Błąd wysyłki e-maila (${matOrder.supplierName})`,
    detail:
      args.status === "sent"
        ? `Do: ${args.to.join(", ")} · Temat: ${args.subject}`
        : args.errorMessage || "Nieznany błąd SMTP",
    authorId: args.sentByUserId ?? null,
    authorName: args.sentByName ?? "System",
    createdAt: now,
  });

  return emailId;
}

export const _recordOutboundEmail = internalMutation({
  args: {
    materialOrderId: v.id("orderMaterialOrders"),
    from: v.string(),
    to: v.array(v.string()),
    subject: v.string(),
    textBody: v.string(),
    htmlBody: v.optional(v.string()),
    messageId: v.string(),
    inReplyTo: v.optional(v.string()),
    references: v.optional(v.array(v.string())),
    status: v.union(v.literal("sent"), v.literal("failed")),
    errorMessage: v.optional(v.string()),
    sentByUserId: v.optional(v.union(v.id("users"), v.null())),
    sentByName: v.optional(v.string()),
    attachments: v.optional(
      v.array(
        v.object({
          fileName: v.string(),
          contentType: v.optional(v.string()),
          sizeBytes: v.optional(v.number()),
          storageId: v.optional(v.id("_storage")),
        })
      )
    ),
    markAsOrdered: v.optional(v.boolean()),
    threadToken: v.optional(v.string()),
    supplierId: v.optional(v.union(v.id("suppliers"), v.null())),
    sentAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    return recordOutboundEmailCore(ctx, args);
  },
});

export async function ingestInboundEmailCore(
  ctx: MutationCtx,
  args: {
    messageId: string;
    inReplyTo?: string;
    references?: string[];
    imapUid?: number;
    from: string;
    to: string[];
    subject: string;
    textBody: string;
    htmlBody?: string;
    sentAt: number;
    attachments?: Array<{
      fileName: string;
      contentType?: string;
      sizeBytes?: number;
      storageId?: Id<"_storage">;
    }>;
  }
): Promise<{
  matched: boolean;
  duplicate: boolean;
  materialOrderId?: Id<"orderMaterialOrders">;
  emailId?: Id<"materialOrderEmails">;
}> {
  // 1. Deduplikacja po messageId i imapUid
  const existingByMsgId = await ctx.db
    .query("materialOrderEmails")
    .withIndex("by_messageId", (q) => q.eq("messageId", args.messageId))
    .first();
  if (existingByMsgId) {
    return { matched: true, duplicate: true, materialOrderId: existingByMsgId.materialOrderId };
  }

  if (args.imapUid !== undefined) {
    const existingByUid = await ctx.db
      .query("materialOrderEmails")
      .withIndex("by_imapUid", (q) => q.eq("imapUid", args.imapUid))
      .first();
    if (existingByUid) {
      return { matched: true, duplicate: true, materialOrderId: existingByUid.materialOrderId };
    }
  }

  // 2. Dopasowanie wątku po In-Reply-To / References
  let matchedMatOrderId: Id<"orderMaterialOrders"> | null = null;
  const candidateMsgIds: string[] = [];
  if (args.inReplyTo?.trim()) candidateMsgIds.push(args.inReplyTo.trim());
  for (const ref of args.references ?? []) {
    if (ref.trim()) candidateMsgIds.push(ref.trim());
  }

  for (const candId of candidateMsgIds) {
    const parent = await ctx.db
      .query("materialOrderEmails")
      .withIndex("by_messageId", (q) => q.eq("messageId", candId))
      .first();
    if (parent) {
      matchedMatOrderId = parent.materialOrderId;
      break;
    }
  }

  // 3. Fallback dopasowania po tokenie [EX-ZAM-XXXXXX] w temacie lub treści
  if (!matchedMatOrderId) {
    const token =
      extractThreadTokenFromText(args.subject) ?? extractThreadTokenFromText(args.textBody);
    if (token) {
      const byToken = await ctx.db
        .query("orderMaterialOrders")
        .withIndex("by_emailThreadToken", (q) => q.eq("emailThreadToken", token))
        .first();
      if (byToken) {
        matchedMatOrderId = byToken._id;
      } else {
        // Jeśli token nie był jeszcze zapisany na orderMaterialOrders, sprawdź po końcówce ID
        const suffix = token.replace(/^EX-ZAM-/i, "").toUpperCase();
        const allMatOrders = await ctx.db.query("orderMaterialOrders").collect();
        const hit = allMatOrders.find((mo) =>
          String(mo._id)
            .replace(/[^a-zA-Z0-9]/g, "")
            .slice(-6)
            .toUpperCase() === suffix
        );
        if (hit) matchedMatOrderId = hit._id;
      }
    }
  }

  if (!matchedMatOrderId) {
    return { matched: false, duplicate: false };
  }

  const matOrder = await ctx.db.get(matchedMatOrderId);
  if (!matOrder) {
    return { matched: false, duplicate: false };
  }

  const now = Date.now();
  const emailId = await ctx.db.insert("materialOrderEmails", {
    materialOrderId: matOrder._id,
    orderId: matOrder.orderId,
    direction: "inbound",
    from: args.from,
    to: args.to,
    subject: args.subject,
    textBody: args.textBody,
    ...(args.htmlBody ? { htmlBody: args.htmlBody } : {}),
    messageId: args.messageId,
    ...(args.inReplyTo ? { inReplyTo: args.inReplyTo } : {}),
    ...(args.references && args.references.length > 0 ? { references: args.references } : {}),
    ...(args.imapUid !== undefined ? { imapUid: args.imapUid } : {}),
    status: "received",
    ...(args.attachments && args.attachments.length > 0
      ? { attachments: args.attachments }
      : {}),
    sentAt: args.sentAt,
    createdAt: now,
  });

  await ctx.db.patch(matOrder._id, {
    lastEmailAt: Math.max(matOrder.lastEmailAt ?? 0, args.sentAt),
    emailsCount: (matOrder.emailsCount ?? 0) + 1,
    unreadRepliesCount: (matOrder.unreadRepliesCount ?? 0) + 1,
    updatedAt: now,
  });

  const order = await ctx.db.get(matOrder.orderId);
  await ctx.db.insert("orderActivity", {
    orderId: matOrder.orderId,
    type: "material_order_email_received",
    title: `Nowa odpowiedź od dostawcy (${matOrder.supplierName})`,
    detail: `Od: ${args.from} · Temat: ${args.subject}`,
    authorId: null,
    authorName: args.from,
    createdAt: now,
  });

  await ctx.db.insert("notifications", {
    type: "supplier_email_reply",
    title: `Odpowiedź od ${matOrder.supplierName}`,
    message: `Nowy e-mail w zamówieniu „${matOrder.materialName}” (${order?.orderNumber ?? ""})`,
    link: `/admin/zlecenia/${matOrder.orderId}`,
    readBy: [],
    entityId: matOrder._id,
    createdAt: now,
  });

  return {
    matched: true,
    duplicate: false,
    materialOrderId: matOrder._id,
    emailId,
  };
}

export const _ingestInboundEmail = internalMutation({
  args: {
    messageId: v.string(),
    inReplyTo: v.optional(v.string()),
    references: v.optional(v.array(v.string())),
    imapUid: v.optional(v.number()),
    from: v.string(),
    to: v.array(v.string()),
    subject: v.string(),
    textBody: v.string(),
    htmlBody: v.optional(v.string()),
    sentAt: v.number(),
    attachments: v.optional(
      v.array(
        v.object({
          fileName: v.string(),
          contentType: v.optional(v.string()),
          sizeBytes: v.optional(v.number()),
          storageId: v.optional(v.id("_storage")),
        })
      )
    ),
  },
  handler: async (ctx, args) => {
    return ingestInboundEmailCore(ctx, args);
  },
});

export const _getImapSyncState = internalQuery({
  args: {},
  handler: async (ctx) => {
    const row = await ctx.db
      .query("systemSettings")
      .withIndex("by_key", (q) => q.eq("key", IMAP_SYNC_KEY))
      .first();
    return (row?.value as { lastUid: number; uidValidity: number; lastSyncedAt: number } | undefined) ?? null;
  },
});

export async function applyAiExtractionCore(
  ctx: MutationCtx,
  args: {
    emailId: Id<"materialOrderEmails">;
    confirmed: boolean;
    pickupDate?: string | null;
    confidence?: string;
    summary?: string;
    provider?: string;
  }
): Promise<{
  statusUpdated: boolean;
  dateUpdated: boolean;
  newStatus?: string;
  newPickupDate?: string;
}> {
  const email = await ctx.db.get(args.emailId);
  if (!email) throw new Error("Wiadomość nie istnieje.");

  const matOrder = await ctx.db.get(email.materialOrderId);
  if (!matOrder) throw new Error("Zamówienie nie istnieje.");

  const rawDate = args.pickupDate?.trim() || undefined;
  const validPickupDate =
    rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;

  const now = Date.now();
  await ctx.db.patch(args.emailId, {
    aiExtraction: {
      confirmed: args.confirmed,
      ...(validPickupDate ? { pickupDate: validPickupDate } : {}),
      ...(args.confidence ? { confidence: args.confidence } : {}),
      ...(args.summary ? { summary: args.summary } : {}),
      ...(args.provider ? { provider: args.provider } : {}),
      analyzedAt: now,
    },
  });

  const receipt = computeMaterialOrderReceiptSummary(matOrder);
  const patch: Record<string, unknown> = {};
  let dateUpdated = false;
  let statusUpdated = false;

  if (validPickupDate) {
    const sentDateStr = new Date(email.sentAt).toLocaleDateString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    patch.expectedPickupDate = validPickupDate;
    patch.expectedPickupDateSource = "supplier_email";
    patch.expectedPickupDateNote = `Wskazana przez dostawcę (${email.from}) w odpowiedzi z ${sentDateStr}`;
    dateUpdated = true;
  }

  if (
    args.confirmed &&
    !matOrder.pickedUp &&
    receipt.pickupStatus !== "odebrane" &&
    receipt.pickupStatus !== "czesciowo" &&
    matOrder.orderStatus !== "potwierdzone"
  ) {
    patch.orderStatus = "potwierdzone";
    statusUpdated = true;
  }

  if (dateUpdated || statusUpdated) {
    patch.updatedAt = now;
    await ctx.db.patch(matOrder._id, patch);

    const parts: string[] = [];
    if (statusUpdated) parts.push("status → Potwierdzone");
    if (dateUpdated && validPickupDate) {
      parts.push(`data odbioru → ${validPickupDate} (wskazana przez dostawcę)`);
    }

    await ctx.db.insert("orderActivity", {
      orderId: matOrder.orderId,
      type: "material_order_ai_updated",
      title: `AI zaktualizowało zamówienie (${matOrder.supplierName})`,
      detail: `${parts.join(" · ")}${args.summary ? ` · ${args.summary}` : ""}`,
      authorId: null,
      authorName: "AI Asystent Poczty",
      createdAt: now,
    });
  }

  return {
    statusUpdated,
    dateUpdated,
    ...(statusUpdated ? { newStatus: "potwierdzone" } : {}),
    ...(dateUpdated && validPickupDate ? { newPickupDate: validPickupDate } : {}),
  };
}

export const _applyAiAnalysisToInboundEmail = internalMutation({
  args: {
    emailId: v.id("materialOrderEmails"),
    confirmed: v.boolean(),
    pickupDate: v.optional(v.union(v.string(), v.null())),
    confidence: v.optional(v.string()),
    summary: v.optional(v.string()),
    provider: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return applyAiExtractionCore(ctx, args);
  },
});

export const _saveImapSyncState = internalMutation({
  args: {
    lastUid: v.number(),
    uidValidity: v.number(),
    lastSyncedAt: v.number(),
  },
  handler: async (ctx, state) => {
    const existing = await ctx.db
      .query("systemSettings")
      .withIndex("by_key", (q) => q.eq("key", IMAP_SYNC_KEY))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { value: state });
    } else {
      await ctx.db.insert("systemSettings", { key: IMAP_SYNC_KEY, value: state });
    }
  },
});
