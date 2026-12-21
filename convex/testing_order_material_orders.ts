import { mutation } from "./_generated/server";
import {
  addItemCore,
  computeMaterialOrderReceiptSummary,
  createManualCore,
  listBlachyForTabletCore,
  listForDashboardCore,
  removeCore,
  removeItemCore,
  setBlachyItemPickedUpForTabletCore,
  setBlachyOrderPickedUpForTabletCore,
  toggleItemPickedUpCore,
  toggleOrderPickedUpCore,
  updateExpectedPickupDateCore,
  updateOrderStatusCore,
  upsertFromOcrCore,
} from "./orderMaterialOrders";
import { setStageMaterialOrderItemsCore } from "./orderProductionStages";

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

        // 7d. Stage-linked material order items timing on Dashboard
        const st1Id = await ctx.db.insert("orderProductionStages", {
          orderId,
          name: "ETAP 1",
          color: "#0ea5e9",
          order: 0,
          itemLps: [],
          productionStartDate: "2026-11-25",
          createdAt: Date.now(),
        });
        const st2Id = await ctx.db.insert("orderProductionStages", {
          orderId,
          name: "ETAP 2",
          color: "#10b981",
          order: 1,
          itemLps: [],
          productionStartDate: "2026-12-24",
          createdAt: Date.now(),
        });
        const st3NoDateId = await ctx.db.insert("orderProductionStages", {
          orderId,
          name: "ETAP 3",
          color: "#f59e0b",
          order: 2,
          itemLps: [],
          createdAt: Date.now(),
        });
        let tempPickedStage1OrderId: typeof manualId | null = null;
        try {
          // 7d-1: Pozycje zamówienia przypisane wyłącznie do ETAP 2 -> ignoruje wcześniejszy ETAP 1
          await setStageMaterialOrderItemsCore(
            ctx,
            {
              id: st2Id,
              items: [
                { materialOrderId: manualId, lp: 1 },
                { materialOrderId: manualId, lp: 2 },
              ],
            },
            null
          );
          const dashOnlyStage2 = await listForDashboardCore(ctx);
          const grpOnlyStage2 = dashOnlyStage2.find((g) => g._id === orderId);
          if (
            !grpOnlyStage2 ||
            grpOnlyStage2.nearestProductionStartDate !== "2026-12-24" ||
            grpOnlyStage2.nearestProductionStage?.name !== "ETAP 2" ||
            grpOnlyStage2.materialOrders[0]?.nearestProductionStartDate !== "2026-12-24" ||
            grpOnlyStage2.materialOrders[0]?.nearestProductionStage?.name !== "ETAP 2"
          ) {
            throw new Error(
              "7d-1: Dashboard nie wyliczył daty produkcji z przypisanego ETAP 2 (zamiast niepowiązanego ETAP 1)."
            );
          }

          // 7d-2: Lp. 1 w ETAP 1 (2026-12-11) i Lp. 2 w ETAP 2 (2026-12-24) + przesunięcie po częściowym odbiorze Lp. 1
          await ctx.db.patch(st1Id, { productionStartDate: "2026-12-11" });
          await setStageMaterialOrderItemsCore(
            ctx,
            { id: st1Id, items: [{ materialOrderId: manualId, lp: 1 }] },
            null
          );
          const dashSplitBothPending = await listForDashboardCore(ctx);
          const grpSplitPending = dashSplitBothPending.find((g) => g._id === orderId);
          const splitItems = grpSplitPending?.materialOrders[0]?.items ?? [];
          if (
            !grpSplitPending ||
            grpSplitPending.nearestProductionStartDate !== "2026-12-11" ||
            grpSplitPending.nearestProductionStage?.name !== "ETAP 1" ||
            grpSplitPending.materialOrders[0]?.linkedStages.length !== 2 ||
            splitItems.length !== 2 ||
            splitItems[0]?.stage?.name !== "ETAP 1" ||
            splitItems[0]?.timingDate !== "2026-12-11" ||
            splitItems[1]?.stage?.name !== "ETAP 2" ||
            splitItems[1]?.timingDate !== "2026-12-24"
          ) {
            throw new Error(
              "7d-2a: Gdy obie pozycje z różnych etapów są nieodebrane, powinien decydować wcześniejszy ETAP 1 i każda pozycja powinna zwracać swój etap."
            );
          }

          await toggleItemPickedUpCore(ctx, { id: manualId, lp: 1 });
          const dashAfterLp1Picked = await listForDashboardCore(ctx);
          const grpAfterLp1Picked = dashAfterLp1Picked.find((g) => g._id === orderId);
          const afterItems = grpAfterLp1Picked?.materialOrders[0]?.items ?? [];
          if (
            !grpAfterLp1Picked ||
            grpAfterLp1Picked.nearestProductionStartDate !== "2026-12-24" ||
            grpAfterLp1Picked.nearestProductionStage?.name !== "ETAP 2" ||
            grpAfterLp1Picked.materialOrders[0]?.nearestProductionStartDate !== "2026-12-24" ||
            grpAfterLp1Picked.materialOrders[0]?.nearestProductionStage?.name !== "ETAP 2" ||
            afterItems[0]?.pickupStatus !== "odebrane" ||
            afterItems[1]?.pickupStatus !== "oczekuje"
          ) {
            throw new Error(
              "7d-2b: Po odebraniu pozycji z ETAP 1 timing powinien przesunąć się na oczekujący ETAP 2."
            );
          }
          // Przywróć lp=1 jako nieodebrane
          await toggleItemPickedUpCore(ctx, { id: manualId, lp: 1 });

          // 7d-3: Pozycje przypisane do ETAP 3 bez zaplanowanej daty -> brak fałszywego fallbacku do ETAP 1 / zlecenia
          await setStageMaterialOrderItemsCore(
            ctx,
            {
              id: st3NoDateId,
              items: [
                { materialOrderId: manualId, lp: 1 },
                { materialOrderId: manualId, lp: 2 },
              ],
            },
            null
          );
          const dashAssignedNoDate = await listForDashboardCore(ctx);
          const grpAssignedNoDate = dashAssignedNoDate.find((g) => g._id === orderId);
          if (
            !grpAssignedNoDate ||
            grpAssignedNoDate.nearestProductionStartDate !== undefined ||
            grpAssignedNoDate.nearestProductionStage?.name !== "ETAP 3" ||
            grpAssignedNoDate.materialOrders[0]?.nearestProductionStartDate !== undefined ||
            grpAssignedNoDate.materialOrders[0]?.nearestProductionStage?.name !== "ETAP 3"
          ) {
            throw new Error(
              "7d-3: Pozycje przypisane do ETAP 3 bez daty nie powinny dziedziczyć daty z innego etapu ani ogólnej daty zlecenia."
            );
          }

          // 7d-4: Drugie zamówienie w ETAP 1 (2026-11-25) już odebrane, a manualId w ETAP 2 (2026-12-24) oczekuje
          await ctx.db.patch(st1Id, { productionStartDate: "2026-11-25" });
          await setStageMaterialOrderItemsCore(
            ctx,
            {
              id: st2Id,
              items: [
                { materialOrderId: manualId, lp: 1 },
                { materialOrderId: manualId, lp: 2 },
              ],
            },
            null
          );
          tempPickedStage1OrderId = await createManualCore(
            ctx,
            {
              orderId,
              materialName: "Szyby Etap 1 odebrane",
              supplierName: "Dostawca Etap 1",
            },
            null
          );
          await addItemCore(ctx, {
            id: tempPickedStage1OrderId,
            description: "Szyba odebrana Etap 1",
            quantity: 1,
            priceTotal: 200,
          });
          await setStageMaterialOrderItemsCore(
            ctx,
            { id: st1Id, items: [{ materialOrderId: tempPickedStage1OrderId, lp: 1 }] },
            null
          );
          await toggleOrderPickedUpCore(ctx, { id: tempPickedStage1OrderId, pickedUp: true });

          const dashMixedOrders = await listForDashboardCore(ctx);
          const grpMixedOrders = dashMixedOrders.find((g) => g._id === orderId);
          if (
            !grpMixedOrders ||
            grpMixedOrders.nearestProductionStartDate !== "2026-12-24" ||
            grpMixedOrders.nearestProductionStage?.name !== "ETAP 2" ||
            grpMixedOrders.nearestTimingKind !== "production" ||
            grpMixedOrders.materialOrders[0]?._id !== manualId ||
            grpMixedOrders.materialOrders[1]?._id !== tempPickedStage1OrderId
          ) {
            throw new Error(
              "7d-4: Odebrane zamówienie z ETAP 1 nie powinno nadpisywać timingu oczekującego zamówienia z ETAP 2."
            );
          }

          // 7d-5: Etap z Odbiorem (deliveryDate) bez Montażu i bez Produkcji -> liczy dni do odbioru
          await ctx.db.patch(st3NoDateId, { deliveryDate: "2026-12-18" });
          await setStageMaterialOrderItemsCore(
            ctx,
            {
              id: st3NoDateId,
              items: [
                { materialOrderId: manualId, lp: 1 },
                { materialOrderId: manualId, lp: 2 },
              ],
            },
            null
          );
          const dashStageDeliveryOnly = await listForDashboardCore(ctx);
          const grpStageDeliveryOnly = dashStageDeliveryOnly.find((g) => g._id === orderId);
          if (
            !grpStageDeliveryOnly ||
            grpStageDeliveryOnly.nearestProductionStartDate !== "2026-12-18" ||
            grpStageDeliveryOnly.nearestTimingKind !== "delivery" ||
            grpStageDeliveryOnly.nearestProductionStage?.name !== "ETAP 3" ||
            grpStageDeliveryOnly.materialOrders[0]?.nearestProductionStartDate !== "2026-12-18" ||
            grpStageDeliveryOnly.materialOrders[0]?.nearestTimingKind !== "delivery"
          ) {
            throw new Error(
              "7d-5: Etap z Odbiorem bez Montażu i Produkcji powinien zwracać timing do odbioru."
            );
          }

          // 7d-6: Etap ma Odbiór ORAZ Montaż (brak Produkcji) -> NIE używa Odbioru
          await ctx.db.patch(st3NoDateId, {
            assemblyStartDate: "2026-12-21",
            assemblyEndDate: "2026-12-22",
          });
          const dashStageDeliveryWithAsm = await listForDashboardCore(ctx);
          const grpStageDeliveryWithAsm = dashStageDeliveryWithAsm.find(
            (g) => g._id === orderId
          );
          if (
            !grpStageDeliveryWithAsm ||
            grpStageDeliveryWithAsm.nearestProductionStartDate !== undefined ||
            grpStageDeliveryWithAsm.nearestTimingKind !== undefined
          ) {
            throw new Error(
              "7d-6: Etap z Odbiorem i Montażem (bez Produkcji) nie powinien używać daty odbioru."
            );
          }

          // 7d-7: Etap ma Produkcję i Odbiór (bez Montażu) -> Produkcja ma pierwszeństwo
          await ctx.db.patch(st3NoDateId, {
            assemblyStartDate: undefined,
            assemblyEndDate: undefined,
            productionStartDate: "2026-12-14",
          });
          const dashStageProdOverDelivery = await listForDashboardCore(ctx);
          const grpStageProdOverDelivery = dashStageProdOverDelivery.find(
            (g) => g._id === orderId
          );
          if (
            !grpStageProdOverDelivery ||
            grpStageProdOverDelivery.nearestProductionStartDate !== "2026-12-14" ||
            grpStageProdOverDelivery.nearestTimingKind !== "production"
          ) {
            throw new Error(
              "7d-7: Gdy etap ma zarówno Produkcję jak i Odbiór (bez Montażu), Produkcja powinna mieć pierwszeństwo."
            );
          }

          // 7d-8: Pozycje wewnątrz zamówienia sortowane wg kolejności etapów (Etap 1 przed Etap 2, nieprzypisane na końcu)
          await addItemCore(ctx, {
            id: manualId,
            description: "Pozycja nieprzypisana",
            quantity: 1,
            priceTotal: 10,
          });
          await setStageMaterialOrderItemsCore(
            ctx,
            { id: st2Id, items: [{ materialOrderId: manualId, lp: 1 }] },
            null
          );
          await setStageMaterialOrderItemsCore(
            ctx,
            { id: st1Id, items: [{ materialOrderId: manualId, lp: 2 }] },
            null
          );
          const dashSortedByStage = await listForDashboardCore(ctx);
          const grpSortedByStage = dashSortedByStage.find((g) => g._id === orderId);
          const sortedLps = (grpSortedByStage?.materialOrders[0]?.items ?? []).map(
            (i) => i.lp
          );
          if (
            sortedLps.length !== 3 ||
            sortedLps[0] !== 2 ||
            sortedLps[1] !== 1 ||
            sortedLps[2] !== 3
          ) {
            throw new Error(
              `7d-8: Pozycje nie są posortowane etapami (oczekiwano [2, 1, 3], otrzymano [${sortedLps.join(", ")}]).`
            );
          }
          await removeItemCore(ctx, { id: manualId, lp: 3 });
        } finally {
          if (tempPickedStage1OrderId) {
            await removeCore(ctx, { id: tempPickedStage1OrderId });
          }
          await ctx.db.delete(st1Id);
          await ctx.db.delete(st2Id);
          await ctx.db.delete(st3NoDateId);
        }

        // 7e. Fallback na poziomie zlecenia (bez etapów): Odbiór bez Produkcji i Montażu
        const deliveryOrderOnlyId = await ctx.db.insert("orders", {
          orderNumber: `TEST-MAT-DELIVERY-ORDER-${Date.now()}`,
          status: "nowe",
          deliveryDate: "2026-12-16",
          valueNetto: 500,
          valueVat: 115,
          valueBrutto: 615,
          vatRate: 23,
          items: [],
          clientName: "Klient Odbiór Zlecenia",
          createdAt: Date.now(),
        });
        try {
          const matDelId = await createManualCore(
            ctx,
            {
              orderId: deliveryOrderOnlyId,
              materialName: "Szyba odbiór zlecenia",
              supplierName: "Dostawca Odbiór",
            },
            null
          );
          const dashOrderDel = await listForDashboardCore(ctx);
          const grpOrderDel = dashOrderDel.find((g) => g._id === deliveryOrderOnlyId);
          if (
            !grpOrderDel ||
            grpOrderDel.nearestProductionStartDate !== "2026-12-16" ||
            grpOrderDel.nearestTimingKind !== "delivery"
          ) {
            throw new Error(
              "7e-1: Zlecenie bez etapów z Odbiorem (bez Produkcji i Montażu) powinno zwracać timing do odbioru."
            );
          }
          // Dodanie Montażu na zleceniu wyłącza fallback do Odbioru
          await ctx.db.patch(deliveryOrderOnlyId, { assemblyStartDate: "2026-12-19" });
          const dashOrderDelAsm = await listForDashboardCore(ctx);
          const grpOrderDelAsm = dashOrderDelAsm.find(
            (g) => g._id === deliveryOrderOnlyId
          );
          if (
            !grpOrderDelAsm ||
            grpOrderDelAsm.nearestProductionStartDate !== undefined ||
            grpOrderDelAsm.nearestTimingKind !== undefined
          ) {
            throw new Error(
              "7e-2: Zlecenie z Odbiorem i Montażem (bez Produkcji) nie powinno używać daty odbioru."
            );
          }
          await removeCore(ctx, { id: matDelId });
        } finally {
          const delActs = await ctx.db
            .query("orderActivity")
            .withIndex("by_order", (q) => q.eq("orderId", deliveryOrderOnlyId))
            .collect();
          for (const a of delActs) await ctx.db.delete(a._id);
          await ctx.db.delete(deliveryOrderOnlyId);
        }

        // 8. Verify sorting order on Dashboard relative to today ("2026-12-09"):
        // 1) Upcoming closest ("2026-12-11" = za 2 dni)
        // 2) Upcoming further ("2026-12-28" = za 19 dni, on `orderId`)
        // 3) Past recent ("2026-11-27" = 12 dni temu)
        // 4) Past older ("2026-10-26" = 44 dni temu)
        // 5) Missing production date (brak daty prod.)
        const upcomingSoonOrderId = await ctx.db.insert("orders", {
          orderNumber: `TEST-MAT-UPCOMING-2D-${Date.now()}`,
          status: "produkcja",
          productionStartDate: "2026-12-11",
          valueNetto: 500,
          valueVat: 115,
          valueBrutto: 615,
          vatRate: 23,
          items: [],
          clientName: "Klient Za 2 Dni",
          createdAt: Date.now(),
        });
        const pastRecentOrderId = await ctx.db.insert("orders", {
          orderNumber: `TEST-MAT-PAST-12D-${Date.now()}`,
          status: "produkcja",
          productionStartDate: "2026-11-27",
          valueNetto: 500,
          valueVat: 115,
          valueBrutto: 615,
          vatRate: 23,
          items: [],
          clientName: "Klient 12 Dni Temu",
          createdAt: Date.now(),
        });
        const pastOldOrderId = await ctx.db.insert("orders", {
          orderNumber: `TEST-MAT-PAST-44D-${Date.now()}`,
          status: "produkcja",
          productionStartDate: "2026-10-26",
          valueNetto: 500,
          valueVat: 115,
          valueBrutto: 615,
          vatRate: 23,
          items: [],
          clientName: "Klient 44 Dni Temu",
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
        const extraOrderIds = [
          upcomingSoonOrderId,
          pastRecentOrderId,
          pastOldOrderId,
          noProdOrderId,
        ];
        try {
          const matSoonId = await createManualCore(
            ctx,
            {
              orderId: upcomingSoonOrderId,
              materialName: "Szyba za 2 dni",
              supplierName: "Dostawca Pilny",
            },
            null
          );
          const matPast12Id = await createManualCore(
            ctx,
            {
              orderId: pastRecentOrderId,
              materialName: "Szyba 12 dni temu",
              supplierName: "Dostawca 12",
            },
            null
          );
          const matPast44Id = await createManualCore(
            ctx,
            {
              orderId: pastOldOrderId,
              materialName: "Szyba 44 dni temu",
              supplierName: "Dostawca 44",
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
          const idxSoon = sortedDash.findIndex((g) => g._id === upcomingSoonOrderId);
          const idxLater = sortedDash.findIndex((g) => g._id === orderId);
          const idxPast12 = sortedDash.findIndex((g) => g._id === pastRecentOrderId);
          const idxPast44 = sortedDash.findIndex((g) => g._id === pastOldOrderId);
          const idxNoProd = sortedDash.findIndex((g) => g._id === noProdOrderId);

          if (
            idxSoon === -1 ||
            idxLater === -1 ||
            idxPast12 === -1 ||
            idxPast44 === -1 ||
            idxNoProd === -1 ||
            !(
              idxPast44 < idxPast12 &&
              idxPast12 < idxSoon &&
              idxSoon < idxLater &&
              idxLater < idxNoProd
            )
          ) {
            throw new Error(
              `Nieprawidłowa kolejność sortowania kalendarzowego wg daty produkcji: past44=${idxPast44}, past12=${idxPast12}, soon=${idxSoon}, later=${idxLater}, noProd=${idxNoProd}`
            );
          }

          await removeCore(ctx, { id: matSoonId });
          await removeCore(ctx, { id: matPast12Id });
          await removeCore(ctx, { id: matPast44Id });
          await removeCore(ctx, { id: noProdMatId });
        } finally {
          for (const extraOrderId of extraOrderIds) {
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
          "Wszystkie asercje orderMaterialOrders (sortowanie kalendarzowe + fallback daty produkcji) przeszły pomyślnie.",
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

export const verifyWmsIndexOrderItem = mutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const testSku = `TEST-PE50-${now}`;
    const orderId = await ctx.db.insert("orders", {
      orderNumber: `TEST-WMS-ITEM-${now}`,
      status: "nowe",
      projectType: ["Stolarka aluminiowa"],
      valueNetto: 1000,
      valueVat: 230,
      valueBrutto: 1230,
      vatRate: 23,
      items: [],
      clientName: "Klient Testowy WMS Index Item",
      createdAt: now,
    });

    const materialId = await ctx.db.insert("materials", {
      name: "Profil testowy PE50",
      sku: testSku,
      unit: "mb.",
      priceUnit: 45.5,
      category: "PROFILE",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    try {
      const matOrderId = await createManualCore(
        ctx,
        {
          orderId,
          materialName: "Profile aluminiowe",
          supplierName: "Procural",
        },
        null
      );

      // 1. Dodanie pozycji z materialId (auto-uzupełnienie SKU, nazwy, j.m. z indeksu WMS)
      const lp1 = await addItemCore(ctx, {
        id: matOrderId,
        materialId,
        quantity: 3,
        pricePerUnit: 45.5,
        priceTotal: 136.5,
      });

      // 2. Dodanie pozycji z materialId + jawnym opisem/jednostką
      const lp2 = await addItemCore(ctx, {
        id: matOrderId,
        materialId,
        materialSku: testSku,
        description: "Profil testowy PE50 (cięty na wymiar)",
        unit: "szt.",
        quantity: 2,
        pricePerUnit: 50,
        priceTotal: 100,
      });

      const doc = await ctx.db.get(matOrderId);
      if (!doc || doc.items.length !== 2) {
        throw new Error("Nie zapisano obu pozycji powiązanych z indeksem WMS.");
      }

      const item1 = doc.items[0]!;
      if (
        lp1 !== 1 ||
        item1.materialId !== materialId ||
        item1.materialSku !== testSku ||
        item1.description !== "Profil testowy PE50" ||
        item1.unit !== "mb." ||
        item1.priceTotal !== 136.5
      ) {
        throw new Error(`Nieprawidłowy zapis pozycji 1 (auto-resolve z WMS): ${JSON.stringify(item1)}`);
      }

      const item2 = doc.items[1]!;
      if (
        lp2 !== 2 ||
        item2.materialId !== materialId ||
        item2.materialSku !== testSku ||
        item2.description !== "Profil testowy PE50 (cięty na wymiar)" ||
        item2.unit !== "szt." ||
        item2.priceTotal !== 100
      ) {
        throw new Error(`Nieprawidłowy zapis pozycji 2: ${JSON.stringify(item2)}`);
      }

      if (doc.totals.quantity !== 5 || doc.totals.priceTotal !== 236.5) {
        throw new Error(`Nieprawidłowe sumy zamówienia: ${JSON.stringify(doc.totals)}`);
      }

      return {
        ok: true,
        materialId,
        materialSku: testSku,
        itemsCount: doc.items.length,
        priceTotal: doc.totals.priceTotal,
      };
    } finally {
      const matOrders = await ctx.db
        .query("orderMaterialOrders")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const mo of matOrders) {
        await ctx.db.delete(mo._id);
      }
      const acts = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const a of acts) {
        await ctx.db.delete(a._id);
      }
      await ctx.db.delete(orderId);
      await ctx.db.delete(materialId);
    }
  },
});

export const verifyOrderMaterialOrderStatuses = mutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const orderId = await ctx.db.insert("orders", {
      orderNumber: `TEST-STATUS-${now}`,
      status: "nowe",
      projectType: ["Stolarka aluminiowa"],
      valueNetto: 1000,
      valueVat: 230,
      valueBrutto: 1230,
      vatRate: 23,
      items: [],
      clientName: "Klient Testowy Statusy",
      createdAt: now,
    });

    try {
      const matOrderId = await createManualCore(
        ctx,
        {
          orderId,
          materialName: "Automatyka",
          supplierName: "Dostawca Statusy",
        },
        null
      );

      // 1. Domyślny status: oczekuje
      const d0 = await ctx.db.get(matOrderId);
      if (!d0 || computeMaterialOrderReceiptSummary(d0).pickupStatus !== "oczekuje") {
        throw new Error("Domyślny status zamówienia powinien wynosić 'oczekuje'.");
      }

      // 2. Zmiana na 'zamowione'
      await updateOrderStatusCore(ctx, { id: matOrderId, status: "zamowione" });
      const d1 = await ctx.db.get(matOrderId);
      if (
        !d1 ||
        d1.orderStatus !== "zamowione" ||
        computeMaterialOrderReceiptSummary(d1).pickupStatus !== "zamowione"
      ) {
        throw new Error("Status 'zamowione' nie został zapisany lub odczytany poprawnie.");
      }

      const dashOrdered = await listForDashboardCore(ctx);
      const ordGroup = dashOrdered.find((g) => g._id === orderId);
      if (ordGroup?.materialOrders[0]?.pickupStatus !== "zamowione") {
        throw new Error("Dashboard nie zwrócił statusu 'zamowione'.");
      }

      // 3. Zmiana na 'potwierdzone'
      await updateOrderStatusCore(ctx, { id: matOrderId, status: "potwierdzone" });
      const d2 = await ctx.db.get(matOrderId);
      if (
        !d2 ||
        d2.orderStatus !== "potwierdzone" ||
        computeMaterialOrderReceiptSummary(d2).pickupStatus !== "potwierdzone"
      ) {
        throw new Error("Status 'potwierdzone' nie został zapisany poprawnie.");
      }

      // 4. Dodanie 2 pozycji i częściowy odbiór -> 'czesciowo', po cofnięciu wraca do 'potwierdzone'
      await addItemCore(ctx, {
        id: matOrderId,
        description: "Poz 1",
        quantity: 1,
        priceTotal: 100,
      });
      await addItemCore(ctx, {
        id: matOrderId,
        description: "Poz 2",
        quantity: 1,
        priceTotal: 100,
      });
      await toggleItemPickedUpCore(ctx, { id: matOrderId, lp: 1 });
      const d3 = await ctx.db.get(matOrderId);
      if (!d3 || computeMaterialOrderReceiptSummary(d3).pickupStatus !== "czesciowo") {
        throw new Error("Częściowy odbiór nie ustawił statusu 'czesciowo'.");
      }

      await toggleItemPickedUpCore(ctx, { id: matOrderId, lp: 1 });
      const d4 = await ctx.db.get(matOrderId);
      if (!d4 || computeMaterialOrderReceiptSummary(d4).pickupStatus !== "potwierdzone") {
        throw new Error("Cofnięcie częściowego odbioru powinno przywrócić status 'potwierdzone'.");
      }

      // 5. Zmiana na 'odebrane' -> wszystkie pozycje odebrane
      await updateOrderStatusCore(ctx, { id: matOrderId, status: "odebrane" });
      const d5 = await ctx.db.get(matOrderId);
      if (
        !d5 ||
        !d5.pickedUp ||
        !d5.items.every((i) => i.pickedUp) ||
        computeMaterialOrderReceiptSummary(d5).pickupStatus !== "odebrane"
      ) {
        throw new Error("Status 'odebrane' nie oznaczył wszystkich pozycji jako odebrane.");
      }

      // 6. Powrót z 'odebrane' do 'zamowione'
      await updateOrderStatusCore(ctx, { id: matOrderId, status: "zamowione" });
      const d6 = await ctx.db.get(matOrderId);
      if (
        !d6 ||
        d6.pickedUp ||
        d6.items.some((i) => i.pickedUp) ||
        computeMaterialOrderReceiptSummary(d6).pickupStatus !== "zamowione"
      ) {
        throw new Error("Powrót ze statusu 'odebrane' do 'zamowione' nie zadziałał poprawnie.");
      }

      return { ok: true, statusesVerified: ["oczekuje", "zamowione", "potwierdzone", "czesciowo", "odebrane"] };
    } finally {
      const matOrders = await ctx.db
        .query("orderMaterialOrders")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const mo of matOrders) await ctx.db.delete(mo._id);

      const acts = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const a of acts) await ctx.db.delete(a._id);

      await ctx.db.delete(orderId);
    }
  },
});

export const verifyOcrSupplierAndCategoryResolution = mutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const orderId = await ctx.db.insert("orders", {
      orderNumber: `TEST-OCR-SUPP-${now}`,
      status: "nowe",
      projectType: ["Stolarka aluminiowa"],
      valueNetto: 1000,
      valueVat: 230,
      valueBrutto: 1230,
      vatRate: 23,
      items: [],
      clientName: "Klient Testowy OCR Supplier",
      createdAt: now,
    });

    const supplierName = `TEST_Dostawca_OCR_${now}`;
    const supplierId = await ctx.db.insert("suppliers", {
      nip: "5260250995",
      nipNormalized: `testocr${now}`,
      name: supplierName,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    try {
      const saved = await upsertFromOcrCore(ctx, {
        orderId,
        fileItemId: `sp-ocr-supp-${now}`,
        fileName: "test_order.pdf",
        orderNumber: "ZM_TEST_001",
        supplierName: `  ${supplierName.toLowerCase()}  `,
        materialName: "Szkło fasadowe",
        items: [{ lp: 1, quantity: 2, priceTotal: 500 }],
      });

      const doc = await ctx.db.get(saved.id);
      if (!doc) {
        throw new Error("Brak zapisanego zamówienia OCR.");
      }
      if (doc.supplierId !== supplierId) {
        throw new Error("upsertFromOcrCore nie powiązał supplierId po nazwie dostawcy.");
      }
      if (doc.materialName !== "Szkło fasadowe") {
        throw new Error("upsertFromOcrCore nie zapisał wybranej kategorii/materiału.");
      }

      return { ok: true, id: saved.id, supplierId: doc.supplierId };
    } finally {
      const matOrders = await ctx.db
        .query("orderMaterialOrders")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const mo of matOrders) await ctx.db.delete(mo._id);

      const acts = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const a of acts) await ctx.db.delete(a._id);

      await ctx.db.delete(supplierId);
      await ctx.db.delete(orderId);
    }
  },
});

export const verifyBlachyTabletFlow = mutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const orderId = await ctx.db.insert("orders", {
      orderNumber: `TEST-BLACHY-${now}`,
      status: "nowe",
      projectType: ["Stolarka aluminiowa"],
      valueNetto: 1000,
      valueVat: 230,
      valueBrutto: 1230,
      vatRate: 23,
      items: [],
      clientName: "Klient Testowy Blachy Tablet",
      createdAt: now,
    });

    try {
      const blachyId = await createManualCore(
        ctx,
        {
          orderId,
          materialName: "Blachy",
          supplierName: "Dostawca Blach Test",
          expectedPickupDate: "2026-12-28",
        },
        null
      );
      await addItemCore(ctx, {
        id: blachyId,
        description: "Blacha aluminiowa 2mm",
        quantity: 3,
        priceTotal: 450,
      });
      await updateOrderStatusCore(ctx, { id: blachyId, status: "zamowione" });

      const glassId = await createManualCore(
        ctx,
        {
          orderId,
          materialName: "Szkło",
          supplierName: "Dostawca Szkła Test",
        },
        null
      );
      await updateOrderStatusCore(ctx, { id: glassId, status: "zamowione" });

      const list1 = await listBlachyForTabletCore(ctx);
      const foundBlachy = list1.find((x) => x._id === blachyId);
      const foundGlass = list1.find((x) => x._id === glassId);
      if (!foundBlachy || foundGlass) {
        throw new Error("listBlachyForTabletCore powinno zwracać wyłącznie zamówienia kategorii Blachy.");
      }

      // Potwierdzenie odbioru pozycji z tabletu
      await setBlachyItemPickedUpForTabletCore(ctx, { id: blachyId, lp: 1 });
      const listAfter = await listBlachyForTabletCore(ctx);
      if (listAfter.some((x) => x._id === blachyId)) {
        throw new Error("Po odebraniu jedynej pozycji zamówienie Blachy powinno zniknąć z listy do odbioru.");
      }

      // Cofnięcie i potwierdzenie całości
      await setBlachyOrderPickedUpForTabletCore(ctx, { id: blachyId, pickedUp: false });
      const listReopened = await listBlachyForTabletCore(ctx);
      if (!listReopened.some((x) => x._id === blachyId)) {
        throw new Error("Po cofnięciu odbioru zamówienie Blachy powinno wrócić na listę tabletu.");
      }

      return { ok: true };
    } finally {
      const matOrders = await ctx.db
        .query("orderMaterialOrders")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const mo of matOrders) await ctx.db.delete(mo._id);

      const acts = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const a of acts) await ctx.db.delete(a._id);

      await ctx.db.delete(orderId);
    }
  },
});
