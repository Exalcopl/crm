import { mutation } from "./_generated/server";
import {
  addItemCore,
  createManualCore,
  listForDashboardCore,
  removeCore,
  removeItemCore,
  toggleItemPickedUpCore,
  toggleOrderPickedUpCore,
  updateExpectedPickupDateCore,
  upsertFromOcrCore,
} from "./orderMaterialOrders";

export const verifyOrderMaterialOrders = mutation({
  args: {},
  handler: async (ctx) => {
    const orderId = await ctx.db.insert("orders", {
      orderNumber: `TEST-MAT-ORD-${Date.now()}`,
      status: "nowe",
      projectType: ["Stolarka aluminiowa"],
      valueNetto: 10000,
      valueVat: 2300,
      valueBrutto: 12300,
      vatRate: 23,
      items: [],
      clientName: "Klient Testowy Material Orders",
      createdAt: Date.now(),
    });

    try {
      // 1. Insert via upsertFromOcrCore
      const first = await upsertFromOcrCore(ctx, {
        orderId,
        fileItemId: "sp-file-test-001",
        fileName: "ZM_GLASS_0007.pdf",
        orderNumber: "ZM_GLASS 0007/12/2026/SGG Lubartów",
        documentDate: "07.12.2026",
        supplierName: "SGG Lubartów",
        materialName: "33.1/14Ar/33.1TM ramka Ciepła Czarna",
        thicknessLabel: "24 mm",
        items: [
          {
            lp: 1,
            widthMm: 804,
            heightMm: 1876,
            quantity: 1,
            areaUnitM2: 1.51,
            areaTotalM2: 1.51,
            weightTotalKg: 46.13,
            pricePerM2: 290,
            pricePerUnit: 437.41,
            priceTotal: 437.41,
            glassPosition: "ST-260806724-produkcja:1:2",
          },
          {
            lp: 2,
            widthMm: 855,
            heightMm: 1802,
            quantity: 2,
            areaUnitM2: 1.54,
            areaTotalM2: 3.08,
            weightTotalKg: 94.23,
            pricePerM2: 290,
            pricePerUnit: 446.81,
            priceTotal: 893.61,
            glassPosition: "ST-260806724-produkcja:1:4",
          },
        ],
      });

      const doc1 = await ctx.db.get(first.id);
      if (!doc1 || doc1.items.length !== 2 || doc1.totals.priceTotal !== 1331.02) {
        throw new Error("Niepoprawny zapis lub suma orderMaterialOrders po pierwszym OCR.");
      }
      if (doc1.pickedUp !== false) {
        throw new Error("Nowe zamówienie nie powinno być oznaczone jako pickedUp=true.");
      }

      // 1b. Update expectedPickupDate before re-upsert
      await updateExpectedPickupDateCore(
        ctx,
        { id: first.id, expectedPickupDate: "2026-12-20" },
        null
      );

      // 2. Toggle single item pickedUp -> order remains pickedUp=false (czesciowo)
      await toggleItemPickedUpCore(ctx, { id: first.id, lp: 1 });
      const doc2 = await ctx.db.get(first.id);
      if (
        !doc2 ||
        doc2.items[0].pickedUp !== true ||
        doc2.items[1].pickedUp !== false ||
        doc2.pickedUp !== false ||
        doc2.expectedPickupDate !== "2026-12-20"
      ) {
        throw new Error("Przełączenie pojedynczej pozycji lub aktualizacja daty nie zadziałały poprawnie.");
      }

      // 3. Re-upsert same fileItemId -> no duplicate, pickedUp on lp=1 + expectedPickupDate preserved
      const second = await upsertFromOcrCore(ctx, {
        orderId,
        fileItemId: "sp-file-test-001",
        fileName: "ZM_GLASS_0007.pdf",
        orderNumber: "ZM_GLASS 0007/12/2026/SGG Lubartów",
        documentDate: "07.12.2026",
        supplierName: "SGG Lubartów",
        materialName: "33.1/14Ar/33.1TM ramka Ciepła Czarna",
        thicknessLabel: "24 mm",
        items: [
          {
            lp: 1,
            widthMm: 804,
            heightMm: 1876,
            quantity: 1,
            areaUnitM2: 1.51,
            areaTotalM2: 1.51,
            weightTotalKg: 46.13,
            pricePerM2: 290,
            pricePerUnit: 437.41,
            priceTotal: 437.41,
            glassPosition: "ST-260806724-produkcja:1:2",
          },
          {
            lp: 2,
            widthMm: 855,
            heightMm: 1802,
            quantity: 2,
            areaUnitM2: 1.54,
            areaTotalM2: 3.08,
            weightTotalKg: 94.23,
            pricePerM2: 290,
            pricePerUnit: 446.81,
            priceTotal: 893.61,
            glassPosition: "ST-260806724-produkcja:1:4",
          },
        ],
      });

      if (!second.updated || second.id !== first.id) {
        throw new Error("Ponowny OCR tego samego fileItemId powinien zaktualizować istniejący rekord.");
      }
      const doc3 = await ctx.db.get(first.id);
      if (
        !doc3 ||
        doc3.items[0].pickedUp !== true ||
        doc3.items[1].pickedUp !== false ||
        doc3.expectedPickupDate !== "2026-12-20"
      ) {
        throw new Error("Ponowny OCR nie zachował daty odbioru lub pickedUp dla istniejących pozycji.");
      }

      // 3b. Verify listForDashboardCore reflects partial pickup ("czesciowo")
      const dashPartial = await listForDashboardCore(ctx);
      const partialGroup = dashPartial.find((g) => g._id === orderId);
      if (
        !partialGroup ||
        partialGroup.materialOrders.length !== 1 ||
        partialGroup.materialOrders[0]!.pickupStatus !== "czesciowo" ||
        partialGroup.materialOrders[0]!.pickedPieces !== 1 ||
        partialGroup.materialOrders[0]!.totalPieces !== 3 ||
        partialGroup.materialOrders[0]!.expectedPickupDate !== "2026-12-20"
      ) {
        throw new Error("listForDashboardCore nie zwróciło poprawnego statusu częściowego odbioru.");
      }

      // 4. Bulk toggle order pickedUp=true -> all items become pickedUp=true ("odebrane")
      await toggleOrderPickedUpCore(ctx, { id: first.id, pickedUp: true });
      const doc4 = await ctx.db.get(first.id);
      if (!doc4 || !doc4.pickedUp || !doc4.items.every((it) => it.pickedUp)) {
        throw new Error("Zbiorcze oznaczenie Odebrano nie zaktualizowało wszystkich pozycji.");
      }

      const dashFull = await listForDashboardCore(ctx);
      const fullGroup = dashFull.find((g) => g._id === orderId);
      if (
        !fullGroup ||
        fullGroup.pickedOrdersCount !== 1 ||
        fullGroup.materialOrders[0]!.pickupStatus !== "odebrane"
      ) {
        throw new Error("listForDashboardCore nie zwróciło poprawnego statusu pełnego odbioru.");
      }

      // 5. Remove OCR order
      await removeCore(ctx, { id: first.id });
      const deleted = await ctx.db.get(first.id);
      if (deleted !== null) {
        throw new Error("Usunięcie zamówienia nie powiodło się.");
      }

      // 6. Manual order creation + status/date defaults + archived order exclusion
      const archivedOrderId = await ctx.db.insert("orders", {
        orderNumber: `TEST-MAT-ARCH-${Date.now()}`,
        status: "gotowe",
        archived: true,
        valueNetto: 1000,
        valueVat: 230,
        valueBrutto: 1230,
        vatRate: 23,
        items: [],
        clientName: "Klient Zarchiwizowany",
        createdAt: Date.now(),
      });

      try {
        const archivedMatId = await createManualCore(
          ctx,
          {
            orderId: archivedOrderId,
            materialName: "Szyby archiwalne",
            supplierName: "Dostawca Arch",
          },
          null
        );

        const manualId = await createManualCore(
          ctx,
          {
            orderId,
            materialName: "Dodatki montażowe i usługi",
            supplierName: "Dostawca Własny",
            expectedPickupDate: "2026-12-22",
          },
          null
        );
        const lp1 = await addItemCore(ctx, {
          id: manualId,
          description: "Obróbka blacharska niestandardowa RAL 7016",
          unit: "kpl.",
          quantity: 2,
          pricePerUnit: 300,
          priceTotal: 600,
        });
        const lp2 = await addItemCore(ctx, {
          id: manualId,
          description: "Usługa transportu HDS",
          unit: "usł.",
          quantity: 1,
          pricePerUnit: 150,
          priceTotal: 150,
        });

        const manualDoc = await ctx.db.get(manualId);
        if (
          !manualDoc ||
          manualDoc.sourceType !== "manual" ||
          manualDoc.expectedPickupDate !== "2026-12-22" ||
          lp1 !== 1 ||
          lp2 !== 2 ||
          manualDoc.items.length !== 2 ||
          manualDoc.items[0].description !== "Obróbka blacharska niestandardowa RAL 7016" ||
          manualDoc.items[0].unit !== "kpl." ||
          manualDoc.items[0].glassPosition !== undefined ||
          manualDoc.totals.quantity !== 3 ||
          manualDoc.totals.areaTotalM2 !== 0 ||
          manualDoc.totals.priceTotal !== 750
        ) {
          throw new Error("Ręczne dodanie zamówienia lub unikalnej pozycji nie zapisało się poprawnie.");
        }

        // Verify invalid date format throws
        let threwInvalidDate = false;
        try {
          await updateExpectedPickupDateCore(
            ctx,
            { id: manualId, expectedPickupDate: "22-12-2026" },
            null
          );
        } catch {
          threwInvalidDate = true;
        }
        if (!threwInvalidDate) {
          throw new Error("Walidacja nie odrzuciła błędnego formatu daty (DD-MM-RRRR).");
        }

        // Verify dashboard excludes archived order & returns manual order with 'oczekuje'
        const dashManual = await listForDashboardCore(ctx);
        if (dashManual.some((g) => g._id === archivedOrderId)) {
          throw new Error("listForDashboardCore nie powinno zwracać zamówień ze zarchiwizowanych zleceń.");
        }
        const activeManualGroup = dashManual.find((g) => g._id === orderId);
        if (
          !activeManualGroup ||
          activeManualGroup.materialOrders[0]!.pickupStatus !== "oczekuje"
        ) {
          throw new Error("listForDashboardCore nie zwróciło statusu 'oczekuje' dla ręcznego zamówienia.");
        }

        // 7. Verify productionStartDate resolution on Dashboard:
        // 7a. Order-level productionStartDate without stages
        await ctx.db.patch(orderId, { productionStartDate: "2026-12-28" });
        const dashOrderDateNoStages = await listForDashboardCore(ctx);
        const groupNoStages = dashOrderDateNoStages.find((g) => g._id === orderId);
        if (
          !groupNoStages ||
          groupNoStages.hasStages !== false ||
          groupNoStages.nearestProductionStartDate !== "2026-12-28"
        ) {
          throw new Error(
            "listForDashboardCore nie pobrało order.productionStartDate dla zlecenia bez etapów."
          );
        }

        // 7b. Order-level productionStartDate WITH stage that has NO productionStartDate
        const stageId = await ctx.db.insert("orderProductionStages", {
          orderId,
          name: "Etap 1",
          color: "#0ea5e9",
          order: 0,
          itemLps: [],
          createdAt: Date.now(),
        });
        try {
          const dashStageWithoutDate = await listForDashboardCore(ctx);
          const groupStageNoDate = dashStageWithoutDate.find((g) => g._id === orderId);
          if (
            !groupStageNoDate ||
            groupStageNoDate.hasStages !== true ||
            groupStageNoDate.nearestProductionStartDate !== "2026-12-28"
          ) {
            throw new Error(
              "listForDashboardCore nie użyło fallbacku do order.productionStartDate gdy etap nie ma daty."
            );
          }

          // 7c. Stage WITH explicit productionStartDate overrides order-level fallback
          await ctx.db.patch(stageId, { productionStartDate: "2026-12-24" });
          const dashStageWithDate = await listForDashboardCore(ctx);
          const groupStageWithDate = dashStageWithDate.find((g) => g._id === orderId);
          if (
            !groupStageWithDate ||
            groupStageWithDate.nearestProductionStartDate !== "2026-12-24"
          ) {
            throw new Error(
              "listForDashboardCore nie zwróciło daty produkcji z etapu, gdy etap ma ustawioną datę."
            );
          }
        } finally {
          await ctx.db.delete(stageId);
        }

        // 8. Verify sorting order on Dashboard: earliest production date at the top, missing production date at the bottom
        // Currently `orderId` has productionStartDate = "2026-12-28" and manualId has expectedPickupDate = "2026-12-22".
        // Create `earlierProdOrderId` with earlier productionStartDate ("2026-12-12") and NO expectedPickupDate,
        // plus `noProdOrderId` with NO productionStartDate and early expectedPickupDate ("2026-12-10").
        const earlierProdOrderId = await ctx.db.insert("orders", {
          orderNumber: `TEST-MAT-EARLY-PROD-${Date.now()}`,
          status: "produkcja",
          productionStartDate: "2026-12-12",
          valueNetto: 500,
          valueVat: 115,
          valueBrutto: 615,
          vatRate: 23,
          items: [],
          clientName: "Klient Wcześniejsza Produkcja",
          createdAt: Date.now(),
        });
        const noProdOrderId = await ctx.db.insert("orders", {
          orderNumber: `TEST-MAT-NO-PROD-${Date.now()}`,
          status: "nowe",
          valueNetto: 500,
          valueVat: 115,
          valueBrutto: 615,
          vatRate: 23,
          items: [],
          clientName: "Klient Brak Daty Produkcji",
          createdAt: Date.now(),
        });
        try {
          const earlierMatId = await createManualCore(
            ctx,
            {
              orderId: earlierProdOrderId,
              materialName: "Szyba pilna na produkcję",
              supplierName: "Dostawca Pilny",
            },
            null
          );
          const noProdMatId = await createManualCore(
            ctx,
            {
              orderId: noProdOrderId,
              materialName: "Szyba bez daty produkcji",
              supplierName: "Dostawca Bez Daty",
              expectedPickupDate: "2026-12-10",
            },
            null
          );

          const sortedDash = await listForDashboardCore(ctx);
          const idxEarlierProd = sortedDash.findIndex((g) => g._id === earlierProdOrderId);
          const idxLaterProd = sortedDash.findIndex((g) => g._id === orderId);
          const idxNoProd = sortedDash.findIndex((g) => g._id === noProdOrderId);

          if (
            idxEarlierProd === -1 ||
            idxLaterProd === -1 ||
            idxNoProd === -1 ||
            !(idxEarlierProd < idxLaterProd && idxLaterProd < idxNoProd)
          ) {
            throw new Error(
              `Nieprawidłowa kolejność sortowania wg daty produkcji: idxEarlierProd=${idxEarlierProd}, idxLaterProd=${idxLaterProd}, idxNoProd=${idxNoProd}`
            );
          }

          await removeCore(ctx, { id: earlierMatId });
          await removeCore(ctx, { id: noProdMatId });
        } finally {
          for (const extraOrderId of [earlierProdOrderId, noProdOrderId]) {
            const extraActs = await ctx.db
              .query("orderActivity")
              .withIndex("by_order", (q) => q.eq("orderId", extraOrderId))
              .collect();
            for (const a of extraActs) await ctx.db.delete(a._id);
            await ctx.db.delete(extraOrderId);
          }
        }

        // Clear expectedPickupDate
        await updateExpectedPickupDateCore(ctx, { id: manualId, expectedPickupDate: null }, null);
        const clearedDateDoc = await ctx.db.get(manualId);
        if (!clearedDateDoc || clearedDateDoc.expectedPickupDate !== undefined) {
          throw new Error("Wyczyszczenie przewidywanej daty odbioru nie zadziałało.");
        }

        await removeItemCore(ctx, { id: manualId, lp: 1 });
        const manualAfterRemove = await ctx.db.get(manualId);
        if (
          !manualAfterRemove ||
          manualAfterRemove.items.length !== 1 ||
          manualAfterRemove.totals.priceTotal !== 150
        ) {
          throw new Error("Usunięcie pozycji nie zaktualizowało poprawnie sum.");
        }

        await removeCore(ctx, { id: manualId });
        await removeCore(ctx, { id: archivedMatId });
      } finally {
        const archActs = await ctx.db
          .query("orderActivity")
          .withIndex("by_order", (q) => q.eq("orderId", archivedOrderId))
          .collect();
        for (const a of archActs) await ctx.db.delete(a._id);
        await ctx.db.delete(archivedOrderId);
      }

      return {
        ok: true,
        message:
          "Wszystkie asercje orderMaterialOrders (fallback + sortowanie od najwcześniejszej daty produkcji) przeszły pomyślnie.",
      };
    } finally {
      // Clean up temporary records
      const leftOrders = await ctx.db
        .query("orderMaterialOrders")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const m of leftOrders) {
        await ctx.db.delete(m._id);
      }
      const acts = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const a of acts) {
        await ctx.db.delete(a._id);
      }
      await ctx.db.delete(orderId);
    }
  },
});
