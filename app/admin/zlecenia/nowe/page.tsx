"use client";

import { useRouter } from "next/navigation";
import { CreationBlockedModal } from "../../_components/creation-blocked-modal";

export default function NewOrderBlockedPage() {
  const router = useRouter();

  return (
    <main className="fluent-content">
      <CreationBlockedModal
        kind="order"
        onClose={() => router.replace("/admin/zlecenia")}
      />
    </main>
  );
}
