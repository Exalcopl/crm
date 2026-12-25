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

export async function isUserSuperAdmin(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">
): Promise<boolean> {
  const user = await ctx.db.get(userId);
  if (!user || user.isActive === false || !user.roleId) return false;
  const role = await ctx.db.get(user.roleId);
  return role?.name === "super_admin";
}

export const FAKTUROWNIA_POSITION_VALIDATOR = v.object({
  name: v.string(),
  vatRate: v.string(),
  unit: v.optional(v.string()),
  quantity: v.number(),
  priceNetto: v.number(),
  totalBrutto: v.number(),
});

export async function listFakturowniaDocumentsByOrderCore(
  ctx: QueryCtx,
  orderId: Id<"orders">
) {
  return await ctx.db
    .query("fakturowniaDocuments")
    .withIndex("by_order", (q) => q.eq("orderId", orderId))
    .order("desc")
    .collect();
}

export async function recordCreatedFakturowniaDocumentCore(
  ctx: MutationCtx,
  args: {
    orderId: Id<"orders">;
    fakturowniaId: number;
    number: string;
    kind: string;
    viewUrl?: string;
    sharepointWebUrl?: string;
    sharepointItemId?: string;
    sharepointFileName?: string;
    parentFakturowniaId?: number;
    relatedAdvanceIds?: number[];
    paymentType?: string;
    paymentToLabel?: string;
    vatRate: string;
    totalNetto: number;
    totalBrutto: number;
    positions: Array<{
      name: string;
      vatRate: string;
      unit?: string;
      quantity: number;
      priceNetto: number;
      totalBrutto: number;
    }>;
    status?: string;
    createdBy?: Id<"users">;
  }
): Promise<Id<"fakturowniaDocuments">> {
  const order = await ctx.db.get(args.orderId);
  if (!order) {
    throw new Error("Zlecenie nie istnieje.");
  }

  return await ctx.db.insert("fakturowniaDocuments", {
    orderId: args.orderId,
    fakturowniaId: args.fakturowniaId,
    number: args.number,
    kind: args.kind,
    viewUrl: args.viewUrl,
    sharepointWebUrl: args.sharepointWebUrl,
    sharepointItemId: args.sharepointItemId,
    sharepointFileName: args.sharepointFileName,
    parentFakturowniaId: args.parentFakturowniaId,
    relatedAdvanceIds: args.relatedAdvanceIds,
    paymentType: args.paymentType,
    paymentToLabel: args.paymentToLabel,
    vatRate: args.vatRate,
    totalNetto: args.totalNetto,
    totalBrutto: args.totalBrutto,
    positions: args.positions,
    status: args.status,
    createdBy: args.createdBy,
    createdAt: Date.now(),
  });
}

export const listByOrder = query({
  args: {
    orderId: v.id("orders"),
  },
  handler: async (ctx, { orderId }) => {
    await getAuthUserId(ctx);
    return await listFakturowniaDocumentsByOrderCore(ctx, orderId);
  },
});

export const getOrderCreateContext = internalQuery({
  args: {
    orderId: v.id("orders"),
  },
  handler: async (ctx, { orderId }) => {
    const order = await ctx.db.get(orderId);
    if (!order) return null;

    const client = order.clientId ? await ctx.db.get(order.clientId) : null;
    return { order, client };
  },
});

export const getAdvanceSummaryForSourceOrder = internalQuery({
  args: {
    orderId: v.id("orders"),
    sourceOrderFakturowniaId: v.number(),
  },
  handler: async (ctx, { orderId, sourceOrderFakturowniaId }) => {
    const docs = await ctx.db
      .query("fakturowniaDocuments")
      .withIndex("by_order", (q) => q.eq("orderId", orderId))
      .collect();

    const advances = docs.filter(
      (d) =>
        d.kind === "advance" &&
        (d.parentFakturowniaId === sourceOrderFakturowniaId ||
          d.parentFakturowniaId === undefined)
    );
    const existingAdvanceBrutto =
      Math.round(advances.reduce((acc, d) => acc + d.totalBrutto, 0) * 100) /
      100;

    return { existingAdvanceBrutto, advanceCount: advances.length };
  },
});

export const recordCreatedDocument = internalMutation({
  args: {
    orderId: v.id("orders"),
    fakturowniaId: v.number(),
    number: v.string(),
    kind: v.string(),
    viewUrl: v.optional(v.string()),
    sharepointWebUrl: v.optional(v.string()),
    sharepointItemId: v.optional(v.string()),
    sharepointFileName: v.optional(v.string()),
    parentFakturowniaId: v.optional(v.number()),
    relatedAdvanceIds: v.optional(v.array(v.number())),
    paymentType: v.optional(v.string()),
    paymentToLabel: v.optional(v.string()),
    vatRate: v.string(),
    totalNetto: v.number(),
    totalBrutto: v.number(),
    positions: v.array(FAKTUROWNIA_POSITION_VALIDATOR),
    status: v.optional(v.string()),
    createdBy: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    return await recordCreatedFakturowniaDocumentCore(ctx, args);
  },
});

export function isBaseOrderKind(kind: string): boolean {
  return kind === "estimate" || kind === "client_order";
}

function findLinkedChildDocuments<
  T extends {
    _id: Id<"fakturowniaDocuments">;
    fakturowniaId: number;
    kind: string;
    parentFakturowniaId?: number;
  },
>(orderDocs: T[], baseDoc: T): T[] {
  const otherBaseOrders = orderDocs.filter(
    (d) => d._id !== baseDoc._id && isBaseOrderKind(d.kind)
  );
  return orderDocs.filter(
    (d) =>
      d._id !== baseDoc._id &&
      !isBaseOrderKind(d.kind) &&
      (d.parentFakturowniaId === baseDoc.fakturowniaId ||
        (otherBaseOrders.length === 0 && d.parentFakturowniaId === undefined))
  );
}

export async function removeFakturowniaDocumentCore(
  ctx: MutationCtx,
  id: Id<"fakturowniaDocuments">,
  options?: {
    deletedChildFakturowniaIds?: number[];
  }
): Promise<{
  deleted: true;
  deletedFinanceInvoices: number;
  unlinkedFinanceInvoices: number;
  removedChildDocuments: number;
}> {
  const existing = await ctx.db.get(id);
  if (!existing) {
    throw new Error("Dokument nie istnieje.");
  }

  let deletedFinanceInvoices = 0;
  let unlinkedFinanceInvoices = 0;
  let removedChildDocuments = 0;

  // Usuń powiązane zsynchronizowane faktury z tabeli financeInvoices oraz ich weryfikacje płatności
  const linkedFinanceInvoices = await ctx.db
    .query("financeInvoices")
    .withIndex("by_fakturownia_id", (q) =>
      q.eq("fakturowniaId", existing.fakturowniaId)
    )
    .collect();

  for (const fi of linkedFinanceInvoices) {
    const verifications = await ctx.db
      .query("invoicePaymentVerifications")
      .withIndex("by_invoice", (q) => q.eq("financeInvoiceId", fi._id))
      .collect();
    for (const ver of verifications) {
      await ctx.db.delete(ver._id);
    }
    await ctx.db.delete(fi._id);
    deletedFinanceInvoices += 1;
  }

  // Jeśli usuwamy zamówienie bazowe, wyczyść/odepnij powiązane faktury ze zlecenia
  if (isBaseOrderKind(existing.kind)) {
    const orderDocs = await ctx.db
      .query("fakturowniaDocuments")
      .withIndex("by_order", (q) => q.eq("orderId", existing.orderId))
      .collect();

    const childDocs = findLinkedChildDocuments(orderDocs, existing);
    const deletedChildSet = new Set(options?.deletedChildFakturowniaIds ?? []);

    for (const child of childDocs) {
      const childFinanceInvoices = await ctx.db
        .query("financeInvoices")
        .withIndex("by_fakturownia_id", (q) =>
          q.eq("fakturowniaId", child.fakturowniaId)
        )
        .collect();

      for (const fi of childFinanceInvoices) {
        if (deletedChildSet.has(child.fakturowniaId)) {
          const verifications = await ctx.db
            .query("invoicePaymentVerifications")
            .withIndex("by_invoice", (q) => q.eq("financeInvoiceId", fi._id))
            .collect();
          for (const ver of verifications) {
            await ctx.db.delete(ver._id);
          }
          await ctx.db.delete(fi._id);
          deletedFinanceInvoices += 1;
        } else {
          await ctx.db.patch(fi._id, {
            orderId: undefined,
            fakturowniaDocumentId: undefined,
          });
          unlinkedFinanceInvoices += 1;
        }
      }

      await ctx.db.delete(child._id);
      removedChildDocuments += 1;
    }
  }

  await ctx.db.delete(id);
  return {
    deleted: true,
    deletedFinanceInvoices,
    unlinkedFinanceInvoices,
    removedChildDocuments,
  };
}

export const getDocumentForDelete = internalQuery({
  args: {
    id: v.id("fakturowniaDocuments"),
    userId: v.id("users"),
  },
  handler: async (ctx, { id, userId }) => {
    const isSuper = await isUserSuperAdmin(ctx, userId);
    if (!isSuper) {
      return {
        allowed: false as const,
        doc: null,
        childDocs: [] as Array<{
          _id: Id<"fakturowniaDocuments">;
          fakturowniaId: number;
          number: string;
          kind: string;
          sharepointItemId?: string;
          sharepointFileName?: string;
        }>,
        driveId: null as string | null,
      };
    }
    const doc = await ctx.db.get(id);
    if (!doc) {
      return {
        allowed: true as const,
        doc: null,
        childDocs: [] as Array<{
          _id: Id<"fakturowniaDocuments">;
          fakturowniaId: number;
          number: string;
          kind: string;
          sharepointItemId?: string;
          sharepointFileName?: string;
        }>,
        driveId: null as string | null,
      };
    }

    const order = await ctx.db.get(doc.orderId);
    let childDocs: Array<{
      _id: Id<"fakturowniaDocuments">;
      fakturowniaId: number;
      number: string;
      kind: string;
      sharepointItemId?: string;
      sharepointFileName?: string;
    }> = [];

    if (isBaseOrderKind(doc.kind)) {
      const orderDocs = await ctx.db
        .query("fakturowniaDocuments")
        .withIndex("by_order", (q) => q.eq("orderId", doc.orderId))
        .collect();
      childDocs = findLinkedChildDocuments(orderDocs, doc).map((c) => ({
        _id: c._id,
        fakturowniaId: c.fakturowniaId,
        number: c.number,
        kind: c.kind,
        sharepointItemId: c.sharepointItemId,
        sharepointFileName: c.sharepointFileName,
      }));
    }

    return {
      allowed: true as const,
      doc,
      childDocs,
      driveId: order?.sharepoint?.driveId ?? null,
    };
  },
});

export const listAllForSync = internalQuery({
  args: {},
  handler: async (ctx) => {
    const docs = await ctx.db.query("fakturowniaDocuments").collect();
    return docs
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((d) => ({
        _id: d._id,
        orderId: d.orderId,
        fakturowniaId: d.fakturowniaId,
        kind: d.kind,
        number: d.number,
        createdAt: d.createdAt,
        sharepointItemId: d.sharepointItemId,
        sharepointFileName: d.sharepointFileName,
      }));
  },
});

export const removeDocument = internalMutation({
  args: {
    id: v.id("fakturowniaDocuments"),
    deletedChildFakturowniaIds: v.optional(v.array(v.number())),
  },
  handler: async (ctx, { id, deletedChildFakturowniaIds }) => {
    return await removeFakturowniaDocumentCore(ctx, id, {
      deletedChildFakturowniaIds,
    });
  },
});
