import { mutation } from "./_generated/server";
import {
  addItemCore,
  createOrderCore,
  deleteOrderCore,
  listForDashboardCore,
  listForTabletCore,
  receiveAllItemsCore,
  setItemReceiptForTabletCore,
  updateItemCore,
  updateItemReceiptCore,
  updateOrderCore,
} from "./paintShopOrders";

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
