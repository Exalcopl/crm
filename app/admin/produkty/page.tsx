"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function ProductsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/admin/konfiguracje?tab=produkty");
  }, [router]);

  return null;
}
