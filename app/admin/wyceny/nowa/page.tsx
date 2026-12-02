"use client";

import { useRouter } from "next/navigation";
import { CreationBlockedModal } from "../../_components/creation-blocked-modal";

export default function NewQuoteBlockedPage() {
  const router = useRouter();

  return (
    <main className="fluent-content">
      <CreationBlockedModal
        kind="quote"
        onClose={() => router.replace("/admin/wyceny")}
      />
    </main>
  );
}
