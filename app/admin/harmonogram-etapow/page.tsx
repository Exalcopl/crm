"use client";

import { useRouter } from "next/navigation";
import type { Id } from "@/convex/_generated/dataModel";
import { StagesGanttPanelContent } from "./_components/stages-gantt-panel-content";

export default function HarmonogramEtapowPage() {
  const router = useRouter();

  function handleOpenOrder(orderId: Id<"orders">) {
    router.push(`/admin/zlecenia/${orderId}?from=gantt`);
  }

  return (
    <main style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <StagesGanttPanelContent onOpenOrder={handleOpenOrder} />
    </main>
  );
}
