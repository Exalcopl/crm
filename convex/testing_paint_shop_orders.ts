import { mutation } from "./_generated/server";
import {
  addItemCore,
  createOrderCore,
  deleteOrderCore,
  listForDashboardCore,
  listForTabletCore,
  receiveAllItemsCore,
  redirectFromBlachyForTabletCore,
  redirectFromMachiningForTabletCore,
  setItemReceiptForTabletCore,
  updateItemCore,
  updateItemReceiptCore,
  updateOrderCore,
} from "./paintShopOrders";
import {
  addItemCore as addMachiningItemCore,
  createOrderCore as createMachiningOrderCore,
  deleteOrderCore as deleteMachiningOrderCore,
  updateItemReceiptCore as updateMachiningItemReceiptCore,
} from "./machiningOrders";
import {
  addItemCore as addMaterialItemCore,
  createManualCore as createMaterialManualCore,
  removeCore as removeMaterialOrderCore,
  updateOrderStatusCore as updateMaterialOrderStatusCore,
} from "./orderMaterialOrders";

/**
 * Automatyczny test weryfikacyjny dla zamówień do lakierni (paintShopOrders / paintShopOrderItems).
 * Uruchomienie:
 *   npx convex run testing_paint_shop_orders:verifyPaintShopOrders
 */
export const verifyPaintShopOrders = mutation({
  args: {},
  handler: async (ctx) => {
    const created = await createOrderCore(ctx, {
      supplierName: "Lakiernia Testowa",
      status: "do_zamowienia",
      orderDate: "2026-12-21",
      pickupDate: "2026-12-24",
    });

    const orderId = created.id;

    try {
      const itemId = await addItemCore(ctx, {
        paintShopOrderId: orderId,
        name: "Profile ramowe",
        colorCode: "RAL 7016 MATT",
        quantity: 4,
        lengthMm: 2500,
      });

      await updateItemCore(ctx, {
        itemId,
        quantity: 6,
        lengthMm: 3000,
      });

      const list1 = await listForDashboardCore(ctx);
      const found1 = list1.find((o) => o._id === orderId);
      if (!found1 || found1.items.length !== 1) {
        throw new Error("Brak utworzonego zamówienia lub pozycji lakierni.");
      }
      if (
        found1.items[0]!.quantity !== 6 ||
        found1.items[0]!.lengthMm !== 3000 ||
        found1.items[0]!.colorCode !== "RAL 7016 MATT"
      ) {
        throw new Error("Pola pozycji (quantity, lengthMm, colorCode) nie zapisały się poprawnie.");
      }

      // Potwierdzenie odbioru pozycji -> status zamówienia automatycznie na 'odebrane'
      await updateItemReceiptCore(ctx, { itemId, receivedQuantity: 6 });
      const list2 = await listForDashboardCore(ctx);
      const found2 = list2.find((o) => o._id === orderId);
      if (!found2 || found2.status !== "odebrane" || found2.receivedPieces !== 6) {
        throw new Error("Potwierdzenie odbioru pozycji nie zaktualizowało statusu zamówienia na odebrane.");
      }

      // Cofnięcie odbioru całości -> status 'do_odbioru'
      await receiveAllItemsCore(ctx, { paintShopOrderId: orderId, received: false });
      const list3 = await listForDashboardCore(ctx);
      const found3 = list3.find((o) => o._id === orderId);
      if (!found3 || found3.status !== "do_odbioru" || found3.receivedPieces !== 0) {
        throw new Error("Cofnięcie odbioru całości nie zaktualizowało statusu zamówienia.");
      }

      // Widok tabletu: zamówienie widoczne w statusie 'do_odbioru', odbiór z tabletu zamyka je na 'odebrane'
      await updateOrderCore(ctx, { id: orderId, status: "zamowiono" });
      const tabletList1 = await listForTabletCore(ctx);
      if (!tabletList1.some((o) => o._id === orderId)) {
        throw new Error("Zamówienie do lakierni ze statusem zamowiono powinno być widoczne na tablecie.");
      }
      await setItemReceiptForTabletCore(ctx, { itemId, received: true });
      const tabletList2 = await listForTabletCore(ctx);
      if (tabletList2.some((o) => o._id === orderId)) {
        throw new Error("Po odebraniu wszystkich pozycji z tabletu zamówienie powinno zniknąć z listy do odbioru.");
      }

      return { ok: true, orderNumber: created.orderNumber };
    } finally {
      await deleteOrderCore(ctx, orderId);
    }
  },
});

export const verifyTabletRedirectToPaintShop = mutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const crmOrderId = await ctx.db.insert("orders", {
      orderNumber: `TEST-RED-${now}`,
      status: "nowe",
      projectType: ["Stolarka aluminiowa"],
      valueNetto: 1000,
      valueVat: 230,
      valueBrutto: 1230,
      vatRate: 23,
      items: [],
      clientName: "Klient Testowy Przekierowanie",
      createdAt: now,
    });

    const mach = await createMachiningOrderCore(ctx, {
      orderId: crmOrderId,
      status: "zamowiono",
    });
    const machItemId = await addMachiningItemCore(ctx, {
      machiningOrderId: mach.id,
      name: "Obróbka attyki",
      quantity: 3,
      lengthMm: 2200,
    });

    const blachyId = await createMaterialManualCore(
      ctx,
      {
        orderId: crmOrderId,
        materialName: "Blachy",
        supplierName: "Dostawca Blach",
      },
      null
    );
    await addMaterialItemCore(ctx, {
      id: blachyId,
      widthMm: 1000,
      heightMm: 500,
      quantity: 2,
      priceTotal: 300,
    });
    await updateMaterialOrderStatusCore(ctx, { id: blachyId, status: "zamowione" });

    let lak1Id: Awaited<ReturnType<typeof redirectFromMachiningForTabletCore>>["id"] | null = null;
    let lak2Id: Awaited<ReturnType<typeof redirectFromBlachyForTabletCore>>["id"] | null = null;

    try {
      const r1 = await redirectFromMachiningForTabletCore(ctx, {
        machiningOrderId: mach.id,
        itemIds: [machItemId],
        supplierName: "Lakiernia Proszkowa Test",
        colorCode: "RAL 7016",
      });
      lak1Id = r1.id;

      const machItemAfter = await ctx.db.get(machItemId);
      if (!machItemAfter || (machItemAfter.receivedQuantity ?? 0) < 3) {
        throw new Error("Przekierowana pozycja obróbki nie została oznaczona jako odebrana.");
      }

      const r2 = await redirectFromBlachyForTabletCore(ctx, {
        materialOrderId: blachyId,
        lps: [1],
        supplierName: "Lakiernia Proszkowa Test",
        colorCode: "RAL 9005",
      });
      lak2Id = r2.id;

      const blachyAfter = await ctx.db.get(blachyId);
      if (!blachyAfter || !blachyAfter.pickedUp) {
        throw new Error("Przekierowana pozycja blach nie została oznaczona jako odebrana.");
      }

      const tabletPaintList = await listForTabletCore(ctx);
      const found1 = tabletPaintList.find((x) => x._id === lak1Id);
      const found2 = tabletPaintList.find((x) => x._id === lak2Id);
      if (!found1 || !found2) {
        throw new Error("Przekierowane zamówienia nie pojawiły się na liście Lakierni.");
      }
      if (
        found1.items[0]?.colorCode !== "RAL 7016" ||
        found2.items[0]?.name !== "1000 × 500 mm"
      ) {
        throw new Error("Dane przekierowanych pozycji do lakierni są niepoprawne.");
      }

      // Cofnięcie odbioru na obróbce -> powiązane LAK1 powinno automatycznie zniknąć
      await updateMachiningItemReceiptCore(ctx, { itemId: machItemId, receivedQuantity: 0 });
      const lak1AfterUndo = await ctx.db.get(lak1Id);
      if (lak1AfterUndo !== null) {
        throw new Error("Cofnięcie odbioru obróbki powinno usunąć powiązane zamówienie do lakierni.");
      }
      lak1Id = null;

      // Usunięcie LAK2 -> źródłowa pozycja Blachy powinna wrócić na nieodebraną
      await deleteOrderCore(ctx, lak2Id);
      lak2Id = null;
      const blachyReverted = await ctx.db.get(blachyId);
      if (!blachyReverted || blachyReverted.pickedUp) {
        throw new Error("Usunięcie zamówienia do lakierni powinno cofnąć odbiór źródłowej pozycji Blachy.");
      }

      return { ok: true, lak1: r1.orderNumber, lak2: r2.orderNumber };
    } finally {
      if (lak1Id) await deleteOrderCore(ctx, lak1Id);
      if (lak2Id) await deleteOrderCore(ctx, lak2Id);
      await deleteMachiningOrderCore(ctx, mach.id);
      await removeMaterialOrderCore(ctx, { id: blachyId });
      const acts = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", crmOrderId))
        .collect();
      for (const a of acts) await ctx.db.delete(a._id);
      await ctx.db.delete(crmOrderId);
    }
  },
});
