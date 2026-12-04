import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query, internalQuery, internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { generateCode } from "./quotes";
import { triggerNotification } from "./notifications";


const CONTACT_VALUE = v.object({
  name: v.string(),
  street: v.optional(v.string()),
  postalCity: v.optional(v.string()),
  phone: v.optional(v.string()),
  email: v.optional(v.string()),
  nip: v.optional(v.string()),
  clientType: v.optional(v.union(v.literal("individual"), v.literal("business"))),
  contactPerson: v.optional(v.string()),
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    
    const docs = await ctx.db.query("orders").collect();
    return docs.filter((d) => d.archived !== true);
  },
});

export const listSummaryForGantt = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    const docs = await ctx.db.query("orders").collect();
    return docs
      .filter((d) => d.archived !== true)
      .map((d) => ({
        _id: d._id,
        _creationTime: d._creationTime,
        createdAt: d.createdAt,
        orderNumber: d.orderNumber,
        status: d.status,
        quoteId: d.quoteId,
        clientId: d.clientId,
        clientName: d.clientName,
        projectType: d.projectType,
        customLabel: d.customLabel,
        groupId: d.groupId,
        groupName: d.groupName,
        ownerId: d.ownerId,
        hideInGantt: d.hideInGantt,
        deliveryDate: d.deliveryDate,
        acceptanceDate: d.acceptanceDate,
        productionStartDate: d.productionStartDate,
        productionEndDate: d.productionEndDate,
        assemblyStartDate: d.assemblyStartDate,
        assemblyEndDate: d.assemblyEndDate,
        kompletacjaStartDate: d.kompletacjaStartDate,
        kompletacjaEndDate: d.kompletacjaEndDate,
        readyForReleaseStartDate: d.readyForReleaseStartDate,
        readyForReleaseEndDate: d.readyForReleaseEndDate,
        requiresPaintShop: d.requiresPaintShop,
        paintShopStartDate: d.paintShopStartDate,
        paintShopPickupDate: d.paintShopPickupDate,
        paintShopPickedUp: d.paintShopPickedUp,
      }));
  },
});

export const listForApp = query({
  args: { currentUserId: v.optional(v.string()) },
  handler: async (ctx) => {
    const docs = await ctx.db.query("orders").collect();
    const suppliers = await ctx.db.query("suppliers").collect();
    const partners = await ctx.db.query("partners").collect();

    const suppliersMap = new Map(suppliers.map((s) => [s._id, s.name]));
    const partnersMap = new Map(partners.map((p) => [p._id, p.name || "Wykonawca"]));

    return docs
      .filter((d) => d.archived !== true)
      .map((d: any) => {
        let supplierName = undefined;
        if (d.supplierId && suppliersMap.has(d.supplierId)) {
          supplierName = suppliersMap.get(d.supplierId);
        } else if (d.partnerId && partnersMap.has(d.partnerId)) {
          supplierName = partnersMap.get(d.partnerId);
        } else if (d.supplierName) {
          supplierName = d.supplierName;
        }
        return {
          ...d,
          supplierName,
        };
      })
      .sort((a, b) => b._creationTime - a._creationTime);
  },
});

export const get = query({
  args: { id: v.id("orders") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    
    return await ctx.db.get(args.id);
  },
});

export const getByQuote = query({
  args: { quoteId: v.id("quotes") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    return await ctx.db
      .query("orders")
      .withIndex("by_quote", (q) => q.eq("quoteId", args.quoteId))
      .first();
  },
});

export async function convertQuoteToOrderCore(
  ctx: MutationCtx,
  args: {
    quoteId: Id<"quotes">;
    quoteVersionId?: Id<"quoteVersions">;
  },
  userId: Id<"users"> | null,
): Promise<Id<"orders">> {
  const user = userId ? await ctx.db.get(userId) : null;

  // Sprawdź czy już istnieje zlecenie dla tej wyceny
  const existing = await ctx.db
    .query("orders")
    .withIndex("by_quote", (q) => q.eq("quoteId", args.quoteId))
    .first();
  if (existing) {
    throw new Error("Zlecenie dla tej wyceny już istnieje.");
  }

  const quote = await ctx.db.get(args.quoteId);
  if (!quote) throw new Error("Wycena nie istnieje.");

  let version;
  if (args.quoteVersionId) {
    version = await ctx.db.get(args.quoteVersionId);
    if (!version) throw new Error("Wersja wyceny nie istnieje.");
  }

  const orderNumber = quote.code;

  // Pobranie wpisów z feedu notatek wyceny (quoteNotes)
  const quoteNotes = await ctx.db
    .query("quoteNotes")
    .withIndex("by_quote", (q) => q.eq("quoteId", args.quoteId))
    .collect();

  const allTemplates = await ctx.db.query("checklistTemplates").collect();
  const defaultOrderTpl = allTemplates.find((t) => Boolean(t.isDefaultOrder));
  const initialOrderChecklists = defaultOrderTpl ? defaultOrderTpl.lists : [];

  const quoteItems = quote.items && quote.items.length > 0 ? quote.items : undefined;
  const effectiveItems = quoteItems ?? (version ? version.items : []);
  if (effectiveItems.length === 0) {
    throw new Error(
      "Nie można utworzyć zlecenia — brak pozycji na wycenie. Uzupełnij pozycje poprzez OCR bądź ręcznie.",
    );
  }
  const normalizedItems = effectiveItems.map((it, idx) => ({
    lp: idx + 1,
    description: it.description.trim() || "Pozycja bez nazwy",
    quantity: it.quantity ?? null,
    unit: it.unit ? it.unit.trim() : undefined,
    priceNetto: it.priceNetto ?? null,
    valueNetto: it.valueNetto ?? null,
  }));
  const effectiveVatRate = quote.vatRate ?? (version ? version.vatRate : 23);
  const computedNetto =
    normalizedItems.length > 0
      ? Number(
          normalizedItems
            .reduce((sum, it) => sum + (it.valueNetto ?? 0), 0)
            .toFixed(2),
        )
      : version
        ? version.valueNetto
        : (quote.value || 0);
  const computedVat = Number(
    ((computedNetto * effectiveVatRate) / 100).toFixed(2),
  );
  const computedBrutto = Number((computedNetto + computedVat).toFixed(2));

  const versionLakiernia = (version?.additionalData as Record<string, any> | undefined)?.lakiernia as
    | { zaplanowana?: boolean | null; szczegoly?: string | null }
    | undefined;
  const effectiveRequiresPaintShop =
    quote.requiresPaintShop ??
    (typeof versionLakiernia?.zaplanowana === "boolean"
      ? versionLakiernia.zaplanowana
      : undefined);
  const effectivePaintShopDetails =
    quote.paintShopDetails ??
    (typeof versionLakiernia?.szczegoly === "string" && versionLakiernia.szczegoly.trim()
      ? versionLakiernia.szczegoly.trim()
      : undefined);

  const versionWypelnienia = (version?.additionalData as Record<string, unknown> | undefined)?.wypelnienia as
    | { wystepuja?: boolean | null; lista?: unknown; szczegoly?: string | null }
    | undefined;
  const versionInfillsParsed: Array<{ description: string; itemLps: number[] }> = [];
  if (Array.isArray(versionWypelnienia?.lista)) {
    for (const entry of versionWypelnienia.lista) {
      if (typeof entry === "string") {
        const trimmed = entry.trim();
        if (trimmed) versionInfillsParsed.push({ description: trimmed, itemLps: [] });
      } else if (entry && typeof entry === "object") {
        const obj = entry as { opis?: unknown; description?: unknown; pozycje_lp?: unknown; itemLps?: unknown };
        const descRaw = typeof obj.opis === "string" ? obj.opis : typeof obj.description === "string" ? obj.description : "";
        const trimmed = descRaw.trim();
        if (!trimmed) continue;
        const rawLps = Array.isArray(obj.pozycje_lp)
          ? obj.pozycje_lp
          : Array.isArray(obj.itemLps)
            ? obj.itemLps
            : [];
        const cleanLps = Array.from(
          new Set(
            rawLps
              .map((n) => (typeof n === "number" ? n : Number(n)))
              .filter((n) => Number.isInteger(n) && n > 0)
          )
        ).sort((a, b) => a - b);
        versionInfillsParsed.push({ description: trimmed, itemLps: cleanLps });
      }
    }
  } else if (typeof versionWypelnienia?.szczegoly === "string" && versionWypelnienia.szczegoly.trim()) {
    for (const part of versionWypelnienia.szczegoly.split(/[;\n]+/)) {
      const trimmed = part.trim();
      if (trimmed) versionInfillsParsed.push({ description: trimmed, itemLps: [] });
    }
  }
  const versionInfillsExpanded: Array<{ description: string; itemLps: number[] }> = [];
  for (const entry of versionInfillsParsed) {
    if (entry.itemLps.length > 1) {
      for (const lp of entry.itemLps) {
        versionInfillsExpanded.push({ description: entry.description, itemLps: [lp] });
      }
    } else {
      versionInfillsExpanded.push(entry);
    }
  }
  const effectiveInfillsItems =
    quote.infillsItems && quote.infillsItems.length > 0
      ? quote.infillsItems.flatMap((it) =>
          it.itemLps && it.itemLps.length > 1
            ? it.itemLps.map((lp) => ({
                id: `${it.id}-lp-${lp}`,
                description: it.description,
                itemLps: [lp],
              }))
            : [
                {
                  id: it.id,
                  description: it.description,
                  ...(it.itemLps && it.itemLps.length > 0 ? { itemLps: it.itemLps } : {}),
                },
              ]
        )
      : versionInfillsExpanded.length > 0
        ? versionInfillsExpanded.map((entry, idx) => ({
            id: `infill-${idx + 1}`,
            description: entry.description,
            ...(entry.itemLps.length > 0 ? { itemLps: entry.itemLps } : {}),
          }))
        : undefined;
  const effectiveRequiresInfills =
    quote.requiresInfills ??
    (effectiveInfillsItems && effectiveInfillsItems.length > 0
      ? true
      : typeof versionWypelnienia?.wystepuja === "boolean"
        ? versionWypelnienia.wystepuja
        : undefined);
  const effectiveInfillsDetails =
    quote.infillsDetails ??
    (effectiveInfillsItems && effectiveInfillsItems.length > 0
      ? effectiveInfillsItems.map((it) => it.description).join("; ")
      : typeof versionWypelnienia?.szczegoly === "string" && versionWypelnienia.szczegoly.trim()
        ? versionWypelnienia.szczegoly.trim()
        : undefined);

  const orderId = await ctx.db.insert("orders", {
    quoteId: args.quoteId,
    quoteVersionId: args.quoteVersionId,
    orderNumber,
    status: "nowe",
    clientId: quote.clientId,
    projectType: quote.projectType,
    investment: quote.investment || undefined,
    checklists: initialOrderChecklists,
    notes: undefined,
    valueNetto: computedNetto,
    valueVat: computedVat,
    valueBrutto: computedBrutto,
    vatRate: effectiveVatRate,
    items: normalizedItems,
    clientName: quote.contact.name,
    clientEmail: quote.contact.email,
    clientPhone: quote.contact.phone,
    requiresPaintShop: effectiveRequiresPaintShop,
    paintShopDetails: effectivePaintShopDetails,
    requiresInfills: effectiveRequiresInfills,
    infillsDetails: effectiveInfillsDetails,
    infillsItems: effectiveInfillsItems,
    ownerId: quote.ownerId || undefined,
    customLabel: quote.customLabel || undefined,
    groupId: quote.groupId || undefined,
    groupName: quote.groupName || undefined,
    createdAt: Date.now(),
  });

  await triggerNotification(ctx, {
    type: "new_order",
    title: `Nowe zlecenie ${orderNumber}`,
    message: `Utworzono zlecenie dla klienta: ${quote.contact.name}`,
    link: `/admin/zlecenia/${orderId}`,
    entityId: orderId,
  });

  // Przeniesienie notatek z feedu wyceny (quoteNotes) jako osobne wpisy w orderNotes
  if (quoteNotes.length > 0) {
    quoteNotes.sort((a, b) => a.createdAt - b.createdAt);
    for (const n of quoteNotes) {
      await ctx.db.insert("orderNotes", {
        orderId,
        text: n.text,
        authorId: n.authorId,
        authorName: n.authorName,
        createdAt: n.createdAt,
      });
    }
  }

  // Jeśli istnieje główna notatka z wyceny (quote.notes), również dodaj ją jako wpis
  if (quote.notes && quote.notes.trim()) {
    await ctx.db.insert("orderNotes", {
      orderId,
      text: quote.notes.trim(),
      authorId: quote.ownerId || null,
      authorName: "Notatka z wyceny",
      createdAt: quote._creationTime,
    });
  }

  // Aktualizacja statusu wyceny na "Zrobione" oraz automatyczna archiwizacja
  await ctx.db.patch(args.quoteId, { status: "Zrobione", archived: true });

  // Zapisz aktywność w historii wyceny
  if (args.quoteId) {
    await ctx.db.insert("quoteActivity", {
      quoteId: args.quoteId,
      type: "order_created",
      title: "Utworzono zlecenie",
      detail: `Utworzono zlecenie o numerze ${orderNumber} i przeniesiono wycenę do archiwum`,
      authorId: userId,
      authorName: user?.name || "System",
      createdAt: Date.now(),
    });
  }

  return orderId;
}

export const create = mutation({
  args: {
    quoteId: v.id("quotes"),
    quoteVersionId: v.optional(v.id("quoteVersions")),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    return await convertQuoteToOrderCore(ctx, args, userId);
  },
});

export const updateStatus = mutation({
  args: {
    id: v.id("orders"),
    status: v.union(
      v.literal("nowe"),
      v.literal("akceptacja"),
      v.literal("kompletacja"),
      v.literal("produkcja"),
      v.literal("montaz"),
      v.literal("gotowe")
    ),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    const order = await ctx.db.get(args.id);
    if (!order) throw new Error("Zlecenie nie istnieje.");

    const patch: any = { status: args.status };
    if (args.status === "akceptacja" && !order.acceptanceDate) {
      const d = new Date();
      patch.acceptanceDate = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().split("T")[0];
    }
    
    await ctx.db.patch(args.id, patch);

    // Wyślij webhook do partnera o zmianie statusu
    if (order.partnerId && order.status !== args.status) {
      const partner = await ctx.db.get(order.partnerId);
      if (partner?.webhookUrl && partner.isActive) {
        await ctx.scheduler.runAfter(0, internal.webhooks.triggerPartnerWebhook, {
          partnerId: partner._id,
          orderId: order._id,
          orderNumber: order.orderNumber,
          oldStatus: order.status || "nowe",
          newStatus: args.status,
        });
      }
    }

    // Dodanie aktywności do powiązanej wyceny
    const user = await ctx.db.get(userId);
    const statusLabels: Record<string, string> = {
      nowe: "Nowe",
      akceptacja: "Akceptacja",
      produkcja: "W produkcji",
      montaz: "Do montażu",
      gotowe: "Zrealizowane",
    };

    if (order.quoteId) {
      await ctx.db.insert("quoteActivity", {
        quoteId: order.quoteId,
        type: "order_status_updated",
        title: "Zmiana statusu zlecenia",
        detail: `Zmieniono status zlecenia ${order.orderNumber} na: ${statusLabels[args.status]}`,
        authorId: userId,
        authorName: user?.name || "System",
        createdAt: Date.now(),
      });
    }

    await ctx.db.insert("orderActivity", {
      orderId: args.id,
      type: "order_status_updated",
      title: "Zmiana statusu zlecenia",
      detail: `Zmieniono status na: ${statusLabels[args.status]}`,
      authorId: userId,
      authorName: user?.name || "System",
      createdAt: Date.now(),
    });

    return args.id;
  },
});

export const updateNotes = mutation({
  args: {
    id: v.id("orders"),
    notes: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    const order = await ctx.db.get(args.id);
    if (!order) throw new Error("Zlecenie nie istnieje.");

    await ctx.db.patch(args.id, { notes: args.notes });
    return args.id;
  },
});

export const setOwner = mutation({
  args: {
    id: v.id("orders"),
    ownerId: v.union(v.id("users"), v.null()),
  },
  handler: async (ctx, { id, ownerId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    const order = await ctx.db.get(id);
    if (!order) throw new Error("Zlecenie nie istnieje.");

    await ctx.db.patch(id, { ownerId: ownerId ?? undefined });

    const user = await ctx.db.get(userId);
    const newOwner = ownerId ? await ctx.db.get(ownerId) : null;
    if (order.quoteId) {
      await ctx.db.insert("quoteActivity", {
        quoteId: order.quoteId,
        type: "order_owner_updated",
        title: "Zmiana opiekuna zlecenia",
        detail: `Opiekun zlecenia ${order.orderNumber}: ${newOwner?.name ?? "brak"}`,
        authorId: userId,
        authorName: user?.name || "System",
        createdAt: Date.now(),
      });
    }
    return id;
  },
});

export const updateValueNetto = mutation({
  args: {
    id: v.id("orders"),
    valueNetto: v.number(),
  },
  handler: async (ctx, { id, valueNetto }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    const order = await ctx.db.get(id);
    if (!order) throw new Error("Zlecenie nie istnieje.");
    if (valueNetto < 0) throw new Error("Wartość nie może być ujemna.");

    const netto = Math.round(valueNetto * 100) / 100;
    const vat = Math.round(netto * (order.vatRate / 100) * 100) / 100;
    const brutto = Math.round((netto + vat) * 100) / 100;
    if (netto === order.valueNetto) return id;

    await ctx.db.patch(id, { valueNetto: netto, valueVat: vat, valueBrutto: brutto });

    const fmt = (v: number) => `${v.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} PLN`;
    const user = await ctx.db.get(userId);
    if (order.quoteId) {
      await ctx.db.insert("quoteActivity", {
        quoteId: order.quoteId,
        type: "order_value_updated",
        title: "Wartość zlecenia zaktualizowana",
        detail: `Wartość netto zlecenia ${order.orderNumber}: ${fmt(order.valueNetto)} → ${fmt(netto)}`,
        authorId: userId,
        authorName: user?.name || "System",
        createdAt: Date.now(),
      });
    }
    return id;
  },
});

export const createStandalone = mutation({
  args: {
    contact: CONTACT_VALUE,
    projectType: v.array(v.string()),
    investment: v.optional(
      v.object({
        address: v.optional(v.string()),
        placeId: v.optional(v.string()),
        lat: v.optional(v.number()),
        lng: v.optional(v.number()),
        notes: v.optional(v.string()),
      }),
    ),
    deadline: v.optional(v.string()),
    deliveryDate: v.optional(v.string()),
    acceptanceDate: v.optional(v.string()),
    items: v.array(
      v.object({
        lp: v.number(),
        description: v.string(),
        quantity: v.union(v.number(), v.null()),
        unit: v.optional(v.string()),
        priceNetto: v.union(v.number(), v.null()),
        valueNetto: v.union(v.number(), v.null()),
      })
    ),
    valueNetto: v.number(),
    valueVat: v.number(),
    valueBrutto: v.number(),
    vatRate: v.number(),
    initialNotes: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args): Promise<Id<"orders">> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    const createdAt = Date.now();
    const orderNumber = await generateCode(ctx as any, args.projectType, createdAt);
    const clientId: Id<"clients"> = await ctx.runMutation(internal.clients.getOrCreate, {
      contact: args.contact,
    });

    const orderId: Id<"orders"> = await ctx.db.insert("orders", {
      orderNumber,
      status: "nowe",
      clientId,
      projectType: args.projectType,
      investment: args.investment,
      valueNetto: args.valueNetto,
      valueVat: args.valueVat,
      valueBrutto: args.valueBrutto,
      vatRate: args.vatRate,
      items: args.items,
      clientName: args.contact.name,
      clientEmail: args.contact.email,
      clientPhone: args.contact.phone,
      deadline: args.deadline,
      deliveryDate: args.deliveryDate,
      acceptanceDate: args.acceptanceDate,
      ownerId: userId,
      createdAt,
      sharepoint: {
        status: "pending",
        attempts: 0,
        lastTriedAt: 0,
      }
    });

    // Uruchomienie schedulera do tworzenia folderu SharePoint dla zlecenia
    await ctx.scheduler.runAfter(0, internal.sharepoint.createFolderForOrder, { orderId });

    await triggerNotification(ctx, {
      type: "new_order",
      title: `Nowe zlecenie ${orderNumber}`,
      message: `Utworzono nowe zlecenie dla klienta: ${args.contact.name}`,
      link: `/admin/zlecenia/${orderId}`,
      entityId: orderId,
    });


    const user = await ctx.db.get(userId);

    if (args.initialNotes && args.initialNotes.length > 0) {
      const authorName = user?.name || user?.email || "Konsultant";
      for (let i = 0; i < args.initialNotes.length; i++) {
        const text = args.initialNotes[i].trim();
        if (!text) continue;
        await ctx.db.insert("orderNotes", {
          orderId,
          text,
          authorId: userId,
          authorName,
          createdAt: createdAt + i * 10,
          isPartner: false,
        });
      }
    }

    await ctx.db.insert("orderActivity", {
      orderId,
      type: "order_created",
      title: "Zlecenie utworzone pomyślnie",
      detail: `Wartość zlecenia: ${args.valueNetto.toLocaleString("pl-PL")} PLN (netto)`,
      authorId: userId,
      authorName: user?.name || "Nieznany użytkownik",
      createdAt,
    });

    return orderId;
  },
});

export const _getInternal = internalQuery({
  args: { orderId: v.id("orders") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.orderId);
  },
});

export const _attachSharepoint = internalMutation({
  args: {
    orderId: v.id("orders"),
    parentFolderItemId: v.string(),
    subfolderItemId: v.string(),
    driveId: v.string(),
    webUrl: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.orderId, {
      sharepoint: {
        parentFolderItemId: args.parentFolderItemId,
        subfolderItemId: args.subfolderItemId,
        driveId: args.driveId,
        webUrl: args.webUrl,
        status: "created",
        attempts: 1,
        lastTriedAt: Date.now(),
      },
    });
  },
});

export const _markSharepointFailed = internalMutation({
  args: {
    orderId: v.id("orders"),
    error: v.string(),
    attempts: v.number(),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.orderId, {
      sharepoint: {
        status: "failed",
        error: args.error,
        attempts: args.attempts,
        lastTriedAt: Date.now(),
      },
    });
  },
});

export async function updateOrderDatesCore(
  ctx: MutationCtx,
  args: {
    id: Id<"orders">;
    deadline?: string | null;
    kompletacjaStartDate?: string | null;
    kompletacjaEndDate?: string | null;
    productionStartDate?: string | null;
    productionEndDate?: string | null;
    readyForReleaseStartDate?: string | null;
    readyForReleaseEndDate?: string | null;
    assemblyStartDate?: string | null;
    assemblyEndDate?: string | null;
    deliveryDate?: string | null;
    acceptanceDate?: string | null;
  },
  userId: Id<"users"> | null,
) {
  const order = await ctx.db.get(args.id);
  if (!order) throw new Error("Zlecenie nie istnieje.");

  const changes: string[] = [];
  const labels: Record<string, string> = {
    deadline: "Termin realizacji",
    kompletacjaStartDate: "Początek kompletacji",
    kompletacjaEndDate: "Koniec kompletacji",
    productionStartDate: "Początek produkcji",
    productionEndDate: "Koniec produkcji",
    readyForReleaseStartDate: "Początek gotowości do wydania",
    readyForReleaseEndDate: "Koniec gotowości do wydania",
    assemblyStartDate: "Początek montażu",
    assemblyEndDate: "Koniec montażu",
    deliveryDate: "Data odbioru",
    acceptanceDate: "Data akceptacji",
  };

  type DateField =
    | "deadline"
    | "kompletacjaStartDate"
    | "kompletacjaEndDate"
    | "productionStartDate"
    | "productionEndDate"
    | "readyForReleaseStartDate"
    | "readyForReleaseEndDate"
    | "assemblyStartDate"
    | "assemblyEndDate"
    | "deliveryDate"
    | "acceptanceDate";

  const applyField = (field: DateField, newValue: string | null | undefined) => {
    if (newValue === undefined) return;
    const prevValue = order[field];
    const label = labels[field];

    if (newValue === null) {
      if (prevValue) {
        changes.push(`Usunięto ${label.toLowerCase()} (poprzednio: ${prevValue})`);
      }
      delete order[field];
    } else {
      if (prevValue) {
        if (prevValue !== newValue) {
          changes.push(`Zmieniono ${label.toLowerCase()} z ${prevValue} na ${newValue}`);
        }
      } else {
        changes.push(`Ustawiono ${label.toLowerCase()} na ${newValue}`);
      }
      order[field] = newValue;
    }
  };

  applyField("deadline", args.deadline);
  applyField("kompletacjaStartDate", args.kompletacjaStartDate);
  applyField("kompletacjaEndDate", args.kompletacjaEndDate);
  applyField("productionStartDate", args.productionStartDate);
  applyField("productionEndDate", args.productionEndDate);
  applyField("readyForReleaseStartDate", args.readyForReleaseStartDate);
  applyField("readyForReleaseEndDate", args.readyForReleaseEndDate);
  applyField("assemblyStartDate", args.assemblyStartDate);
  applyField("assemblyEndDate", args.assemblyEndDate);
  applyField("deliveryDate", args.deliveryDate);
  applyField("acceptanceDate", args.acceptanceDate);

  await ctx.db.replace(args.id, order);

  if (order.partnerId) {
    const partner = await ctx.db.get(order.partnerId);
    if (partner?.webhookUrl && partner.isActive) {
      await ctx.scheduler.runAfter(0, internal.webhooks.triggerPartnerWebhook, {
        partnerId: partner._id,
        orderId: order._id,
        orderNumber: order.orderNumber,
        oldStatus: order.status || "nowe",
        newStatus: order.status || "nowe",
        deliveryDate: order.deliveryDate || order.acceptanceDate || undefined,
      });
    }
  }

  if (changes.length > 0) {
    const user = userId ? await ctx.db.get(userId) : null;
    await ctx.db.insert("orderActivity", {
      orderId: args.id,
      type: "order_dates_updated",
      title: "Aktualizacja terminów zlecenia",
      detail: changes.join(", "),
      authorId: userId,
      authorName: user?.name || "Nieznany użytkownik",
      createdAt: Date.now(),
    });
  }
}

export const updateDates = mutation({
  args: {
    id: v.id("orders"),
    deadline: v.optional(v.union(v.string(), v.null())),
    kompletacjaStartDate: v.optional(v.union(v.string(), v.null())),
    kompletacjaEndDate: v.optional(v.union(v.string(), v.null())),
    productionStartDate: v.optional(v.union(v.string(), v.null())),
    productionEndDate: v.optional(v.union(v.string(), v.null())),
    readyForReleaseStartDate: v.optional(v.union(v.string(), v.null())),
    readyForReleaseEndDate: v.optional(v.union(v.string(), v.null())),
    assemblyStartDate: v.optional(v.union(v.string(), v.null())),
    assemblyEndDate: v.optional(v.union(v.string(), v.null())),
    deliveryDate: v.optional(v.union(v.string(), v.null())),
    acceptanceDate: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    await updateOrderDatesCore(ctx, args, userId);
  },
});

export const archive = mutation({
  args: { id: v.id("orders") },
  handler: async (ctx, { id }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Brak autoryzacji");

    await ctx.db.patch(id, { archived: true });

    const user = await ctx.db.get(userId);
    await ctx.db.insert("orderActivity", {
      orderId: id,
      type: "order_status_updated", // Or we can use order_archived if we want, status_updated is fine
      title: "Zlecenie zarchiwizowane",
      authorId: userId,
      authorName: user?.name || "System",
      createdAt: Date.now(),
    });
  },
});

export const restore = mutation({
  args: { id: v.id("orders") },
  handler: async (ctx, { id }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Brak autoryzacji");

    await ctx.db.patch(id, { archived: false });

    const user = await ctx.db.get(userId);
    await ctx.db.insert("orderActivity", {
      orderId: id,
      type: "order_status_updated",
      title: "Zlecenie przywrócone",
      authorId: userId,
      authorName: user?.name || "System",
      createdAt: Date.now(),
    });
  },
});

export const setHideInGantt = mutation({
  args: { id: v.id("orders"), hideInGantt: v.boolean() },
  handler: async (ctx, { id, hideInGantt }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Brak autoryzacji");

    await ctx.db.patch(id, { hideInGantt });

    const user = await ctx.db.get(userId);
    await ctx.db.insert("orderActivity", {
      orderId: id,
      type: "order_status_updated",
      title: hideInGantt
        ? "Ukryto zlecenie w harmonogramie"
        : "Przywrócono zlecenie do harmonogramu",
      authorId: userId,
      authorName: user?.name || "System",
      createdAt: Date.now(),
    });
  },
});

export const remove = mutation({
  args: { id: v.id("orders") },
  handler: async (ctx, { id }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Brak autoryzacji");

    // Usuwanie powiązanych orderActivity
    const activities = await ctx.db
      .query("orderActivity")
      .withIndex("by_order", (q) => q.eq("orderId", id))
      .collect();
    await Promise.all(activities.map((a) => ctx.db.delete(a._id)));

    // Usuwanie powiązanych calendarEvents
    const events = await ctx.db
      .query("calendarEvents")
      .withIndex("by_order", (q) => q.eq("orderId", id))
      .collect();
    await Promise.all(events.map((e) => ctx.db.delete(e._id)));

    // Usuwanie samego zlecenia
    await ctx.db.delete(id);
  },
});

export const listArchived = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    return await ctx.db
      .query("orders")
      .withIndex("by_archived", (q) => q.eq("archived", true))
      .order("desc")
      .collect();
  },
});

export const testArchiveAndDelete = mutation({
  args: {},
  handler: async (ctx) => {
    // 1. Tworzenie testowego zlecenia
    const orderId = await ctx.db.insert("orders", {
      orderNumber: "TEST-ORDER-123",
      clientName: "Testowy Klient",
      valueNetto: 100,
      valueVat: 23,
      valueBrutto: 123,
      vatRate: 23,
      items: [],
      status: "nowe",
      createdAt: Date.now(),
    });

    let order = await ctx.db.get(orderId);
    if (!order) throw new Error("Test failed: order not created");

    // 2. Archiwizacja i weryfikacja
    await ctx.db.patch(orderId, { archived: true });
    order = await ctx.db.get(orderId);
    if (order?.archived !== true) throw new Error("Test failed: order not archived");

    // 3. Przywrócenie i weryfikacja
    await ctx.db.patch(orderId, { archived: false });
    order = await ctx.db.get(orderId);
    if (order?.archived !== false) throw new Error("Test failed: order not restored");

    // 4. Usunięcie i weryfikacja
    await ctx.db.delete(orderId);
    order = await ctx.db.get(orderId);
    if (order) throw new Error("Test failed: order not deleted");

    return "SUCCESS";
  },
});

// ─── Tworzenie zlecenia przez API Partnera (internal) ──────────────────────────
export const createFromPartnerApi = internalMutation({
  args: {
    partnerId: v.id("partners"),
    clientId: v.id("clients"),
    clientName: v.string(),
    clientEmail: v.optional(v.string()),
    clientPhone: v.optional(v.string()),
    projectType: v.array(v.string()),
    valueNetto: v.number(),
    margin: v.number(),
    notes: v.optional(v.union(v.string(), v.array(v.string()))),
  },
  handler: async (ctx, args): Promise<{ orderId: Id<"orders">; orderNumber: string }> => {
    const createdAt = Date.now();
    const orderNumber = await generateCode(ctx as any, args.projectType, createdAt);

    // Oblicz wartość netto uwzględniając marżę partnera
    const finalValueNetto = Math.round(args.valueNetto * (1 + args.margin / 100) * 100) / 100;
    
    // Zlecenia z API mają standardową stawkę VAT 23%
    const vatRate = 23;
    const valueVat = Math.round(finalValueNetto * (vatRate / 100) * 100) / 100;
    const valueBrutto = Math.round((finalValueNetto + valueVat) * 100) / 100;

    const legacyNotesString = typeof args.notes === "string" ? args.notes : Array.isArray(args.notes) ? args.notes.join("\n\n---\n\n") : undefined;

    const orderId: Id<"orders"> = await ctx.db.insert("orders", {
      orderNumber,
      status: "nowe",
      clientId: args.clientId,
      projectType: args.projectType,
      valueNetto: finalValueNetto,
      valueVat,
      valueBrutto,
      vatRate,
      items: [
        {
          lp: 1,
          description: "Konstrukcje aluminiowe",
          quantity: 1,
          unit: "kpl",
          priceNetto: finalValueNetto,
          valueNetto: finalValueNetto,
        },
      ],
      clientName: args.clientName,
      clientEmail: args.clientEmail,
      clientPhone: args.clientPhone,
      partnerId: args.partnerId,
      notes: legacyNotesString,
      createdAt,
      sharepoint: {
        status: "pending",
        attempts: 0,
        lastTriedAt: 0,
      },
    });

    await triggerNotification(ctx, {
      type: "new_order",
      title: `Nowe zlecenie ${orderNumber}`,
      message: `Utworzono zlecenie dla klienta: ${args.clientName}`,
      link: `/admin/zlecenia/${orderId}`,
      entityId: orderId,
    });


    // Wstawianie notatek początkowych od Partnera do komunikatora orderNotes
    if (args.notes) {
      const noteList = Array.isArray(args.notes)
        ? args.notes
        : args.notes.split("\n\n").map((s) => s.trim()).filter(Boolean);

      for (let i = 0; i < noteList.length; i++) {
        const text = noteList[i].trim();
        if (!text) continue;
        await ctx.db.insert("orderNotes", {
          orderId,
          text,
          authorId: null,
          authorName: "ADK Okna",
          createdAt: createdAt + i * 10,
          isPartner: true,
        });
      }
    }

    // Uruchomienie schedulera SharePoint
    await ctx.scheduler.runAfter(0, internal.sharepoint.createFolderForOrder, { orderId });

    // Zapis aktywności
    await ctx.db.insert("orderActivity", {
      orderId,
      type: "order_created",
      title: "Zlecenie utworzone przez API Partnera",
      detail: `Partner ID: ${args.partnerId} | Marża: ${args.margin}% | Wartość końcowa: ${finalValueNetto.toLocaleString("pl-PL")} PLN netto`,
      authorId: null,
      authorName: "ADK Okna",
      createdAt,
    });

    return { orderId, orderNumber };
  },
});

export const getByOrderNumberInternal = internalQuery({
  args: { orderNumber: v.string() },
  handler: async (ctx, args) => {
    return ctx.db
      .query("orders")
      .withIndex("by_orderNumber", (q) => q.eq("orderNumber", args.orderNumber))
      .first();
  },
});

export const logFileActivity = internalMutation({
  args: {
    orderId: v.id("orders"),
    title: v.string(),
    detail: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("orderActivity", {
      orderId: args.orderId,
      type: "comment",
      title: args.title,
      detail: args.detail,
      authorId: null,
      authorName: "ADK Okna",
      createdAt: Date.now(),
    });
  },
});

export const appendNotesFromPartnerApi = internalMutation({
  args: {
    orderIdOrNumber: v.string(),
    notes: v.string(),
    authorName: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ orderId: Id<"orders">; notes: Array<any> }> => {
    // 1. Znajdź zlecenie po ID lub numerze zlecenia
    let order: any = null;
    if (args.orderIdOrNumber.length === 32) {
      order = await ctx.db.get(args.orderIdOrNumber as any);
    }
    if (!order) {
      order = await ctx.db
        .query("orders")
        .withIndex("by_orderNumber", (q) => q.eq("orderNumber", args.orderIdOrNumber))
        .first();
    }
    if (!order) throw new Error("Nie znaleziono zlecenia.");

    const authorName = args.authorName || "ADK Okna";
    const trimmed = args.notes.trim();
    const now = Date.now();

    // 2. Dodaj prostą notatkę do komunikatora orderNotes
    await ctx.db.insert("orderNotes", {
      orderId: order._id,
      text: trimmed,
      authorId: null,
      authorName,
      createdAt: now,
      isPartner: true,
    });

    // 3. Powiadomienie w systemie dla wszystkich pracowników CRM
    await triggerNotification(ctx, {
      type: "partner_note_reply",
      title: `Wiadomość od ${authorName}`,
      message: `Otrzymano wiadomość w zleceniu ${order.orderNumber}: "${trimmed.slice(0, 60)}${trimmed.length > 60 ? "..." : ""}"`,
      link: `/admin/zlecenia/${order._id}`,
      targetUserId: undefined,
      entityId: order._id,
    });

    // 4. Dodaj wpis do aktywności zlecenia
    await ctx.db.insert("orderActivity", {
      orderId: order._id,
      type: "comment",
      title: "Wiadomość z komunikatora (ADK Okna)",
      detail: trimmed,
      authorId: null,
      authorName,
      createdAt: now,
    });

    // 5. Pobierz pełną listę notatek komunikatora dla zlecenia
    const allNotes = await ctx.db
      .query("orderNotes")
      .withIndex("by_order", (q) => q.eq("orderId", order._id))
      .order("asc")
      .collect();

    return {
      orderId: order._id,
      notes: allNotes.map((n) => ({
        _id: n._id,
        text: n.text,
        authorName: n.authorName,
        createdAt: n.createdAt,
        isPartner: n.isPartner ?? (n.authorName.includes("ADK")),
      })),
    };
  },
});

async function isUserSuperAdmin(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<boolean> {
  const user = await ctx.db.get(userId);
  if (!user || user.isActive === false || !user.roleId) return false;
  const role = await ctx.db.get(user.roleId);
  return role?.name === "super_admin";
}

export async function updateOrderItemsCore(
  ctx: MutationCtx,
  args: {
    id: Id<"orders">;
    items: Array<{
      lp: number;
      description: string;
      quantity: number | null;
      unit?: string;
      priceNetto: number | null;
      valueNetto: number | null;
    }>;
  },
  userId: Id<"users">,
) {
  const order = await ctx.db.get(args.id);
  if (!order) throw new Error("Zlecenie nie istnieje.");
  const user = await ctx.db.get(userId);

  const prevCount = order.items?.length ?? 0;
  if (args.items.length < prevCount) {
    const isSuper = await isUserSuperAdmin(ctx, userId);
    if (!isSuper) {
      throw new Error("Brak uprawnień — usuwanie pozycji zlecenia jest dostępne tylko dla Super Admina.");
    }
  }

  let valueNetto = 0;
  for (const item of args.items) {
    valueNetto += item.valueNetto || 0;
  }
  valueNetto = Number(valueNetto.toFixed(2));
  const vatRate = order.vatRate ?? 23;
  const valueVat = Number((valueNetto * (vatRate / 100)).toFixed(2));
  const valueBrutto = Number((valueNetto + valueVat).toFixed(2));

  await ctx.db.patch(args.id, {
    items: args.items,
    valueNetto,
    valueVat,
    valueBrutto,
  });

  const validLps = new Set(args.items.map((it) => it.lp));
  const stages = await ctx.db
    .query("orderProductionStages")
    .withIndex("by_order", (q) => q.eq("orderId", args.id))
    .collect();
  for (const stage of stages) {
    const nextLps = stage.itemLps.filter((lp) => validLps.has(lp));
    if (nextLps.length !== stage.itemLps.length) {
      await ctx.db.patch(stage._id, { itemLps: nextLps });
    }
  }

  await ctx.db.insert("orderActivity", {
    orderId: args.id,
    type: "items_updated",
    title: "Zaktualizowano pozycje zlecenia",
    detail: `Zmieniono listę pozycji zlecenia. Nowa wartość netto: ${valueNetto} PLN.`,
    authorId: userId,
    authorName: user?.name || "System",
    createdAt: Date.now(),
  });

  return { valueNetto, valueVat, valueBrutto };
}

export async function removeOrderItemCore(
  ctx: MutationCtx,
  args: { id: Id<"orders">; lp: number },
  userId: Id<"users">,
) {
  const isSuper = await isUserSuperAdmin(ctx, userId);
  if (!isSuper) {
    throw new Error("Brak uprawnień — usuwanie pozycji zlecenia jest dostępne tylko dla Super Admina.");
  }

  const order = await ctx.db.get(args.id);
  if (!order) throw new Error("Zlecenie nie istnieje.");
  const user = await ctx.db.get(userId);

  const existingItems = order.items ?? [];
  const removed = existingItems.find((it) => it.lp === args.lp);
  if (!removed) {
    throw new Error("Nie znaleziono pozycji do usunięcia.");
  }

  const remaining = existingItems.filter((it) => it.lp !== args.lp);
  const lpMap = new Map<number, number>();
  const nextItems = remaining.map((it, idx) => {
    const newLp = idx + 1;
    lpMap.set(it.lp, newLp);
    return { ...it, lp: newLp };
  });

  let valueNetto = 0;
  for (const item of nextItems) {
    valueNetto += item.valueNetto || 0;
  }
  valueNetto = Number(valueNetto.toFixed(2));
  const vatRate = order.vatRate ?? 23;
  const valueVat = Number((valueNetto * (vatRate / 100)).toFixed(2));
  const valueBrutto = Number((valueNetto + valueVat).toFixed(2));

  await ctx.db.patch(args.id, {
    items: nextItems,
    valueNetto,
    valueVat,
    valueBrutto,
  });

  const stages = await ctx.db
    .query("orderProductionStages")
    .withIndex("by_order", (q) => q.eq("orderId", args.id))
    .collect();
  for (const stage of stages) {
    const nextLps = stage.itemLps
      .map((oldLp) => lpMap.get(oldLp))
      .filter((lp): lp is number => lp !== undefined);
    const changed =
      nextLps.length !== stage.itemLps.length ||
      nextLps.some((lp, i) => lp !== stage.itemLps[i]);
    if (changed) {
      await ctx.db.patch(stage._id, { itemLps: nextLps });
    }
  }

  const kompletacjaItems = await ctx.db
    .query("orderStageKompletacjaItems")
    .withIndex("by_order", (q) => q.eq("orderId", args.id))
    .collect();
  for (const kItem of kompletacjaItems) {
    const mappedLp = lpMap.get(kItem.itemLp);
    if (mappedLp === undefined) {
      await ctx.db.delete(kItem._id);
    } else if (mappedLp !== kItem.itemLp) {
      await ctx.db.patch(kItem._id, { itemLp: mappedLp });
    }
  }

  await ctx.db.insert("orderActivity", {
    orderId: args.id,
    type: "items_updated",
    title: "Usunięto pozycję zlecenia",
    detail: `Usunięto pozycję: ${removed.description}. Nowa wartość netto: ${valueNetto} PLN.`,
    authorId: userId,
    authorName: user?.name || "System",
    createdAt: Date.now(),
  });

  return { valueNetto, valueVat, valueBrutto, itemsCount: nextItems.length };
}

export const updateItems = mutation({
  args: {
    id: v.id("orders"),
    items: v.array(
      v.object({
        lp: v.number(),
        description: v.string(),
        quantity: v.union(v.number(), v.null()),
        unit: v.optional(v.string()),
        priceNetto: v.union(v.number(), v.null()),
        valueNetto: v.union(v.number(), v.null()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return updateOrderItemsCore(ctx, args, userId);
  },
});

export const removeItem = mutation({
  args: {
    id: v.id("orders"),
    lp: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return removeOrderItemCore(ctx, args, userId);
  },
});

export const updateCustomLabel = mutation({
  args: {
    id: v.id("orders"),
    customLabel: v.optional(v.string()),
  },
  handler: async (ctx, { id, customLabel }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const cleaned = customLabel?.trim() || undefined;
    await ctx.db.patch(id, { customLabel: cleaned });

    const user = await ctx.db.get(callerId);
    await ctx.db.insert("orderActivity", {
      orderId: id,
      type: "custom_label_updated",
      title: "Tekst własny zaktualizowany",
      detail: cleaned || "Wyczyszczono tekst własny",
      authorId: callerId,
      authorName: user?.name ?? user?.email ?? "Użytkownik",
      createdAt: Date.now(),
    });
  },
});

export const testNotesTransferFromQuote = mutation({
  args: {},
  handler: async (ctx) => {
    // 1. Tworzenie testowej wyceny z notatkami i lokalizacją
    const quoteId = await ctx.db.insert("quotes", {
      code: "TEST-QUOTE-NOTES-999",
      contact: { name: "Testowy Klient", email: "test@example.com" },
      status: "Kontakt z klientem",
      deadline: "2026-12-31",
      projectType: ["pergola"],
      value: 100,
      ownerId: null,
      notes: "Główna notatka z wyceny",
      investment: { address: "ul. Testowa 10, Warszawa", notes: "Uwaga na wjazd" },
    });

    // 2. Dodanie wpisu do feedu notatek (quoteNotes)
    const noteId = await ctx.db.insert("quoteNotes", {
      quoteId,
      text: "Wpis w historii notatek wyceny",
      authorId: null,
      authorName: "Jan Kowalski",
      createdAt: Date.now(),
    });

    // 3. Pobranie i sformatowanie notatek (dokładnie tak jak w orders.create)
    const quoteNotes = await ctx.db
      .query("quoteNotes")
      .withIndex("by_quote", (q) => q.eq("quoteId", quoteId))
      .collect();

    const quote = await ctx.db.get(quoteId);
    if (!quote) throw new Error("Test failed: quote not found");

    const noteParts: string[] = [];
    if (quote.investment?.notes && quote.investment.notes.trim()) {
      noteParts.push(`📍 [NOTATKA DO LOKALIZACJI]:\n${quote.investment.notes.trim()}`);
    }
    if (quote.notes && quote.notes.trim()) {
      noteParts.push(`[Notatka z wyceny]:\n${quote.notes.trim()}`);
    }

    if (quoteNotes.length > 0) {
      quoteNotes.sort((a, b) => a.createdAt - b.createdAt);
      const feedText = quoteNotes
        .map((n) => `[Notatka z wyceny - ${n.authorName}]:\n${n.text}`)
        .join("\n\n");
      noteParts.push(feedText);
    }
    const orderNotes = noteParts.length > 0 ? noteParts.join("\n\n---\n\n") : undefined;

    // 4. Utworzenie zlecenia i weryfikacja pól
    const orderId = await ctx.db.insert("orders", {
      quoteId,
      orderNumber: quote.code,
      status: "nowe",
      valueNetto: 100,
      valueVat: 23,
      valueBrutto: 123,
      vatRate: 23,
      items: [],
      clientName: quote.contact.name,
      investment: quote.investment,
      notes: orderNotes,
      createdAt: Date.now(),
    });

    const createdOrder = await ctx.db.get(orderId);
    if (!createdOrder) throw new Error("Test failed: order was not created");

    // Weryfikacja przeniesienia danych
    if (!createdOrder.notes?.includes("📍 [NOTATKA DO LOKALIZACJI]:\nUwaga na wjazd")) {
      throw new Error("Test failed: location note with badge missing in created order notes");
    }
    if (!createdOrder.notes?.includes("Główna notatka z wyceny")) {
      throw new Error("Test failed: main quote note missing in created order");
    }
    if (!createdOrder.notes?.includes("Wpis w historii notatek wyceny")) {
      throw new Error("Test failed: quoteNotes entry missing in created order");
    }
    if (createdOrder.investment?.notes !== "Uwaga na wjazd") {
      throw new Error("Test failed: investment notes missing in created order");
    }

    // 5. Sprzątanie danych testowych
    await ctx.db.delete(orderId);
    await ctx.db.delete(noteId);
    await ctx.db.delete(quoteId);

    return "SUCCESS: Location note, main note, and feed notes transferred correctly!";
  },
});

/** Aktualizuje stan 3 kolumn checkboxów dla zlecenia */
export const updateChecklists = mutation({
  args: {
    id: v.id("orders"),
    checklists: v.any(),
  },
  handler: async (ctx, { id, checklists }) => {
    await ctx.db.patch(id, { checklists });
  },
});

export const listPaintShopOrders = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    const paintShopOrders = await ctx.db
      .query("orders")
      .withIndex("by_requires_paint_shop", (q) => q.eq("requiresPaintShop", true))
      .collect();
    const activeOrders = paintShopOrders
      .filter((o) => o.archived !== true)
      .sort((a, b) => {
        const aPicked = Boolean(a.paintShopPickedUp);
        const bPicked = Boolean(b.paintShopPickedUp);
        if (aPicked !== bPicked) return aPicked ? 1 : -1;

        const aHasDate = Boolean(a.paintShopPickupDate || a.paintShopStartDate);
        const bHasDate = Boolean(b.paintShopPickupDate || b.paintShopStartDate);
        if (aHasDate !== bHasDate) return aHasDate ? 1 : -1;

        const aDate = a.paintShopPickupDate || a.paintShopStartDate || "";
        const bDate = b.paintShopPickupDate || b.paintShopStartDate || "";
        if (aDate !== bDate) return aDate.localeCompare(bDate);

        return b.createdAt - a.createdAt;
      });

    return await Promise.all(
      activeOrders.map(async (o) => {
        const stagesDocs = await ctx.db
          .query("orderProductionStages")
          .withIndex("by_order_sort", (q) => q.eq("orderId", o._id))
          .collect();
        const stages = stagesDocs
          .sort((a, b) => a.order - b.order)
          .map((s) => ({
            _id: String(s._id),
            name: s.name,
            color: s.color || "#0ea5e9",
            ...(s.productionStartDate || s.startDate
              ? { productionStartDate: s.productionStartDate || s.startDate }
              : {}),
          }));

        return {
          _id: o._id,
          _creationTime: o._creationTime,
          createdAt: o.createdAt,
          orderNumber: o.orderNumber,
          status: o.status,
          clientId: o.clientId,
          clientName: o.clientName,
          customLabel: o.customLabel,
          requiresPaintShop: o.requiresPaintShop,
          paintShopDetails: o.paintShopDetails,
          paintShopStartDate: o.paintShopStartDate,
          paintShopPickupDate: o.paintShopPickupDate,
          paintShopPickedUp: o.paintShopPickedUp,
          paintShopPickedUpAt: o.paintShopPickedUpAt,
          deliveryDate: o.deliveryDate,
          ownerId: o.ownerId,
          stages,
        };
      })
    );
  },
});

export async function updatePaintShopScheduleCore(
  ctx: MutationCtx,
  args: {
    id: Id<"orders">;
    paintShopStartDate?: string | null;
    paintShopPickupDate?: string | null;
    paintShopPickedUp?: boolean;
  },
  userId: Id<"users"> | null
) {
  const order = await ctx.db.get(args.id);
  if (!order) throw new Error("Zlecenie nie istnieje.");

  const nextStart =
    args.paintShopStartDate === undefined
      ? order.paintShopStartDate
      : args.paintShopStartDate === null
        ? undefined
        : args.paintShopStartDate.trim() || undefined;
  const nextPickup =
    args.paintShopPickupDate === undefined
      ? order.paintShopPickupDate
      : args.paintShopPickupDate === null
        ? undefined
        : args.paintShopPickupDate.trim() || undefined;

  if (nextStart && nextPickup && nextStart > nextPickup) {
    throw new Error("Termin lakierni nie może być późniejszy niż termin odbioru z lakierni.");
  }

  const patch: {
    paintShopStartDate?: string;
    paintShopPickupDate?: string;
    paintShopPickedUp?: boolean;
    paintShopPickedUpAt?: number;
  } = {
    paintShopStartDate: nextStart,
    paintShopPickupDate: nextPickup,
  };

  if (args.paintShopPickedUp !== undefined) {
    patch.paintShopPickedUp = args.paintShopPickedUp;
    patch.paintShopPickedUpAt = args.paintShopPickedUp ? Date.now() : undefined;
  }

  await ctx.db.patch(args.id, patch);

  const user = userId ? await ctx.db.get(userId) : null;
  const details: string[] = [];
  if (args.paintShopStartDate !== undefined || args.paintShopPickupDate !== undefined) {
    details.push(
      `Lakiernia: ${nextStart || "—"}, odbiór: ${nextPickup || "—"}`
    );
  }
  if (args.paintShopPickedUp !== undefined) {
    details.push(
      args.paintShopPickedUp
        ? "Potwierdzono odbiór z lakierni"
        : "Cofnięto potwierdzenie odbioru z lakierni"
    );
  }

  await ctx.db.insert("orderActivity", {
    orderId: args.id,
    type: "paint_shop_updated",
    title: "Zaktualizowano status lakierni",
    detail: details.join(" · "),
    authorId: userId,
    authorName: user?.name || user?.email || "System",
    createdAt: Date.now(),
  });
}

export const updatePaintShopSchedule = mutation({
  args: {
    id: v.id("orders"),
    paintShopStartDate: v.optional(v.union(v.string(), v.null())),
    paintShopPickupDate: v.optional(v.union(v.string(), v.null())),
    paintShopPickedUp: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return updatePaintShopScheduleCore(ctx, args, userId);
  },
});

export interface InfillItemDoc {
  id: string;
  description: string;
  itemLps?: number[];
  orderDate?: string;
  pickupDate?: string;
  pickedUp?: boolean;
  pickedUpAt?: number;
}

export interface InfillStageBadge {
  _id: string;
  name: string;
  color: string;
  productionStartDate?: string;
}

export function resolveInfillItemStages(
  item: Pick<InfillItemDoc, "description" | "itemLps">,
  orderItems: Array<{ lp: number; description: string }>,
  orderStages: Array<{
    _id: string;
    name: string;
    color?: string;
    itemLps: number[];
    productionStartDate?: string;
  }>
): { stages: InfillStageBadge[]; inBacklog: boolean } {
  if (orderStages.length === 0) {
    return { stages: [], inBacklog: false };
  }

  const toBadge = (s: {
    _id: string;
    name: string;
    color?: string;
    productionStartDate?: string;
  }): InfillStageBadge => ({
    _id: s._id,
    name: s.name,
    color: s.color || "#0ea5e9",
    ...(s.productionStartDate ? { productionStartDate: s.productionStartDate } : {}),
  });

  // 1. Primary: explicit itemLps stored on the infill item
  if (item.itemLps && item.itemLps.length > 0) {
    const lpSet = new Set(item.itemLps);
    const matched = orderStages
      .filter((st) => st.itemLps.some((lp) => lpSet.has(lp)))
      .map(toBadge);
    return {
      stages: matched,
      inBacklog: matched.length === 0,
    };
  }

  // 2. Heuristic fallback for legacy infills without itemLps: match against order.items descriptions
  const normalizedDesc = item.description.trim().toLowerCase();
  const tokens = normalizedDesc
    .split(/[\s,;()]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4);

  if (orderItems.length > 0 && (normalizedDesc.length >= 4 || tokens.length > 0)) {
    const matchedLps = new Set<number>();
    for (const orderItem of orderItems) {
      const itemDesc = orderItem.description.toLowerCase();
      if (itemDesc.includes(normalizedDesc)) {
        matchedLps.add(orderItem.lp);
      } else if (tokens.length > 0 && tokens.some((tok) => itemDesc.includes(tok))) {
        matchedLps.add(orderItem.lp);
      }
    }
    if (matchedLps.size > 0) {
      const matched = orderStages
        .filter((st) => st.itemLps.some((lp) => matchedLps.has(lp)))
        .map(toBadge);
      return {
        stages: matched,
        inBacklog: matched.length === 0,
      };
    }
  }

  // 3. Final fallback: if order has stages and infill couldn't be narrowed to specific lps, show order stages
  return {
    stages: orderStages.map(toBadge),
    inBacklog: false,
  };
}

function normalizeOrderInfillsItems(order: {
  infillsItems?: InfillItemDoc[];
  infillsDetails?: string;
  infillsOrderDate?: string;
  infillsPickupDate?: string;
  infillsPickedUp?: boolean;
  infillsPickedUpAt?: number;
}): InfillItemDoc[] {
  if (order.infillsItems && order.infillsItems.length > 0) {
    // Expand any legacy merged item that has multiple itemLps into 1 item per lp
    const expanded: InfillItemDoc[] = [];
    for (const it of order.infillsItems) {
      if (it.itemLps && it.itemLps.length > 1) {
        for (const lp of it.itemLps) {
          expanded.push({
            ...it,
            id: `${it.id}-lp-${lp}`,
            itemLps: [lp],
          });
        }
      } else {
        expanded.push(it);
      }
    }
    return expanded.sort((a, b) => {
      const aLp = a.itemLps?.[0] ?? Number.MAX_SAFE_INTEGER;
      const bLp = b.itemLps?.[0] ?? Number.MAX_SAFE_INTEGER;
      return aLp - bLp;
    });
  }
  const rawDetails = order.infillsDetails?.trim();
  if (rawDetails) {
    const parts = rawDetails
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const list = parts.length > 0 ? parts : [rawDetails];
    return list.map((description, idx) => ({
      id: `legacy-${idx + 1}`,
      description,
      orderDate: order.infillsOrderDate,
      pickupDate: order.infillsPickupDate,
      pickedUp: order.infillsPickedUp,
      pickedUpAt: order.infillsPickedUpAt,
    }));
  }
  return [
    {
      id: "legacy-1",
      description: "Wypełnienie (brak szczegółowego opisu)",
      orderDate: order.infillsOrderDate,
      pickupDate: order.infillsPickupDate,
      pickedUp: order.infillsPickedUp,
      pickedUpAt: order.infillsPickedUpAt,
    },
  ];
}

export function sortInfillsByStageOrder<
  T extends {
    itemLps?: number[];
    stages: Array<{ _id: string }>;
  },
>(items: T[], stageOrderById: Map<string, number>): T[] {
  const getStageRank = (it: T): number => {
    if (!it.stages || it.stages.length === 0) return Number.MAX_SAFE_INTEGER;
    let best = Number.MAX_SAFE_INTEGER;
    for (const s of it.stages) {
      const ord = stageOrderById.get(s._id);
      if (ord !== undefined && ord < best) best = ord;
    }
    return best;
  };
  return [...items].sort((a, b) => {
    const rankDiff = getStageRank(a) - getStageRank(b);
    if (rankDiff !== 0) return rankDiff;
    const aLp = a.itemLps?.[0] ?? Number.MAX_SAFE_INTEGER;
    const bLp = b.itemLps?.[0] ?? Number.MAX_SAFE_INTEGER;
    return aLp - bLp;
  });
}

export const listInfillsOrders = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    const infillsOrders = await ctx.db
      .query("orders")
      .withIndex("by_requires_infills", (q) => q.eq("requiresInfills", true))
      .collect();

    const activeOrders = infillsOrders.filter((o) => o.archived !== true);

    const enriched = await Promise.all(
      activeOrders.map(async (o) => {
        const stagesDocs = await ctx.db
          .query("orderProductionStages")
          .withIndex("by_order_sort", (q) => q.eq("orderId", o._id))
          .collect();
        const sortedStages = stagesDocs
          .sort((a, b) => a.order - b.order)
          .map((s) => ({
            _id: String(s._id),
            name: s.name,
            color: s.color,
            itemLps: s.itemLps,
            productionStartDate: s.productionStartDate || s.startDate || undefined,
          }));

        const stageOrderById = new Map<string, number>(
          sortedStages.map((s, idx) => [s._id, idx])
        );

        const baseItems = normalizeOrderInfillsItems(o);
        const orderItems = o.items ?? [];
        const itemsWithStages = sortInfillsByStageOrder(
          baseItems.map((it) => {
            const { stages, inBacklog } = resolveInfillItemStages(it, orderItems, sortedStages);
            return {
              ...it,
              stages,
              inBacklog,
            };
          }),
          stageOrderById
        );

        const allPickedUp =
          itemsWithStages.length > 0 && itemsWithStages.every((it) => Boolean(it.pickedUp));
        const earliestDate =
          itemsWithStages
            .filter((it) => !it.pickedUp)
            .map((it) => it.pickupDate || it.orderDate || "")
            .filter(Boolean)
            .sort()[0] || "";

        return {
          _id: o._id,
          _creationTime: o._creationTime,
          createdAt: o.createdAt,
          orderNumber: o.orderNumber,
          status: o.status,
          clientId: o.clientId,
          clientName: o.clientName,
          customLabel: o.customLabel,
          requiresInfills: o.requiresInfills,
          infillsDetails: o.infillsDetails,
          infillsItems: itemsWithStages,
          infillsPickedUp: allPickedUp,
          deliveryDate: o.deliveryDate,
          ownerId: o.ownerId,
          _sortAllPicked: allPickedUp,
          _sortDate: earliestDate,
        };
      })
    );

    return enriched
      .sort((a, b) => {
        if (a._sortAllPicked !== b._sortAllPicked) return a._sortAllPicked ? 1 : -1;
        const aHasDate = Boolean(a._sortDate);
        const bHasDate = Boolean(b._sortDate);
        if (aHasDate !== bHasDate) return aHasDate ? 1 : -1;
        if (a._sortDate !== b._sortDate) return a._sortDate.localeCompare(b._sortDate);
        return b.createdAt - a.createdAt;
      })
      .map(({ _sortAllPicked, _sortDate, ...rest }) => rest);
  },
});

export async function updateInfillItemScheduleCore(
  ctx: MutationCtx,
  args: {
    id: Id<"orders">;
    itemId: string;
    orderDate?: string | null;
    pickupDate?: string | null;
    pickedUp?: boolean;
  },
  userId: Id<"users"> | null
) {
  const order = await ctx.db.get(args.id);
  if (!order) throw new Error("Zlecenie nie istnieje.");

  const currentItems = normalizeOrderInfillsItems(order);
  const idx = currentItems.findIndex((it) => it.id === args.itemId);
  if (idx === -1) throw new Error("Nie znaleziono wskazanego wypełnienia w zleceniu.");

  const target = currentItems[idx];
  const nextOrderDate =
    args.orderDate === undefined
      ? target.orderDate
      : args.orderDate === null
        ? undefined
        : args.orderDate.trim() || undefined;
  const nextPickupDate =
    args.pickupDate === undefined
      ? target.pickupDate
      : args.pickupDate === null
        ? undefined
        : args.pickupDate.trim() || undefined;

  if (nextOrderDate && nextPickupDate && nextOrderDate > nextPickupDate) {
    throw new Error("Data zamówienia wypełnienia nie może być późniejsza niż termin odbioru.");
  }

  const updatedItem: InfillItemDoc = {
    ...target,
    orderDate: nextOrderDate,
    pickupDate: nextPickupDate,
  };

  if (args.pickedUp !== undefined) {
    updatedItem.pickedUp = args.pickedUp;
    updatedItem.pickedUpAt = args.pickedUp ? Date.now() : undefined;
  }

  const nextItems = currentItems.map((it, i) => (i === idx ? updatedItem : it));
  const allPickedUp = nextItems.length > 0 && nextItems.every((it) => Boolean(it.pickedUp));

  await ctx.db.patch(args.id, {
    infillsItems: nextItems,
    infillsPickedUp: allPickedUp,
    infillsPickedUpAt: allPickedUp ? Date.now() : undefined,
  });

  const user = userId ? await ctx.db.get(userId) : null;
  const details: string[] = [];
  if (args.orderDate !== undefined || args.pickupDate !== undefined) {
    details.push(
      `Wypełnienie „${target.description}” — zamówiono: ${nextOrderDate || "—"}, odbiór: ${nextPickupDate || "—"}`
    );
  }
  if (args.pickedUp !== undefined) {
    details.push(
      args.pickedUp
        ? `Potwierdzono odbiór wypełnienia „${target.description}”`
        : `Cofnięto odbiór wypełnienia „${target.description}”`
    );
  }

  await ctx.db.insert("orderActivity", {
    orderId: args.id,
    type: "infills_updated",
    title: "Zaktualizowano status wypełnienia",
    detail: details.join(" · "),
    authorId: userId,
    authorName: user?.name || user?.email || "System",
    createdAt: Date.now(),
  });
}

export const updateInfillItemSchedule = mutation({
  args: {
    id: v.id("orders"),
    itemId: v.string(),
    orderDate: v.optional(v.union(v.string(), v.null())),
    pickupDate: v.optional(v.union(v.string(), v.null())),
    pickedUp: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return updateInfillItemScheduleCore(ctx, args, userId);
  },
});

export async function updateInfillsScheduleCore(
  ctx: MutationCtx,
  args: {
    id: Id<"orders">;
    infillsOrderDate?: string | null;
    infillsPickupDate?: string | null;
    infillsPickedUp?: boolean;
  },
  userId: Id<"users"> | null
) {
  const order = await ctx.db.get(args.id);
  if (!order) throw new Error("Zlecenie nie istnieje.");

  const nextOrderDate =
    args.infillsOrderDate === undefined
      ? order.infillsOrderDate
      : args.infillsOrderDate === null
        ? undefined
        : args.infillsOrderDate.trim() || undefined;
  const nextPickupDate =
    args.infillsPickupDate === undefined
      ? order.infillsPickupDate
      : args.infillsPickupDate === null
        ? undefined
        : args.infillsPickupDate.trim() || undefined;

  if (nextOrderDate && nextPickupDate && nextOrderDate > nextPickupDate) {
    throw new Error("Data zamówienia wypełnień nie może być późniejsza niż termin odbioru.");
  }

  const patch: {
    infillsOrderDate?: string;
    infillsPickupDate?: string;
    infillsPickedUp?: boolean;
    infillsPickedUpAt?: number;
  } = {
    infillsOrderDate: nextOrderDate,
    infillsPickupDate: nextPickupDate,
  };

  if (args.infillsPickedUp !== undefined) {
    patch.infillsPickedUp = args.infillsPickedUp;
    patch.infillsPickedUpAt = args.infillsPickedUp ? Date.now() : undefined;
  }

  await ctx.db.patch(args.id, patch);

  const user = userId ? await ctx.db.get(userId) : null;
  const details: string[] = [];
  if (args.infillsOrderDate !== undefined || args.infillsPickupDate !== undefined) {
    details.push(
      `Zamówiono: ${nextOrderDate || "—"}, odbiór: ${nextPickupDate || "—"}`
    );
  }
  if (args.infillsPickedUp !== undefined) {
    details.push(
      args.infillsPickedUp
        ? "Potwierdzono odbiór wypełnień"
        : "Cofnięto potwierdzenie odbioru wypełnień"
    );
  }

  await ctx.db.insert("orderActivity", {
    orderId: args.id,
    type: "infills_updated",
    title: "Zaktualizowano status wypełnień",
    detail: details.join(" · "),
    authorId: userId,
    authorName: user?.name || user?.email || "System",
    createdAt: Date.now(),
  });
}

export const updateInfillsSchedule = mutation({
  args: {
    id: v.id("orders"),
    infillsOrderDate: v.optional(v.union(v.string(), v.null())),
    infillsPickupDate: v.optional(v.union(v.string(), v.null())),
    infillsPickedUp: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return updateInfillsScheduleCore(ctx, args, userId);
  },
});





