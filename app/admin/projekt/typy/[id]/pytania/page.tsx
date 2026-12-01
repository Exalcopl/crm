"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function LegacyProjectTypeQuestionsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/admin/konfiguracje?tab=listy-pytan");
  }, [router]);

  return (
    <main className="users-content" style={{ padding: 32, textAlign: "center" }}>
      <div style={{ fontSize: 14, color: "var(--text-secondary)", marginBottom: 12 }}>
        Zarządzanie pytaniami zostało przeniesione do sekcji <strong>Konfiguracje → Listy pytań</strong>.
      </div>
      <Link href="/admin/konfiguracje?tab=listy-pytan" className="users-btn users-btn-primary">
        Przejdź do List pytań
      </Link>
    </main>
  );
}
