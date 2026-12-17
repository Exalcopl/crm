"use client";

import { usePathname, useRouter } from "next/navigation";

const isWmsPath = (p: string) => p === "/admin/wms" || p.startsWith("/admin/wms/");

/**
 * Przełącznik modułów CRM | WMS obok logotypu w titlebarze.
 * Zawsze przełącza na domyślny widok wybranego modułu.
 */
export function ModuleSwitcher() {
  const pathname = usePathname() ?? "/admin";
  const router = useRouter();
  const inWms = isWmsPath(pathname);

  function go(target: "crm" | "wms") {
    if ((target === "wms") === inWms) return;
    router.push(target === "wms" ? "/admin/wms/stany" : "/admin/dashboard");
  }

  const seg = (active: boolean, accent: string): React.CSSProperties => ({
    border: "none",
    cursor: "pointer",
    padding: "4px 12px",
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.04em",
    borderRadius: 5,
    fontFamily: "inherit",
    color: active ? "#ffffff" : "var(--text-muted)",
    background: active ? accent : "transparent",
    transition: "all 0.15s ease",
  });

  return (
    <div
      role="tablist"
      aria-label="Przełącznik modułu"
      title="Przełącz moduł: CRM / WMS"
      style={{
        display: "inline-flex",
        gap: 2,
        padding: 2,
        background: "var(--overlay-subtle)",
        border: "1px solid var(--overlay-border)",
        borderRadius: 7,
      }}
    >
      <button
        type="button"
        role="tab"
        aria-selected={!inWms}
        onClick={() => go("crm")}
        style={seg(!inWms, "#d41d3c")}
      >
        CRM
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={inWms}
        onClick={() => go("wms")}
        style={seg(inWms, "#0f7b6c")}
      >
        WMS
      </button>
    </div>
  );
}
