"use client";

import { useRouter } from "next/navigation";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "../_lib/permissions";
import { StagesGanttPanelContent } from "./_components/stages-gantt-panel-content";

export default function HarmonogramEtapowPage() {
  const router = useRouter();
  const { user, isLoading } = usePermissions();

  function handleOpenOrder(orderId: Id<"orders">) {
    router.push(`/admin/zlecenia/${orderId}?from=gantt`);
  }

  if (isLoading) {
    return (
      <main style={{ flex: 1, display: "grid", placeItems: "center", color: "#8b949e", fontSize: 13 }}>
        Ładowanie…
      </main>
    );
  }

  if (user?.role?.name !== "super_admin") {
    return (
      <main style={{ flex: 1, display: "grid", placeItems: "center", padding: 24, color: "#c9d1d9" }}>
        <div style={{ textAlign: "center", maxWidth: 420, background: "#161b22", border: "1px solid #30363d", borderRadius: 10, padding: 24 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#f0f6fc", marginBottom: 6 }}>
            Brak dostępu
          </div>
          <div style={{ fontSize: 12.5, color: "#8b949e", marginBottom: 16 }}>
            Widok „Harmonogram etapów” jest dostępny wyłącznie dla roli Super Admin.
          </div>
          <button
            type="button"
            className="fluent-btn fluent-btn-primary fluent-btn-sm"
            onClick={() => router.push("/admin/harmonogram")}
          >
            Przejdź do Harmonogramu
          </button>
        </div>
      </main>
    );
  }

  return (
    <main style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <StagesGanttPanelContent onOpenOrder={handleOpenOrder} />
    </main>
  );
}
