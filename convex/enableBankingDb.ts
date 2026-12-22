import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requirePermission } from "./permissions";
import { saveConnectionCore, upsertTransactionsCore } from "./financeCore";

export async function requireFinanseAuth(
  ctx: QueryCtx | MutationCtx,
  action: "read" | "create" | "update" | "delete" = "read"
): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Wymagane logowanie.");
  }
  try {
    await requirePermission(ctx, "finanse", action);
  } catch (err) {
    throw new ConvexError(
      err instanceof Error ? err.message : "Brak uprawnień do modułu Finanse."
    );
  }
  return userId;
}

export const assertFinanseAccess = internalQuery({
  args: {
    action: v.optional(
      v.union(
        v.literal("read"),
        v.literal("create"),
        v.literal("update"),
        v.literal("delete")
      )
    ),
  },
  handler: async (ctx, { action }) => {
    const userId = await requireFinanseAuth(ctx, action ?? "read");
    return userId;
  },
});

export const listConnections = query({
  args: {},
  handler: async (ctx) => {
    await requireFinanseAuth(ctx, "read");
    return await ctx.db
      .query("enableBankingConnections")
      .order("desc")
      .collect();
  },
});

export const getActiveConnectionsInternal = internalQuery({
  args: {
    connectionId: v.optional(v.id("enableBankingConnections")),
  },
  handler: async (ctx, { connectionId }) => {
    if (connectionId) {
      const conn = await ctx.db.get(connectionId);
      return conn && conn.status === "active" ? [conn] : [];
    }
    const all = await ctx.db.query("enableBankingConnections").collect();
    return all.filter((c) => c.status === "active");
  },
});

export const listCreditTransactions = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, { limit }) => {
    await requireFinanseAuth(ctx, "read");
    const txs = await ctx.db
      .query("bankTransactions")
      .withIndex("by_credit_debit", (q) => q.eq("creditDebitIndicator", "CRDT"))
      .order("desc")
      .take(limit ?? 200);
    return txs;
  },
});

export const saveAuthState = internalMutation({
  args: {
    state: v.string(),
    aspspName: v.string(),
    aspspCountry: v.string(),
    redirectUrl: v.string(),
    createdBy: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.insert("enableBankingAuthStates", {
      state: args.state,
      aspspName: args.aspspName,
      aspspCountry: args.aspspCountry,
      redirectUrl: args.redirectUrl,
      createdBy: args.createdBy,
      createdAt: now,
      expiresAt: now + 30 * 60 * 1000,
    });
  },
});

export const consumeAuthState = internalMutation({
  args: {
    state: v.string(),
  },
  handler: async (ctx, { state }) => {
    const record = await ctx.db
      .query("enableBankingAuthStates")
      .withIndex("by_state", (q) => q.eq("state", state))
      .first();
    if (!record) {
      return null;
    }
    await ctx.db.delete(record._id);
    if (record.expiresAt < Date.now()) {
      return null;
    }
    return record;
  },
});

export const saveConnection = internalMutation({
  args: {
    sessionId: v.string(),
    aspspName: v.string(),
    aspspCountry: v.string(),
    validUntil: v.string(),
    accounts: v.array(
      v.object({
        uid: v.string(),
        iban: v.optional(v.string()),
        currency: v.optional(v.string()),
        name: v.optional(v.string()),
      })
    ),
    createdBy: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    return await saveConnectionCore(ctx, args);
  },
});

export const upsertTransactions = internalMutation({
  args: {
    connectionId: v.id("enableBankingConnections"),
    transactions: v.array(
      v.object({
        accountUid: v.string(),
        externalId: v.string(),
        bookingDate: v.string(),
        valueDate: v.optional(v.string()),
        amount: v.number(),
        currency: v.string(),
        creditDebitIndicator: v.string(),
        status: v.string(),
        debtorName: v.optional(v.string()),
        debtorIban: v.optional(v.string()),
        remittanceInformation: v.string(),
      })
    ),
  },
  handler: async (ctx, args) => {
    return await upsertTransactionsCore(ctx, args);
  },
});

export const revokeConnection = mutation({
  args: {
    connectionId: v.id("enableBankingConnections"),
  },
  handler: async (ctx, { connectionId }) => {
    await requireFinanseAuth(ctx, "update");
    const existing = await ctx.db.get(connectionId);
    if (!existing) throw new Error("Połączenie nie istnieje.");
    await ctx.db.patch(connectionId, { status: "revoked" });
    return { ok: true };
  },
});
