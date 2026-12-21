import { mutation } from "./_generated/server";
import {
  createTemplateCore,
  listTemplatesCore,
  removeTemplateCore,
  updateTemplateCore,
} from "./machiningTemplates";
import {
  addItemCore,
  createOrderCore,
  deleteOrderCore,
} from "./machiningOrders";

/**
 * Automatyczny test weryfikacyjny dla niezależnej bazy szablonów obróbek (machiningTemplates).
 * Uruchomienie:
 *   npx convex run testing_machining_templates:verifyMachiningTemplates
 */
export const verifyMachiningTemplates = mutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const tplName = `TEST_Szablon_Attyka_${now}`;
    const sampleCadJson = JSON.stringify({
      nodes: [
        { id: "n1", x: 100, y: 100 },
        { id: "n2", x: 250, y: 100 },
      ],
      segmentCustoms: { 0: { label: "A", lengthMm: 150 } },
      angleCustoms: {},
      scaleFactor: 1,
      profileColor: "#dc2626",
      showLegend: true,
    });

    const templateId = await createTemplateCore(ctx, {
      name: tplName,
      notes: "Testowy szablon attyki",
      cadDataJson: sampleCadJson,
    });

    let machiningOrderId: Awaited<ReturnType<typeof createOrderCore>>["id"] | null = null;

    try {
      // 1. Odczyt szablonu z listy Konfiguracji
      const templates1 = await listTemplatesCore(ctx);
      const found1 = templates1.find((t) => t._id === templateId);
      if (!found1 || found1.name !== tplName || found1.cadDataJson !== sampleCadJson) {
        throw new Error("Szablon nie został poprawnie zapisany lub odczytany.");
      }

      // 2. Aktualizacja szablonu
      const updatedName = `${tplName}_v2`;
      await updateTemplateCore(ctx, {
        id: templateId,
        name: updatedName,
      });
      const templates2 = await listTemplatesCore(ctx);
      const found2 = templates2.find((t) => t._id === templateId);
      if (!found2 || found2.name !== updatedName) {
        throw new Error("Aktualizacja szablonu nie powiodła się.");
      }

      // 3. Użycie szablonu w zamówieniu i następnie usunięcie całego zamówienia
      const createdOrder = await createOrderCore(ctx, {
        status: "do_zamowienia",
      });
      machiningOrderId = createdOrder.id;

      await addItemCore(ctx, {
        machiningOrderId,
        name: found2.name,
        quantity: 1,
        notes: found2.notes,
        cadDataJson: found2.cadDataJson,
      });

      await deleteOrderCore(ctx, machiningOrderId);
      machiningOrderId = null;

      // 4. Szablon nadal istnieje w Konfiguracjach po usunięciu zamówienia
      const templatesAfterOrderDelete = await listTemplatesCore(ctx);
      const stillExists = templatesAfterOrderDelete.find((t) => t._id === templateId);
      if (!stillExists) {
        throw new Error("Usunięcie zamówienia usunęło szablon z Konfiguracji.");
      }

      return { ok: true, templateId };
    } finally {
      if (machiningOrderId) {
        await deleteOrderCore(ctx, machiningOrderId);
      }
      await removeTemplateCore(ctx, templateId);
    }
  },
});
