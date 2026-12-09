import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { upsertOrderOcrResultCore } from "./orderOcr";
import { updateOrderItemsCore } from "./orders";
import { createOrderProductionStageCore } from "./orderProductionStages";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

export const _runOrderOcrTest = internalMutation({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const now = Date.now();

    let superRole = await ctx.db
      .query("roles")
      .withIndex("by_name", (q) => q.eq("name", "super_admin"))
      .first();
    let createdSuperRoleId: Id<"roles"> | null = null;
    if (!superRole) {
      createdSuperRoleId = await ctx.db.insert("roles", {
        name: "super_admin",
        displayName: "Super Admin",
        isSystem: true,
      });
      superRole = await ctx.db.get(createdSuperRoleId);
    }

    const regularRoleId = await ctx.db.insert("roles", {
      name: `test_regular_${tag}`,
      displayName: "Regular User",
      isSystem: false,
    });

    const superUserId = await ctx.db.insert("users", {
      name: "Test Super Admin",
      email: `ocr-super-${tag}@example.com`,
      roleId: superRole!._id,
      isActive: true,
    });
    const regularUserId = await ctx.db.insert("users", {
      name: "Test Regular User",
      email: `ocr-regular-${tag}@example.com`,
      roleId: regularRoleId,
      isActive: true,
    });

    const orderId = await ctx.db.insert("orders", {
      orderNumber: `__TEST-ORDER-OCR-${tag}`,
      status: "nowe",
      clientName: "Klient Testowy OCR",
      valueNetto: 1000,
      valueVat: 230,
      valueBrutto: 1230,
      vatRate: 23,
      items: [
        {
          lp: 1,
          description: "Istniejąca pozycja 1",
          quantity: 1,
          unit: "szt.",
          priceNetto: 1000,
          valueNetto: 1000,
        },
      ],
      createdAt: now,
    });

    try {
      // 1. Save & re-upsert OCR cache for (orderId, fileItemId) without duplicates
      const firstId = await upsertOrderOcrResultCore(ctx, {
        orderId,
        fileItemId: "sp-file-1",
        fileName: "oferta-v1.pdf",
        items: [
          {
            lp: 1,
            description: "Okno O1 1200x1500",
            quantity: 2,
            unit: "szt.",
            priceNetto: 500,
            valueNetto: 1000,
          },
        ],
        ocrJson: { pozycje: [{ lp: 1, opis: "Okno O1 1200x1500" }] },
      });

      const secondId = await upsertOrderOcrResultCore(ctx, {
        orderId,
        fileItemId: "sp-file-1",
        fileName: "oferta-v2.pdf",
        items: [
          {
            lp: 1,
            description: "Okno O1 1200x1500",
            quantity: 2,
            unit: "szt.",
            priceNetto: 600,
            valueNetto: 1200,
          },
          {
            lp: 2,
            description: "Montaż",
            quantity: 1,
            unit: "usł.",
            priceNetto: 300,
            valueNetto: 300,
          },
        ],
        ocrJson: { pozycje: [{ lp: 1 }, { lp: 2 }] },
      });

      assert(firstId === secondId, "Re-upsert should update existing orderOcrResults record");
      const allOcrDocs = await ctx.db
        .query("orderOcrResults")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      assert(allOcrDocs.length === 1, "Should have exactly 1 orderOcrResults record");
      assert(allOcrDocs[0]!.fileName === "oferta-v2.pdf", "Should update fileName");
      assert(allOcrDocs[0]!.items.length === 2, "Should update normalized items");

      // 2. Existing production stage preserves itemLps when appending OCR items
      const stageId = (await createOrderProductionStageCore(
        ctx,
        { orderId, name: "ETAP 1", itemLps: [1] },
        superUserId
      )) as Id<"orderProductionStages">;

      const appendRes = await updateOrderItemsCore(
        ctx,
        {
          id: orderId,
          items: [
            {
              lp: 1,
              description: "Istniejąca pozycja 1",
              quantity: 1,
              unit: "szt.",
              priceNetto: 1000,
              valueNetto: 1000,
            },
            {
              lp: 2,
              description: "Okno O1 1200x1500",
              quantity: 2,
              unit: "szt.",
              priceNetto: 600,
              valueNetto: 1200,
            },
            {
              lp: 3,
              description: "Montaż",
              quantity: 1,
              unit: "usł.",
              priceNetto: 300,
              valueNetto: 300,
            },
          ],
        },
        regularUserId
      );

      assert(appendRes.valueNetto === 2500, "Appended items should sum to 2500 netto");
      assert(appendRes.valueVat === 575, "VAT 23% should be 575");
      assert(appendRes.valueBrutto === 3075, "Brutto should be 3075");

      const stageAfterAppend = await ctx.db.get(stageId);
      assert(
        stageAfterAppend?.itemLps.length === 1 && stageAfterAppend.itemLps[0] === 1,
        "Existing stage itemLps=[1] must stay intact after appending OCR items"
      );

      // 3. Regular user cannot shrink items (replace with fewer items), super_admin can
      let threwForRegular = false;
      try {
        await updateOrderItemsCore(
          ctx,
          {
            id: orderId,
            items: [
              {
                lp: 1,
                description: "Tylko jedna pozycja",
                quantity: 1,
                unit: "szt.",
                priceNetto: 400,
                valueNetto: 400,
              },
            ],
          },
          regularUserId
        );
      } catch {
        threwForRegular = true;
      }
      assert(threwForRegular, "Regular user must be blocked from shrinking order items");

      const superReplaceRes = await updateOrderItemsCore(
        ctx,
        {
          id: orderId,
          items: [
            {
              lp: 1,
              description: "Tylko jedna pozycja",
              quantity: 1,
              unit: "szt.",
              priceNetto: 400,
              valueNetto: 400,
            },
          ],
        },
        superUserId
      );
      assert(superReplaceRes.valueNetto === 400, "Super admin should be able to replace items");

      return { ok: true };
    } finally {
      for (const table of [
        "orderOcrResults",
        "orderProductionStages",
        "orderActivity",
      ] as const) {
        const docs = await ctx.db
          .query(table)
          .withIndex("by_order", (q) => q.eq("orderId", orderId))
          .collect();
        for (const d of docs) await ctx.db.delete(d._id);
      }
      await ctx.db.delete(orderId);
      await ctx.db.delete(superUserId);
      await ctx.db.delete(regularUserId);
      await ctx.db.delete(regularRoleId);
      if (createdSuperRoleId) {
        await ctx.db.delete(createdSuperRoleId);
      }
    }
  },
});

export const runVerification = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ok: boolean }> => {
    const tag = `${Date.now()}`;
    return await ctx.runMutation(internal.testing_order_ocr._runOrderOcrTest, {
      tag,
    });
  },
});
