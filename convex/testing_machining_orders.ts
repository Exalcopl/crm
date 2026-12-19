import { mutation } from "./_generated/server";
import {
  addItemCore,
  createOrderCore,
  deleteOrderCore,
  isTabletTokenValid,
  listForDashboardCore,
  listForTabletCore,
  receiveAllItemsCore,
  removeItemCore,
  setItemReceiptForTabletCore,
  updateItemCore,
  updateItemReceiptCore,
  updateOrderCore,
} from "./machiningOrders";

export const verifyMachiningOrders = mutation({
  args: {},
  handler: async (ctx) => {
    const ts = Date.now();
    const orderId = await ctx.db.insert("orders", {
      orderNumber: `TEST-MACH-${ts}`,
      status: "nowe",
      projectType: ["Stolarka aluminiowa"],
      valueNetto: 5000,
      valueVat: 1150,
      valueBrutto: 6150,
      vatRate: 23,
      items: [],
      clientName: "Klient Testowy Obróbka",
      createdAt: ts,
    });

    const supplierId = await ctx.db.insert("suppliers", {
      name: `Podwykonawca Testowy ${ts}`,
      nip: "1234567890",
      nipNormalized: "1234567890",
      isActive: true,
      createdAt: ts,
      updatedAt: ts,
    });

    let machiningOrderId: Awaited<ReturnType<typeof createOrderCore>>["id"] | null = null;

    try {
      // 1. Utwórz zamówienie na obróbkę
      const created = await createOrderCore(ctx, {
        orderId,
        supplierId,
        orderDate: "2026-12-17",
        pickupDate: "2026-12-22",
      });
      machiningOrderId = created.id;

      if (!created.orderNumber.startsWith("OBR/")) {
        throw new Error(`Nieoczekiwany numer zamówienia: ${created.orderNumber}`);
      }

      // 2. Dodaj dwie pozycje, w tym jedną z geometrią CAD JSON
      const sampleCadJson = JSON.stringify({
        nodes: [
          { id: "n1", x: 100, y: 100 },
          { id: "n2", x: 250, y: 100 },
          { id: "n3", x: 250, y: 200 },
        ],
        segmentCustoms: {
          0: { label: "A", lengthMm: 150, showColorSide: true, colorSideOrientation: "above" },
          1: { label: "B", lengthMm: 100 },
        },
        angleCustoms: { 1: { overrideText: "90°" } },
        scaleFactor: 1,
        profileColor: "#dc2626",
        showLegend: true,
      });

      const item1Id = await addItemCore(ctx, {
        machiningOrderId,
        name: "Obróbka ogniomuru",
        quantity: 4,
        lengthMm: 3000,
        materialThickness: "Blacha AL 1.5 mm",
        colorCode: "RAL 7016 MAT",
        cadDataJson: sampleCadJson,
      });

      const item2Id = await addItemCore(ctx, {
        machiningOrderId,
        name: "Parapet zewnętrzny",
        quantity: 2,
        lengthMm: 2450,
        materialThickness: "Blacha AL 2.0 mm",
        colorCode: "RAL 9005",
      });

      // 3. Odczyt przez listForDashboardCore
      const list = await listForDashboardCore(ctx);
      const found = list.find((o) => o._id === machiningOrderId);
      if (!found) throw new Error("Nie znaleziono zamówienia w listForDashboardCore");
      if (found.status !== "do_zamowienia") {
        throw new Error(`Oczekiwano domyślnego statusu 'do_zamowienia', otrzymano '${found.status}'`);
      }
      if (found.items.length !== 2) {
        throw new Error(`Oczekiwano 2 pozycji, otrzymano ${found.items.length}`);
      }
      if (found.resolvedSupplierName !== `Podwykonawca Testowy ${ts}`) {
        throw new Error(`Niepoprawna nazwa podwykonawcy: ${found.resolvedSupplierName}`);
      }
      if (found.crmOrder?.orderNumber !== `TEST-MACH-${ts}`) {
        throw new Error("Brak poprawnego powiązania ze zleceniem CRM");
      }
      if (found.orderDate !== "2026-12-17" || found.pickupDate !== "2026-12-22") {
        throw new Error(`Niepoprawne daty zamówienia: ${found.orderDate} / ${found.pickupDate}`);
      }
      if (found.items[0]!.cadDataJson !== sampleCadJson) {
        throw new Error("cadDataJson nie został poprawnie zapisany/odczytany");
      }
      if (found.totalPieces !== 6 || found.receivedPieces !== 0) {
        throw new Error(`Niepoprawne sumy sztuk: ${found.receivedPieces}/${found.totalPieces}`);
      }

      // 3b. Tablet: zamówienie 'do_zamowienia' NIE może być widoczne ani odbierane
      const tabletBefore = await listForTabletCore(ctx);
      if (tabletBefore.some((o) => o._id === machiningOrderId)) {
        throw new Error("Tablet nie powinien widzieć zamówienia o statusie do_zamowienia");
      }
      let blockedBeforeOrdered = false;
      try {
        await setItemReceiptForTabletCore(ctx, { itemId: item1Id, received: true });
      } catch {
        blockedBeforeOrdered = true;
      }
      if (!blockedBeforeOrdered) {
        throw new Error("Tablet nie powinien móc odebrać pozycji ze statusem do_zamowienia");
      }

      // 3c. Walidacja tokenu dostępu tabletu
      const goodToken = "abcdefghijklmnop1234567890";
      if (!isTabletTokenValid(goodToken, goodToken)) throw new Error("Poprawny token odrzucony");
      if (isTabletTokenValid("zly-token-zly-token-zly-tok", goodToken)) throw new Error("Zły token zaakceptowany");
      if (isTabletTokenValid(undefined, goodToken)) throw new Error("Brak tokenu zaakceptowany");
      if (isTabletTokenValid(goodToken, undefined)) throw new Error("Brak tokenu na serwerze zaakceptowany");
      if (isTabletTokenValid("krotki", "krotki")) throw new Error("Za krótki token zaakceptowany");

      // 4. Edycja pozycji i aktualizacja zamówienia
      await updateItemCore(ctx, {
        itemId: item1Id,
        quantity: 5,
        colorCode: "RAL 7016 STRUKTURA",
        notes: "Opis pozycji: gięcie 90°, folia ochronna",
      });
      const afterNotes = (await listForDashboardCore(ctx)).find(
        (o) => o._id === machiningOrderId
      );
      if (afterNotes?.items.find((i) => i._id === item1Id)?.notes !== "Opis pozycji: gięcie 90°, folia ochronna") {
        throw new Error("Opis pozycji (notes) nie został zapisany");
      }
      await updateOrderCore(ctx, {
        id: machiningOrderId,
        status: "zamowiono",
        orderDate: "2026-12-18",
        externalOrderNumber: "EXT-99",
      });

      // 4b. Tablet: zamówienie 'zamowiono' ma być widoczne z numerowanymi pozycjami, opisem i geometrią CAD
      const tabletAfter = (await listForTabletCore(ctx)).find((o) => o._id === machiningOrderId);
      if (!tabletAfter) throw new Error("Tablet powinien widzieć zamówienie o statusie zamowiono");
      if (tabletAfter.items.length !== 2 || tabletAfter.items[0]!.position !== 1 || tabletAfter.items[1]!.position !== 2) {
        throw new Error("Pozycje na tablecie nie są poprawnie numerowane");
      }
      if (tabletAfter.items[0]!.notes !== "Opis pozycji: gięcie 90°, folia ochronna") {
        throw new Error("Opis pozycji nie jest widoczny na tablecie");
      }
      if (tabletAfter.items[0]!.cadDataJson !== sampleCadJson) {
        throw new Error("Geometria CAD nie jest widoczna na tablecie");
      }
      if (tabletAfter.crmOrder?.orderNumber !== `TEST-MACH-${ts}`) {
        throw new Error("Powiązane zlecenie CRM nie jest widoczne na tablecie");
      }

      // 4c. Tablet: potwierdzenie i cofnięcie odbioru pozycji przez setItemReceiptForTabletCore
      await setItemReceiptForTabletCore(ctx, { itemId: item1Id, received: true });
      const tabletAfterOneReceived = (await listForTabletCore(ctx)).find((o) => o._id === machiningOrderId);
      if (!tabletAfterOneReceived) {
        throw new Error("Zamówienie powinno nadal być widoczne po odbiorze 1 z 2 pozycji");
      }
      if (tabletAfterOneReceived.items[0]!.receivedQuantity !== 5) {
        throw new Error("setItemReceiptForTabletCore(true) nie zapisało odbioru pozycji 1");
      }
      await setItemReceiptForTabletCore(ctx, { itemId: item1Id, received: false });
      const tabletAfterUndo = (await listForTabletCore(ctx)).find((o) => o._id === machiningOrderId);
      if (tabletAfterUndo?.items[0]!.receivedQuantity !== 0) {
        throw new Error("setItemReceiptForTabletCore(false) nie cofnęło odbioru pozycji 1");
      }

      // 5. Rejestracja pełnego odbioru pozycji -> automatyczny status odebrane
      await updateItemReceiptCore(ctx, { itemId: item1Id, receivedQuantity: 5 });
      await updateItemReceiptCore(ctx, { itemId: item2Id, receivedQuantity: 2 });

      const afterReceipt = (await listForDashboardCore(ctx)).find(
        (o) => o._id === machiningOrderId
      );
      if (!afterReceipt) throw new Error("Zamówienie zniknęło po odbiorze");
      if (afterReceipt.status !== "odebrane") {
        throw new Error(`Oczekiwano statusu 'odebrane', otrzymano '${afterReceipt.status}'`);
      }
      if (afterReceipt.receivedPieces !== 7 || afterReceipt.totalPieces !== 7) {
        throw new Error(`Niepoprawny odbiór: ${afterReceipt.receivedPieces}/${afterReceipt.totalPieces}`);
      }

      // 5a. Tablet: zamówienie 'odebrane' ma zniknąć z listy i nie pozwalać na odbiór
      const tabletReceived = await listForTabletCore(ctx);
      if (tabletReceived.some((o) => o._id === machiningOrderId)) {
        throw new Error("Tablet nie powinien widzieć zamówienia o statusie odebrane");
      }
      let blockedAfterReceived = false;
      try {
        await setItemReceiptForTabletCore(ctx, { itemId: item1Id, received: false });
      } catch {
        blockedAfterReceived = true;
      }
      if (!blockedAfterReceived) {
        throw new Error("Tablet nie powinien modyfikować zamówienia o statusie odebrane");
      }

      // 5b. Zbiorcze cofnięcie i ponowny odbiór przez receiveAllItemsCore
      await receiveAllItemsCore(ctx, { machiningOrderId, received: false });
      const afterResetAll = (await listForDashboardCore(ctx)).find(
        (o) => o._id === machiningOrderId
      );
      if (!afterResetAll || afterResetAll.receivedPieces !== 0 || afterResetAll.status !== "do_odbioru") {
        throw new Error("receiveAllItemsCore(false) nie cofnęło odbioru poprawnie");
      }

      await receiveAllItemsCore(ctx, { machiningOrderId, received: true });
      const afterReceiveAll = (await listForDashboardCore(ctx)).find(
        (o) => o._id === machiningOrderId
      );
      if (!afterReceiveAll || afterReceiveAll.receivedPieces !== 7 || afterReceiveAll.status !== "odebrane") {
        throw new Error("receiveAllItemsCore(true) nie oznaczyło wszystkich pozycji jako odebrane");
      }

      // 6. Usunięcie pojedynczej pozycji
      await removeItemCore(ctx, item2Id);
      const afterRemoveItem = (await listForDashboardCore(ctx)).find(
        (o) => o._id === machiningOrderId
      );
      if (!afterRemoveItem || afterRemoveItem.items.length !== 1) {
        throw new Error("Usunięcie pozycji nie powiodło się");
      }

      // 7. Usunięcie całego zamówienia kaskadowo
      await deleteOrderCore(ctx, machiningOrderId);
      machiningOrderId = null;

      const remainingItems = await ctx.db
        .query("machiningOrderItems")
        .withIndex("by_machiningOrder", (q) => q.eq("machiningOrderId", created.id))
        .collect();
      if (remainingItems.length !== 0) {
        throw new Error("Po usunięciu zamówienia pozostały osierocone pozycje");
      }

      return { ok: true, orderNumber: created.orderNumber };
    } finally {
      if (machiningOrderId) {
        await deleteOrderCore(ctx, machiningOrderId);
      }
      await ctx.db.delete(supplierId);
      await ctx.db.delete(orderId);
    }
  },
});
