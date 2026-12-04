"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useAuthActions } from "@convex-dev/auth/react";
import { Toaster } from "sonner";
import { AdministracjaRibbon } from "./_components/administracja-ribbon";
import { NotificationCenter } from "./_components/NotificationCenter";
import { ModuleSwitcher } from "./_components/module-switcher";
import { I } from "./_lib/icons";

const CalendarPanel = dynamic(
  () => import("./_components/calendar-panel").then((m) => m.CalendarPanel),
  { ssr: false }
);
const SearchCommandPalette = dynamic(
  () => import("./_components/search-command-palette").then((m) => m.SearchCommandPalette),
  { ssr: false }
);

import {
  PermissionGate,
  PermissionsProvider,
  usePermissions,
} from "./_lib/permissions";
import "./fluent.css";

type Has = (resource: string, action: string) => boolean;

type TabDef = {
  id: string;
  label: string;
  href: string;
  match: (pathname: string) => boolean;
  visible?: (has: Has) => boolean;
  superAdminOnly?: boolean;
  resource?: string;
  action?: string;
};

const ADMIN_SECTION_PREFIXES = ["/admin/users", "/admin/roles", "/admin/projekt", "/admin/konfigurator", "/admin/ustawienia", "/admin/partnerzy"] as const;

const isAdminSection = (p: string) =>
  ADMIN_SECTION_PREFIXES.some((prefix) => p.startsWith(prefix));

const TABS: TabDef[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    href: "/admin/dashboard",
    match: (p) => p === "/admin/dashboard" || p.startsWith("/admin/dashboard/"),
  },
  {
    id: "panel",
    label: "Panel",
    href: "/admin/panel",
    match: (p) => p === "/admin" || p.startsWith("/admin/panel"),
  },
  {
    id: "wyceny",
    label: "Wyceny",
    href: "/admin/wyceny",
    match: (p) => p === "/admin/wyceny" || p.startsWith("/admin/wyceny/"),
    resource: "wyceny",
    action: "read",
  },
  {
    id: "zlecenia",
    label: "Zlecenia",
    href: "/admin/zlecenia",
    match: (p) => p.startsWith("/admin/zlecenia"),
    resource: "wyceny",
    action: "read",
  },
  {
    id: "harmonogram",
    label: "Harmonogram",
    href: "/admin/harmonogram",
    match: (p) => p === "/admin/harmonogram" || p.startsWith("/admin/harmonogram/"),
    resource: "wyceny",
    action: "read",
  },
  {
    id: "harmonogram-etapow",
    label: "Harmonogram etapów",
    href: "/admin/harmonogram-etapow",
    match: (p) => p === "/admin/harmonogram-etapow" || p.startsWith("/admin/harmonogram-etapow/"),
    superAdminOnly: true,
    resource: "wyceny",
    action: "read",
  },
  {
    id: "zamowienia",
    label: "Zamówienia",
    href: "/admin/zamowienia",
    match: (p) => p.startsWith("/admin/zamowienia"),
  },
  {
    id: "klienci",
    label: "Klienci",
    href: "/admin/klienci",
    match: (p) => p.startsWith("/admin/klienci"),
    resource: "klienci",
    action: "read",
  },
  {
    id: "konfiguracje",
    label: "Konfiguracje",
    href: "/admin/konfiguracje",
    match: (p) => p.startsWith("/admin/konfiguracje") || p.startsWith("/admin/produkty"),
  },
  {
    id: "administracja",
    label: "Administracja",
    href: "/admin/users",
    match: (p) => isAdminSection(p),
    visible: (has) => has("users", "read") || has("roles", "read"),
  },
];

const isWmsPath = (p: string) => p === "/admin/wms" || p.startsWith("/admin/wms/");

const WMS_TABS: TabDef[] = [
  {
    id: "wms-stany",
    label: "Stany",
    href: "/admin/wms/stany",
    match: (p) => p === "/admin/wms" || p.startsWith("/admin/wms/stany"),
  },
  { id: "wms-ruchy", label: "Ruchy", href: "/admin/wms/ruchy", match: (p) => p.startsWith("/admin/wms/ruchy") },
  { id: "wms-indeksy", label: "Indeksy", href: "/admin/wms/indeksy", match: (p) => p.startsWith("/admin/wms/indeksy") },
  { id: "wms-pz", label: "PZ", href: "/admin/wms/pz", match: (p) => p.startsWith("/admin/wms/pz") },
  { id: "wms-rw", label: "RW", href: "/admin/wms/rw", match: (p) => p.startsWith("/admin/wms/rw") },
  {
    id: "wms-ustawienia",
    label: "Ustawienia",
    href: "/admin/wms/ustawienia",
    match: (p) =>
      p.startsWith("/admin/wms/ustawienia") ||
      p.startsWith("/admin/wms/kategorie") ||
      p.startsWith("/admin/wms/lokalizacje"),
  },
];


function ownerInitials(name: string | null, email: string | null) {
  if (name && name.trim().length > 0) {
    const parts = name.trim().split(/\s+/);
    return (parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "");
  }
  return (email ?? "??").slice(0, 2).toUpperCase();
}
function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/admin";
  const router = useRouter();
  const { user, isLoading, has } = usePermissions();
  const { signOut } = useAuthActions();
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (!user) return;
    if (user.mustChangePassword && !pathname.startsWith("/account")) {
      router.replace("/account/change-password");
    }
  }, [user, pathname, router]);

  async function onSignOut() {
    await signOut();
    router.push("/signin");
    router.refresh();
  }

  const inWms = isWmsPath(pathname);

  return (
    <div className="fluent-shell" data-theme="carbon" data-density="compact">
      <div className="fluent-titlebar">
        <Link
          href={inWms ? "/admin/wms/stany" : "/admin/panel"}
          className="brand"
          title={inWms ? "Przejdź do Stanów magazynowych" : "Przejdź do Panelu"}
        >
          <div className="brand-mark">E</div>
          <span>Exalco {inWms ? "WMS" : "CRM"}</span>
        </Link>

        <ModuleSwitcher />


        <div
          className="global-search"
          onClick={() => setIsSearchOpen(true)}
          style={{ cursor: "pointer" }}
        >
          <I.search s={14} />
          <input
            readOnly
            placeholder="Wyszukaj zlecenia, wyceny, klientów… (⌘K)"
            style={{ cursor: "pointer" }}
          />
          <span className="kbd">⌘K</span>
        </div>

        {isSearchOpen && (
          <SearchCommandPalette
            isOpen={isSearchOpen}
            onClose={() => setIsSearchOpen(false)}
          />
        )}

        <div className="global-actions">
          <NotificationCenter />
          <div className="divider" />

          <Link href="/account" className="profile" title="Twoje konto">
            <div className="av">
              {isLoading
                ? ".."
                : ownerInitials(user?.name ?? null, user?.email ?? null)}
            </div>
            <div className="profile-meta">
              <div className="profile-name">
                {isLoading ? "..." : user?.name ?? user?.email ?? "Nieznany"}
              </div>
              <div className="profile-role">
                {user?.role?.displayName ?? "Brak roli"}
              </div>
            </div>
          </Link>
          <button
            type="button"
            className="icon-btn"
            title="Wyloguj"
            onClick={onSignOut}
          >
            <I.signOut s={15} />
          </button>
        </div>
      </div>

      <div className="fluent-tabs" role="tablist">
        {(inWms ? WMS_TABS : TABS).map((t) => {
          if (t.superAdminOnly && user?.role?.name !== "super_admin") return null;
          const visible = t.visible
            ? t.visible(has)
            : !t.resource || !t.action || has(t.resource, t.action);
          if (!visible) return null;
          const active = t.match(pathname);
          return (
            <Link
              key={t.id}
              role="tab"
              aria-selected={active}
              className={`fluent-tab ${active ? "active" : ""}`}
              href={t.href}
            >
              {t.label}
            </Link>
          );
        })}
      </div>

      {!inWms && isAdminSection(pathname) && <AdministracjaRibbon />}

      {children}
    </div>
  );
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <PermissionsProvider>
      <AdminShell>{children}</AdminShell>
      <CalendarPanel />
      <Toaster position="bottom-right" richColors theme="dark" duration={4500} closeButton />
    </PermissionsProvider>
  );
}

export { PermissionGate };
