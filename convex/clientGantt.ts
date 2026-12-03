import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import type { Id } from "./_generated/dataModel";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type ClientGanttStage =
  | "kompletacja"
  | "production"
  | "readyForRelease"
  | "delivery"
  | "assembly";

export const ALL_CLIENT_GANTT_STAGES: ClientGanttStage[] = [
  "kompletacja",
  "production",
  "readyForRelease",
  "delivery",
  "assembly",
];

const stageValidator = v.union(
  v.literal("kompletacja"),
  v.literal("production"),
  v.literal("readyForRelease"),
  v.literal("assembly"),
  v.literal("delivery"),
);

function normalizeVisibleStages(stages?: ClientGanttStage[]): ClientGanttStage[] {
  if (!stages) return ALL_CLIENT_GANTT_STAGES;
  const set = new Set(stages);
  return ALL_CLIENT_GANTT_STAGES.filter((s) => set.has(s));
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function generateRandomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(hashBuffer));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hashClientPassword(password: string, saltHex?: string): Promise<string> {
  const salt = saltHex ?? generateRandomHex(16);
  const digest = await sha256Hex(`exalco-client-gantt-v1:${salt}:${password}`);
  return `${salt}:${digest}`;
}

async function verifyClientPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedDigest] = parts;
  if (!salt || !expectedDigest) return false;
  const actual = await hashClientPassword(password, salt);
  const actualDigest = actual.split(":")[1] ?? "";
  return constantTimeEqual(actualDigest, expectedDigest);
}

async function hashSessionToken(sessionToken: string): Promise<string> {
  return sha256Hex(`exalco-client-gantt-session-v1:${sessionToken}`);
}

async function invalidateClientSessions(ctx: MutationCtx, clientId: Id<"clients">) {
  const existing = await ctx.db
    .query("clientGanttSessions")
    .withIndex("by_client", (q) => q.eq("clientId", clientId))
    .collect();
  await Promise.all(existing.map((s) => ctx.db.delete(s._id)));
}

export async function saveShareSettingsCore(
  ctx: MutationCtx,
  args: {
    clientId: Id<"clients">;
    enabled: boolean;
    password?: string;
    visibleStages?: ClientGanttStage[];
  },
) {
  const client = await ctx.db.get(args.clientId);
  if (!client) throw new Error("Klient nie istnieje.");

  const now = Date.now();
  const prev = client.ganttShare;
  const token = prev?.token || generateRandomHex(16);
  const visibleStages =
    args.visibleStages !== undefined
      ? normalizeVisibleStages(args.visibleStages)
      : prev?.visibleStages ?? ALL_CLIENT_GANTT_STAGES;

  let passwordHash = prev?.passwordHash;
  let passwordUpdatedAt = prev?.passwordUpdatedAt;
  let shouldInvalidateSessions = !args.enabled;

  if (args.password !== undefined) {
    const trimmed = args.password.trim();
    if (trimmed.length > 0) {
      if (trimmed.length < 4) {
        throw new Error("Hasło musi mieć co najmniej 4 znaki.");
      }
      passwordHash = await hashClientPassword(trimmed);
      passwordUpdatedAt = now;
      shouldInvalidateSessions = true;
    }
  }

  await ctx.db.patch(args.clientId, {
    ganttShare: {
      enabled: args.enabled,
      token,
      passwordHash,
      passwordUpdatedAt,
      visibleStages,
      updatedAt: now,
    },
  });

  if (shouldInvalidateSessions) {
    await invalidateClientSessions(ctx, args.clientId);
  }

  return {
    enabled: args.enabled,
    token,
    hasPassword: Boolean(passwordHash),
    passwordUpdatedAt,
    visibleStages,
    updatedAt: now,
  };
}

export async function regenerateShareTokenCore(
  ctx: MutationCtx,
  clientId: Id<"clients">,
) {
  const client = await ctx.db.get(clientId);
  if (!client) throw new Error("Klient nie istnieje.");

  const now = Date.now();
  const prev = client.ganttShare;
  const nextToken = generateRandomHex(16);
  const visibleStages = prev?.visibleStages ?? ALL_CLIENT_GANTT_STAGES;

  await ctx.db.patch(clientId, {
    ganttShare: {
      enabled: prev?.enabled ?? false,
      token: nextToken,
      passwordHash: prev?.passwordHash,
      passwordUpdatedAt: prev?.passwordUpdatedAt,
      visibleStages: prev?.visibleStages,
      updatedAt: now,
    },
  });

  await invalidateClientSessions(ctx, clientId);

  return {
    enabled: prev?.enabled ?? false,
    token: nextToken,
    hasPassword: Boolean(prev?.passwordHash),
    passwordUpdatedAt: prev?.passwordUpdatedAt,
    visibleStages,
    updatedAt: now,
  };
}

export async function getPublicMetaCore(ctx: QueryCtx, shareToken: string) {
  const normalized = shareToken.trim();
  if (!normalized) {
    return { status: "invalid" as const };
  }

  const client = await ctx.db
    .query("clients")
    .withIndex("by_gantt_token", (q) => q.eq("ganttShare.token", normalized))
    .first();

  if (!client || !client.ganttShare) {
    return { status: "invalid" as const };
  }

  if (!client.ganttShare.enabled) {
    return { status: "disabled" as const, clientName: client.name };
  }

  if (!client.ganttShare.passwordHash) {
    return { status: "no_password" as const, clientName: client.name };
  }

  return {
    status: "ready" as const,
    clientName: client.name,
  };
}

export async function authenticateClientGanttCore(
  ctx: MutationCtx,
  args: { shareToken: string; password: string },
): Promise<
  | { ok: true; sessionToken: string; expiresAt: number; clientName: string }
  | { ok: false; error: string }
> {
  const normalizedToken = args.shareToken.trim();
  const password = args.password.trim();
  if (!normalizedToken || !password) {
    return { ok: false, error: "Podaj hasło dostępu." };
  }

  const client = await ctx.db
    .query("clients")
    .withIndex("by_gantt_token", (q) => q.eq("ganttShare.token", normalizedToken))
    .first();

  if (!client || !client.ganttShare) {
    return { ok: false, error: "Nieprawidłowy link do harmonogramu." };
  }

  if (!client.ganttShare.enabled) {
    return { ok: false, error: "Dostęp do harmonogramu jest obecnie wyłączony." };
  }

  if (!client.ganttShare.passwordHash || !client.ganttShare.passwordUpdatedAt) {
    return { ok: false, error: "Hasło dostępu nie zostało jeszcze skonfigurowane." };
  }

  const valid = await verifyClientPassword(password, client.ganttShare.passwordHash);
  if (!valid) {
    return { ok: false, error: "Nieprawidłowe hasło." };
  }

  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const sessionToken = generateRandomHex(32);
  const tokenHash = await hashSessionToken(sessionToken);

  await ctx.db.insert("clientGanttSessions", {
    clientId: client._id,
    tokenHash,
    ganttToken: client.ganttShare.token,
    passwordVersion: client.ganttShare.passwordUpdatedAt,
    expiresAt,
    createdAt: now,
  });

  return {
    ok: true,
    sessionToken,
    expiresAt,
    clientName: client.name,
  };
}

export type PublicClientOrder = {
  _id: Id<"orders">;
  orderNumber: string;
  customLabel: string;
  projectType: string[];
  kompletacjaStartDate?: string;
  kompletacjaEndDate?: string;
  productionStartDate?: string;
  productionEndDate?: string;
  readyForReleaseStartDate?: string;
  readyForReleaseEndDate?: string;
  assemblyStartDate?: string;
  assemblyEndDate?: string;
  deliveryDate?: string;
};

export async function getClientScheduleCore(
  ctx: QueryCtx,
  args: { shareToken: string; sessionToken: string },
): Promise<
  | { authorized: false }
  | {
      authorized: true;
      clientName: string;
      visibleStages: ClientGanttStage[];
      orders: PublicClientOrder[];
    }
> {
  const normalizedShare = args.shareToken.trim();
  const rawSession = args.sessionToken.trim();
  if (!normalizedShare || !rawSession) {
    return { authorized: false };
  }

  const client = await ctx.db
    .query("clients")
    .withIndex("by_gantt_token", (q) => q.eq("ganttShare.token", normalizedShare))
    .first();

  if (
    !client ||
    !client.ganttShare ||
    !client.ganttShare.enabled ||
    !client.ganttShare.passwordHash ||
    !client.ganttShare.passwordUpdatedAt
  ) {
    return { authorized: false };
  }

  const tokenHash = await hashSessionToken(rawSession);
  const session = await ctx.db
    .query("clientGanttSessions")
    .withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash))
    .first();

  if (
    !session ||
    session.clientId !== client._id ||
    session.ganttToken !== client.ganttShare.token ||
    session.passwordVersion !== client.ganttShare.passwordUpdatedAt ||
    session.expiresAt < Date.now()
  ) {
    return { authorized: false };
  }

  const visibleStages = normalizeVisibleStages(client.ganttShare.visibleStages);
  const allowedStageSet = new Set<ClientGanttStage>(visibleStages);

  const clientOrders = await ctx.db
    .query("orders")
    .withIndex("by_client", (q) => q.eq("clientId", client._id))
    .collect();

  // Only orders visible in /admin/harmonogram: non-archived, not hidden, status === "produkcja"
  const visibleOrders = clientOrders.filter(
    (o) => o.archived !== true && o.hideInGantt !== true && o.status === "produkcja",
  );

  const sanitized: PublicClientOrder[] = await Promise.all(
    visibleOrders.map(async (o) => {
      const quote = o.quoteId ? await ctx.db.get(o.quoteId) : null;

      let projectType: string[] = [];
      if (Array.isArray(o.projectType)) {
        projectType = o.projectType;
      } else if (typeof o.projectType === "string" && o.projectType) {
        projectType = [o.projectType];
      } else if (quote && Array.isArray(quote.projectType)) {
        projectType = quote.projectType;
      } else if (quote && typeof quote.projectType === "string" && quote.projectType) {
        projectType = [quote.projectType];
      }

      return {
        _id: o._id,
        orderNumber: o.orderNumber,
        customLabel: o.customLabel || quote?.customLabel || "",
        projectType,
        ...(allowedStageSet.has("kompletacja")
          ? {
              kompletacjaStartDate: o.kompletacjaStartDate,
              kompletacjaEndDate: o.kompletacjaEndDate,
            }
          : {}),
        ...(allowedStageSet.has("production")
          ? {
              productionStartDate: o.productionStartDate,
              productionEndDate: o.productionEndDate,
            }
          : {}),
        ...(allowedStageSet.has("readyForRelease")
          ? {
              readyForReleaseStartDate: o.readyForReleaseStartDate,
              readyForReleaseEndDate: o.readyForReleaseEndDate,
            }
          : {}),
        ...(allowedStageSet.has("assembly")
          ? {
              assemblyStartDate: o.assemblyStartDate,
              assemblyEndDate: o.assemblyEndDate,
            }
          : {}),
        ...(allowedStageSet.has("delivery")
          ? {
              deliveryDate: o.deliveryDate,
            }
          : {}),
      };
    }),
  );

  return {
    authorized: true,
    clientName: client.name,
    visibleStages,
    orders: sanitized,
  };
}

// ─── Admin Queries & Mutations ────────────────────────────────────────────────

export const getShareSettings = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, { clientId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    const client = await ctx.db.get(clientId);
    if (!client) return null;

    const share = client.ganttShare;
    if (!share) {
      return {
        enabled: false,
        token: null,
        hasPassword: false,
        passwordUpdatedAt: null,
        visibleStages: ALL_CLIENT_GANTT_STAGES,
        updatedAt: null,
      };
    }

    return {
      enabled: share.enabled,
      token: share.token,
      hasPassword: Boolean(share.passwordHash),
      passwordUpdatedAt: share.passwordUpdatedAt ?? null,
      visibleStages: normalizeVisibleStages(share.visibleStages),
      updatedAt: share.updatedAt,
    };
  },
});

export const saveShareSettings = mutation({
  args: {
    clientId: v.id("clients"),
    enabled: v.boolean(),
    password: v.optional(v.string()),
    visibleStages: v.optional(v.array(stageValidator)),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return saveShareSettingsCore(ctx, args);
  },
});

export const regenerateShareToken = mutation({
  args: { clientId: v.id("clients") },
  handler: async (ctx, { clientId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return regenerateShareTokenCore(ctx, clientId);
  },
});

// ─── Public Client-Portal Queries & Mutations ─────────────────────────────────

export const getPublicMeta = query({
  args: { shareToken: v.string() },
  handler: async (ctx, { shareToken }) => {
    return getPublicMetaCore(ctx, shareToken);
  },
});

export const authenticate = mutation({
  args: {
    shareToken: v.string(),
    password: v.string(),
  },
  handler: async (ctx, args) => {
    return authenticateClientGanttCore(ctx, args);
  },
});

export const logout = mutation({
  args: { sessionToken: v.string() },
  handler: async (ctx, { sessionToken }) => {
    const trimmed = sessionToken.trim();
    if (!trimmed) return;
    const tokenHash = await hashSessionToken(trimmed);
    const session = await ctx.db
      .query("clientGanttSessions")
      .withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash))
      .first();
    if (session) {
      await ctx.db.delete(session._id);
    }
  },
});

export const getSchedule = query({
  args: {
    shareToken: v.string(),
    sessionToken: v.string(),
  },
  handler: async (ctx, args) => {
    return getClientScheduleCore(ctx, args);
  },
});
