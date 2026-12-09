import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";

export const drawingBboxValidator = v.object({
  ymin: v.number(),
  xmin: v.number(),
  ymax: v.number(),
  xmax: v.number(),
});

export const OFFER_ITEM_VALIDATOR = v.object({
  lp: v.number(),
  description: v.string(),
  quantity: v.union(v.number(), v.null()),
  unit: v.optional(v.string()),
  priceNetto: v.union(v.number(), v.null()),
  valueNetto: v.union(v.number(), v.null()),
  drawingStorageId: v.optional(v.id("_storage")),
  drawingFileItemId: v.optional(v.string()),
  drawingPage: v.optional(v.number()),
  drawingBbox: v.optional(drawingBboxValidator),
});

export type DrawingBbox = {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
};

export type OfferItemData = {
  lp: number;
  description: string;
  quantity: number | null;
  unit?: string;
  priceNetto: number | null;
  valueNetto: number | null;
  drawingStorageId?: Id<"_storage">;
  drawingFileItemId?: string;
  drawingPage?: number;
  drawingBbox?: DrawingBbox;
};

export function pickItemDrawingFields<
  T extends {
    drawingStorageId?: Id<"_storage">;
    drawingFileItemId?: string;
    drawingPage?: number;
    drawingBbox?: DrawingBbox;
  }
>(item: T) {
  return {
    ...(item.drawingStorageId !== undefined ? { drawingStorageId: item.drawingStorageId } : {}),
    ...(item.drawingFileItemId !== undefined ? { drawingFileItemId: item.drawingFileItemId } : {}),
    ...(item.drawingPage !== undefined ? { drawingPage: item.drawingPage } : {}),
    ...(item.drawingBbox !== undefined ? { drawingBbox: item.drawingBbox } : {}),
  };
}
