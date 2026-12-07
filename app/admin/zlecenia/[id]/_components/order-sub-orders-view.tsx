"use client";

import type { Id } from "@/convex/_generated/dataModel";

export function OrderSubOrdersView({ orderId }: { orderId: Id<"orders"> }) {
  return <div data-order-id={orderId} style={{ display: "flex", flexDirection: "column", gap: 16 }} />;
}
