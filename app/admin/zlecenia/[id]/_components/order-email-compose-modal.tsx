"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  Mail,
  Paperclip,
  Send,
  X,
} from "lucide-react";

interface UploadedAttachment {
  storageId: Id<"_storage">;
  fileName: string;
  contentType?: string;
  sizeBytes?: number;
}

interface PreviewData {
  materialOrderId: Id<"orderMaterialOrders">;
  orderId: Id<"orders">;
  orderNumber: string;
  customLabel: string | null;
  materialName: string;
  supplierId: Id<"suppliers"> | null;
  supplierName: string;
  supplierOrderEmail: string | null;
  supplierGeneralEmail: string | null;
  senderEmail: string;
  threadToken: string;
  defaultSubject: string;
  defaultNote: string;
  expectedPickupDate: string | null;
  existingOutboundCount: number;
  items: Array<{
    lp: number;
    sku: string | null;
    description: string;
    widthMm: number | null;
    heightMm: number | null;
    quantity: number;
    unit: string;
    pricePerUnit: number | null;
    priceTotal: number;
  }>;
}

function ComposeModalBody({
  preview,
  onClose,
  onSent,
}: {
  preview: PreviewData;
  onClose: () => void;
  onSent: () => void;
}) {
  const sendOrderEmail = useAction(api.orderEmails.sendOrderEmail);
  const generateUploadUrl = useMutation(api.orderEmailsDb.generateUploadUrl);
  const saveSupplierOrderEmail = useMutation(api.orderEmailsDb.saveSupplierOrderEmail);
  const updateStatusMut = useMutation(api.orderMaterialOrders.updateStatus);

  const [subject, setSubject] = useState(preview.defaultSubject);
  const [noteText, setNoteText] = useState(preview.defaultNote);
  const [includePrices, setIncludePrices] = useState(false);
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [savingStatusOnly, setSavingStatusOnly] = useState(false);

  // Szybkie uzupełnienie orderEmail jeśli dostawca nie ma go jeszcze ustawionego
  const [draftOrderEmail, setDraftOrderEmail] = useState(preview.supplierOrderEmail ?? "");
  const [savingSupplierEmail, setSavingSupplierEmail] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFilesSelected(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const next: UploadedAttachment[] = [];
      for (const file of Array.from(files)) {
        if (file.size > 15 * 1024 * 1024) {
          toast.error(`Plik „${file.name}” przekracza limit 15 MB.`);
          continue;
        }
        const postUrl = await generateUploadUrl({});
        const res = await fetch(postUrl, {
          method: "POST",
          headers: { "Content-Type": file.type || "application/octet-stream" },
          body: file,
        });
        if (!res.ok) {
          throw new Error(`Błąd przesyłania pliku ${file.name}`);
        }
        const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
        next.push({
          storageId,
          fileName: file.name,
          contentType: file.type || undefined,
          sizeBytes: file.size,
        });
      }
      if (next.length > 0) {
        setAttachments((prev) => [...prev, ...next]);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd uploadu załącznika");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleSaveSupplierEmail() {
    if (!preview.supplierId) return;
    setSavingSupplierEmail(true);
    try {
      await saveSupplierOrderEmail({
        supplierId: preview.supplierId,
        orderEmail: draftOrderEmail,
      });
      toast.success(`Zapisano adres na zamówienia dla „${preview.supplierName}”`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu adresu e-mail");
    } finally {
      setSavingSupplierEmail(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!preview.supplierOrderEmail) {
      toast.error("Uzupełnij najpierw adres „Email na zamówienia” u dostawcy.");
      return;
    }
    setSending(true);
    try {
      await sendOrderEmail({
        materialOrderId: preview.materialOrderId,
        subject,
        noteText,
        includeItemsTable: true,
        includePrices,
        markAsOrdered: true,
        attachments: attachments.length > 0 ? attachments : undefined,
      });
      toast.success(`Wysłano zamówienie na ${preview.supplierOrderEmail} i ustawiono status Zamówione`);
      onSent();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się wysłać wiadomości");
    } finally {
      setSending(false);
    }
  }

  async function handleStatusOnly() {
    setSavingStatusOnly(true);
    try {
      await updateStatusMut({ id: preview.materialOrderId, status: "zamowione" });
      toast.success("Zmieniono status na Zamówione (bez wysyłki e-maila)");
      onSent();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd aktualizacji statusu");
    } finally {
      setSavingStatusOnly(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSend(e)}
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
      }}
    >
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        {/* Nadawca / Odbiorca */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 10,
            background: "var(--bg-base)",
            border: "1px solid var(--border-default)",
            borderRadius: 7,
            padding: "10px 12px",
          }}
        >
          <div>
            <div style={{ fontSize: 10.5, color: "var(--text-muted)", marginBottom: 2 }}>Nadawca (Od)</div>
            <div style={{ fontSize: 12.5, color: "var(--text-primary)", fontWeight: 600 }}>
              {preview.senderEmail}
            </div>
            <div style={{ fontSize: 10.5, color: "var(--text-muted)", marginTop: 2 }}>
              UDW (kopia): {preview.senderEmail}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 10.5, color: "var(--text-muted)", marginBottom: 2 }}>
              Odbiorca (Email na zamówienia)
            </div>
            {preview.supplierOrderEmail ? (
              <div style={{ fontSize: 12.5, color: "var(--tone-info)", fontWeight: 600 }}>
                {preview.supplierOrderEmail}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: "var(--tone-danger)", fontWeight: 600 }}>
                Brak ustawionego adresu
              </div>
            )}
          </div>
        </div>

        {/* Ostrzeżenie jeśli brak orderEmail */}
        {!preview.supplierOrderEmail && (
          <div
            style={{
              background: "rgba(245, 158, 11, 0.1)",
              border: "1px solid rgba(245, 158, 11, 0.35)",
              borderRadius: 7,
              padding: "10px 12px",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                color: "var(--tone-warning)",
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              <AlertTriangle size={14} />
              Dostawca „{preview.supplierName}” nie ma uzupełnionego pola „Email na zamówienia”.
            </div>
            {preview.supplierId ? (
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  type="email"
                  value={draftOrderEmail}
                  onChange={(e) => setDraftOrderEmail(e.target.value)}
                  placeholder={
                    preview.supplierGeneralEmail
                      ? `np. ${preview.supplierGeneralEmail}`
                      : "zamowienia@dostawca.pl"
                  }
                  style={{
                    flex: 1,
                    background: "var(--bg-base)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 5,
                    padding: "6px 10px",
                    fontSize: 12,
                    color: "var(--text-primary)",
                    outline: "none",
                  }}
                />
                <button
                  type="button"
                  disabled={savingSupplierEmail || !draftOrderEmail.trim()}
                  onClick={() => void handleSaveSupplierEmail()}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 5,
                    border: "none",
                    background: "#fbbf24",
                    color: "var(--bg-base)",
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: savingSupplierEmail ? "not-allowed" : "pointer",
                    whiteSpace: "nowrap",
                  }}
                >
                  {savingSupplierEmail ? "Zapis…" : "Zapisz u dostawcy"}
                </button>
              </div>
            ) : (
              <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                Dodaj dostawcę lub uzupełnij adres w{" "}
                <Link
                  href="/admin/konfiguracje?tab=dostawcy"
                  target="_blank"
                  style={{ color: "var(--tone-info)", textDecoration: "underline" }}
                >
                  Konfiguracjach → Dostawcy <ExternalLink size={10} style={{ display: "inline" }} />
                </Link>
                .
              </div>
            )}
          </div>
        )}

        {/* Temat */}
        <div>
          <label style={{ display: "block", fontSize: 11, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>
            Temat wiadomości
          </label>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            required
            style={{
              width: "100%",
              background: "var(--bg-base)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 6,
              padding: "7px 10px",
              fontSize: 12.5,
              color: "var(--text-primary)",
              outline: "none",
              boxSizing: "border-box",
            }}
          />
        </div>

        {/* Treść */}
        <div>
          <label style={{ display: "block", fontSize: 11, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>
            Treść wiadomości
          </label>
          <textarea
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            rows={5}
            required
            style={{
              width: "100%",
              background: "var(--bg-base)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 6,
              padding: "8px 10px",
              fontSize: 12.5,
              color: "var(--text-primary)",
              outline: "none",
              resize: "vertical",
              lineHeight: 1.5,
              boxSizing: "border-box",
            }}
          />
        </div>

        {/* Podgląd tabeli pozycji */}
        <div
          style={{
            flexShrink: 0,
            background: "var(--bg-base)",
            border: "1px solid var(--border-default)",
            borderRadius: 7,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "8px 12px",
              borderBottom: "1px solid var(--border-default)",
              gap: 10,
            }}
          >
            <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-secondary)" }}>
              Tabela pozycji załączona w treści maila ({preview.items.length} poz.)
            </span>
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 11.5,
                color: "var(--text-muted)",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={includePrices}
                onChange={(e) => setIncludePrices(e.target.checked)}
              />
              Dołącz ceny w mailu
            </label>
          </div>
          {preview.items.length === 0 ? (
            <div style={{ padding: "10px 12px", fontSize: 11.5, color: "var(--text-dim)" }}>
              Brak pozycji w zamówieniu — wysłana zostanie sama treść wiadomości.
            </div>
          ) : (
            <div style={{ maxHeight: 170, overflowY: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
                <thead>
                  <tr style={{ color: "var(--text-dim)", borderBottom: "1px solid var(--border-default)" }}>
                    <th style={{ padding: "6px 8px", textAlign: "center", width: 34 }}>Lp</th>
                    <th style={{ padding: "6px 8px", textAlign: "left" }}>Pozycja</th>
                    <th style={{ padding: "6px 8px", textAlign: "right" }}>Ilość</th>
                    <th style={{ padding: "6px 8px", textAlign: "left" }}>J.m.</th>
                    {includePrices && (
                      <th style={{ padding: "6px 8px", textAlign: "right" }}>Razem</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {preview.items.map((it) => (
                    <tr key={it.lp} style={{ borderBottom: "1px solid var(--bg-surface)", color: "var(--text-secondary)" }}>
                      <td style={{ padding: "5px 8px", textAlign: "center", color: "var(--text-dim)" }}>
                        {it.lp}
                      </td>
                      <td style={{ padding: "5px 8px" }}>
                        {it.description}
                        {it.widthMm && it.heightMm && it.description !== `${it.widthMm} × ${it.heightMm} mm`
                          ? ` (${it.widthMm}×${it.heightMm})`
                          : ""}
                      </td>
                      <td style={{ padding: "5px 8px", textAlign: "right", fontWeight: 600 }}>
                        {it.quantity}
                      </td>
                      <td style={{ padding: "5px 8px", color: "var(--text-muted)" }}>{it.unit}</td>
                      {includePrices && (
                        <td style={{ padding: "5px 8px", textAlign: "right" }}>
                          {it.priceTotal.toFixed(2)} zł
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Załączniki */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              onChange={(e) => void handleFilesSelected(e.target.files)}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 10px",
                borderRadius: 6,
                border: "1px solid var(--border-subtle)",
                background: "var(--bg-base)",
                color: "var(--text-secondary)",
                fontSize: 11.5,
                fontWeight: 500,
                cursor: uploading ? "not-allowed" : "pointer",
              }}
            >
              {uploading ? (
                <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
              ) : (
                <Paperclip size={12} />
              )}
              {uploading ? "Przesyłanie…" : "Dodaj załącznik"}
            </button>
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
              Ref wątku: <code>[{preview.threadToken}]</code>
            </span>
          </div>
          {attachments.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {attachments.map((att, idx) => (
                <span
                  key={`${att.storageId}-${idx}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "3px 8px",
                    borderRadius: 5,
                    background: "rgba(56, 189, 248, 0.1)",
                    border: "1px solid rgba(56, 189, 248, 0.25)",
                    color: "var(--tone-info)",
                    fontSize: 11.5,
                  }}
                >
                  {att.fileName}
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((_, i) => i !== idx))
                    }
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "var(--text-muted)",
                      cursor: "pointer",
                      padding: 0,
                      display: "flex",
                    }}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          padding: "12px 18px",
          borderTop: "1px solid var(--border-subtle)",
          background: "var(--bg-base)",
          flexWrap: "wrap",
        }}
      >
        <button
          type="button"
          disabled={sending || savingStatusOnly}
          onClick={() => void handleStatusOnly()}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--text-muted)",
            fontSize: 11.5,
            cursor: "pointer",
            textDecoration: "underline",
          }}
        >
          {savingStatusOnly ? "Zapisywanie…" : "Tylko ustaw Zamówione (bez maila)"}
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "transparent",
              border: "1px solid var(--border-subtle)",
              borderRadius: 6,
              color: "var(--text-muted)",
              fontSize: 12,
              fontWeight: 600,
              padding: "7px 14px",
              cursor: "pointer",
            }}
          >
            Anuluj
          </button>
          <button
            type="submit"
            disabled={sending || uploading || !preview.supplierOrderEmail}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              background: preview.supplierOrderEmail ? "#2563eb" : "var(--border-subtle)",
              border: "none",
              borderRadius: 6,
              color: "#fff",
              fontSize: 12,
              fontWeight: 700,
              padding: "7px 16px",
              cursor:
                sending || uploading || !preview.supplierOrderEmail
                  ? "not-allowed"
                  : "pointer",
              opacity: sending || uploading || !preview.supplierOrderEmail ? 0.7 : 1,
            }}
          >
            {sending ? (
              <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} />
            ) : (
              <Send size={13} />
            )}
            {sending ? "Wysyłanie…" : "Wyślij e-mail i ustaw Zamówione"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function OrderEmailComposeModal({
  materialOrderId,
  onClose,
  onSent,
}: {
  materialOrderId: Id<"orderMaterialOrders"> | null;
  onClose: () => void;
  onSent?: () => void;
}) {
  const preview = useQuery(
    api.orderEmailsDb.getComposePreview,
    materialOrderId ? { materialOrderId } : "skip"
  );

  if (!materialOrderId) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9998,
        background: "rgba(0, 0, 0, 0.74)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 740,
          maxHeight: "92vh",
          background: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
          borderRadius: 10,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.85)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 18px",
            borderBottom: "1px solid var(--border-subtle)",
            background: "var(--bg-base)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 30,
                height: 30,
                borderRadius: 7,
                background: "rgba(59, 130, 246, 0.14)",
                border: "1px solid rgba(59, 130, 246, 0.3)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Mail size={15} style={{ color: "var(--tone-info)" }} />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)" }}>
                Wyślij zamówienie e-mail do dostawcy
              </div>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                {preview
                  ? `${preview.supplierName} · ${preview.materialName}`
                  : "Ładowanie podglądu zamówienia…"}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--text-muted)",
              cursor: "pointer",
              padding: 4,
            }}
          >
            <X size={16} />
          </button>
        </div>

        {!preview ? (
          <div style={{ padding: 28, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
            Wczytywanie danych zamówienia…
          </div>
        ) : (
          <ComposeModalBody
            key={preview.materialOrderId}
            preview={preview}
            onClose={onClose}
            onSent={() => onSent?.()}
          />
        )}
      </div>
    </div>
  );
}
