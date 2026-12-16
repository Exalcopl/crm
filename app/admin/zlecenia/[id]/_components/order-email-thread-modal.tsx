"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Loader2,
  Mail,
  Paperclip,
  RefreshCw,
  Send,
  X,
} from "lucide-react";

interface UploadedAttachment {
  storageId: Id<"_storage">;
  fileName: string;
  contentType?: string;
  sizeBytes?: number;
}

function fmtDateTime(ts: number): string {
  return new Date(ts).toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function OrderEmailThreadModal({
  materialOrderId,
  orderTitle,
  onClose,
  onOpenCompose,
}: {
  materialOrderId: Id<"orderMaterialOrders"> | null;
  orderTitle?: string;
  onClose: () => void;
  onOpenCompose: (id: Id<"orderMaterialOrders">) => void;
}) {
  const thread = useQuery(
    api.orderEmailsDb.listByMaterialOrder,
    materialOrderId ? { materialOrderId } : "skip"
  );
  const refreshInbox = useAction(api.orderEmails.refreshInbox);
  const sendOrderEmail = useAction(api.orderEmails.sendOrderEmail);
  const generateUploadUrl = useMutation(api.orderEmailsDb.generateUploadUrl);

  const [refreshing, setRefreshing] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [htmlPreviewIds, setHtmlPreviewIds] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!materialOrderId) return null;

  async function handleRefresh() {
    setRefreshing(true);
    try {
      const res = await refreshInbox({});
      if (res.matched > 0) {
        toast.success(`Pobrano nowych odpowiedzi w wątkach: ${res.matched}`);
      } else {
        toast.info("Brak nowych wiadomości w skrzynce zamowienia@exalco.pl");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd synchronizacji IMAP");
    } finally {
      setRefreshing(false);
    }
  }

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
        if (!res.ok) throw new Error(`Błąd przesyłania ${file.name}`);
        const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
        next.push({
          storageId,
          fileName: file.name,
          contentType: file.type || undefined,
          sizeBytes: file.size,
        });
      }
      if (next.length > 0) setAttachments((prev) => [...prev, ...next]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd uploadu załącznika");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!materialOrderId || !thread) return;
    if (!replyText.trim()) {
      toast.error("Wpisz treść odpowiedzi.");
      return;
    }
    const baseSubject =
      thread.emails[0]?.subject || `Zamówienie ${orderTitle ?? ""} [${thread.threadToken}]`;
    const replySubject = baseSubject.toLowerCase().startsWith("re:")
      ? baseSubject
      : `Re: ${baseSubject}`;

    setSendingReply(true);
    try {
      await sendOrderEmail({
        materialOrderId,
        subject: replySubject,
        noteText: replyText.trim(),
        includeItemsTable: false,
        includePrices: false,
        markAsOrdered: false,
        attachments: attachments.length > 0 ? attachments : undefined,
      });
      toast.success("Wysłano odpowiedź w wątku");
      setReplyText("");
      setAttachments([]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd wysyłania odpowiedzi");
    } finally {
      setSendingReply(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9997,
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
          maxWidth: 780,
          maxHeight: "90vh",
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
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 18px",
            borderBottom: "1px solid var(--border-subtle)",
            background: "var(--bg-base)",
            gap: 12,
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <div
              style={{
                width: 30,
                height: 30,
                borderRadius: 7,
                background: "rgba(56, 189, 248, 0.14)",
                border: "1px solid rgba(56, 189, 248, 0.3)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Mail size={15} style={{ color: "var(--tone-info)" }} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: "var(--text-primary)",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                Wątek e-mail · {orderTitle || thread?.supplierName || "Zamówienie"}
              </div>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                {thread
                  ? `Do: ${thread.supplierOrderEmail || "brak adresu na zamówienia"} · Ref: [${thread.threadToken}]`
                  : "Wczytywanie…"}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "5px 10px",
                borderRadius: 6,
                border: "1px solid var(--border-subtle)",
                background: "var(--bg-surface)",
                color: "var(--text-secondary)",
                fontSize: 11.5,
                fontWeight: 600,
                cursor: refreshing ? "not-allowed" : "pointer",
              }}
            >
              <RefreshCw
                size={12}
                style={refreshing ? { animation: "spin 1s linear infinite" } : undefined}
              />
              {refreshing ? "Sprawdzanie…" : "Odśwież pocztę"}
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCompose(materialOrderId);
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "5px 10px",
                borderRadius: 6,
                border: "1px solid rgba(59, 130, 246, 0.35)",
                background: "rgba(59, 130, 246, 0.14)",
                color: "var(--tone-info)",
                fontSize: 11.5,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <Send size={11} />
              Nowe zamówienie e-mail
            </button>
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
        </div>

        {/* Thread messages */}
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
          {!thread ? (
            <div style={{ textAlign: "center", color: "var(--text-muted)", padding: 24, fontSize: 13 }}>
              Wczytywanie wątku wiadomości…
            </div>
          ) : thread.emails.length === 0 ? (
            <div
              style={{
                textAlign: "center",
                padding: "32px 16px",
                background: "var(--bg-base)",
                border: "1px dashed var(--border-subtle)",
                borderRadius: 8,
                color: "var(--text-muted)",
                fontSize: 13,
              }}
            >
              <div style={{ marginBottom: 10 }}>
                Dla tego zamówienia nie wysłano jeszcze żadnej wiadomości z systemu.
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCompose(materialOrderId);
                }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "7px 14px",
                  borderRadius: 6,
                  border: "none",
                  background: "#2563eb",
                  color: "#fff",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Send size={12} />
                Wyślij zamówienie e-mail do dostawcy
              </button>
            </div>
          ) : (
            thread.emails.map((em) => {
              const isOut = em.direction === "outbound";
              const isFailed = em.status === "failed";
              const showHtml = Boolean(em.htmlBody && htmlPreviewIds[em._id]);
              return (
                <div
                  key={em._id}
                  style={{
                    flexShrink: 0,
                    background: "var(--bg-base)",
                    border: `1px solid ${
                      isFailed
                        ? "rgba(248, 81, 73, 0.4)"
                        : isOut
                          ? "rgba(59, 130, 246, 0.3)"
                          : "rgba(52, 211, 153, 0.35)"
                    }`,
                    borderRadius: 8,
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      padding: "9px 12px",
                      background: isFailed
                        ? "rgba(248, 81, 73, 0.08)"
                        : isOut
                          ? "rgba(59, 130, 246, 0.08)"
                          : "rgba(16, 185, 129, 0.08)",
                      borderBottom: "1px solid var(--border-default)",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12 }}>
                      {isOut ? (
                        <ArrowUpRight size={14} style={{ color: "var(--tone-info)" }} />
                      ) : (
                        <ArrowDownLeft size={14} style={{ color: "var(--tone-success)" }} />
                      )}
                      <span style={{ fontWeight: 700, color: "var(--text-primary)" }}>
                        {isOut ? `Wysłano (${em.from})` : `Odpowiedź od ${em.from}`}
                      </span>
                      {em.sentByName && isOut && (
                        <span style={{ color: "var(--text-muted)", fontSize: 11 }}>
                          · {em.sentByName}
                        </span>
                      )}
                      {isFailed && (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            color: "var(--tone-danger)",
                            fontSize: 11,
                            fontWeight: 600,
                          }}
                        >
                          <AlertCircle size={12} /> Błąd wysyłki
                        </span>
                      )}
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {em.htmlBody && (
                        <button
                          type="button"
                          onClick={() =>
                            setHtmlPreviewIds((prev) => ({
                              ...prev,
                              [em._id]: !prev[em._id],
                            }))
                          }
                          style={{
                            background: "transparent",
                            border: "1px solid var(--border-subtle)",
                            borderRadius: 4,
                            color: "var(--text-muted)",
                            fontSize: 10.5,
                            padding: "2px 7px",
                            cursor: "pointer",
                          }}
                        >
                          {showHtml ? "Widok tekstowy" : "Podgląd HTML"}
                        </button>
                      )}
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        {fmtDateTime(em.sentAt)}
                      </span>
                    </div>
                  </div>

                  <div style={{ padding: "10px 12px" }}>
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 6 }}>
                      <strong style={{ color: "var(--text-secondary)" }}>Temat:</strong> {em.subject}
                      <span style={{ marginLeft: 10 }}>
                        <strong style={{ color: "var(--text-secondary)" }}>Do:</strong> {em.to.join(", ")}
                      </span>
                    </div>

                    {em.aiExtraction && (
                      <div
                        style={{
                          marginBottom: 8,
                          padding: "6px 10px",
                          borderRadius: 6,
                          background: "rgba(139, 92, 246, 0.1)",
                          border: "1px solid rgba(167, 139, 250, 0.3)",
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                          fontSize: 11.5,
                          color: "#ddd6fe",
                        }}
                      >
                        <span
                          style={{
                            padding: "1px 6px",
                            borderRadius: 4,
                            background: em.aiExtraction.confirmed
                              ? "rgba(16, 185, 129, 0.2)"
                              : "rgba(255, 255, 255, 0.08)",
                            color: em.aiExtraction.confirmed ? "var(--tone-success)" : "var(--text-secondary)",
                            fontWeight: 700,
                            fontSize: 10.5,
                          }}
                        >
                          {em.aiExtraction.confirmed
                            ? "AI: Potwierdzono zamówienie"
                            : "AI: Bez potwierdzenia"}
                        </span>
                        {em.aiExtraction.pickupDate && (
                          <span
                            style={{
                              padding: "1px 6px",
                              borderRadius: 4,
                              background: "rgba(167, 139, 250, 0.2)",
                              color: "#e9d5ff",
                              fontFamily: "var(--mono)",
                              fontWeight: 600,
                              fontSize: 10.5,
                            }}
                          >
                            Data odbioru: {em.aiExtraction.pickupDate}
                          </span>
                        )}
                        {em.aiExtraction.summary && (
                          <span style={{ color: "var(--tone-violet)" }}>{em.aiExtraction.summary}</span>
                        )}
                      </div>
                    )}

                    {isFailed && em.errorMessage && (
                      <div
                        style={{
                          marginBottom: 8,
                          padding: "6px 10px",
                          borderRadius: 5,
                          background: "rgba(248, 81, 73, 0.1)",
                          color: "var(--tone-danger)",
                          fontSize: 11.5,
                        }}
                      >
                        {em.errorMessage}
                      </div>
                    )}

                    {showHtml && em.htmlBody ? (
                      <iframe
                        title={`email-html-${em._id}`}
                        sandbox=""
                        srcDoc={em.htmlBody}
                        style={{
                          width: "100%",
                          minHeight: 260,
                          border: "1px solid var(--border-subtle)",
                          borderRadius: 6,
                          background: "#ffffff",
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          fontSize: 12.5,
                          color: "var(--text-primary)",
                          lineHeight: 1.55,
                          whiteSpace: "pre-wrap",
                          wordBreak: "break-word",
                        }}
                      >
                        {em.textBody}
                      </div>
                    )}

                    {em.attachments && em.attachments.length > 0 && (
                      <div
                        style={{
                          marginTop: 10,
                          paddingTop: 8,
                          borderTop: "1px solid var(--border-default)",
                          display: "flex",
                          flexWrap: "wrap",
                          gap: 6,
                        }}
                      >
                        {em.attachments.map((att, idx) =>
                          att.url ? (
                            <a
                              key={`${att.fileName}-${idx}`}
                              href={att.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 5,
                                padding: "3px 9px",
                                borderRadius: 5,
                                background: "rgba(56, 189, 248, 0.1)",
                                border: "1px solid rgba(56, 189, 248, 0.25)",
                                color: "var(--tone-info)",
                                fontSize: 11.5,
                                textDecoration: "none",
                              }}
                            >
                              <Download size={11} />
                              {att.fileName}
                            </a>
                          ) : (
                            <span
                              key={`${att.fileName}-${idx}`}
                              style={{ fontSize: 11.5, color: "var(--text-muted)" }}
                            >
                              <Paperclip size={11} style={{ display: "inline", marginRight: 4 }} />
                              {att.fileName}
                            </span>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Reply composer */}
        {thread && (
          <form
            onSubmit={(e) => void handleSendReply(e)}
            style={{
              flexShrink: 0,
              padding: "12px 18px",
              borderTop: "1px solid var(--border-subtle)",
              background: "var(--bg-base)",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            {!thread.supplierOrderEmail ? (
              <div style={{ fontSize: 12, color: "var(--tone-warning)" }}>
                Brak pola „Email na zamówienia” u dostawcy — uzupełnij je w{" "}
                <Link
                  href="/admin/konfiguracje?tab=dostawcy"
                  target="_blank"
                  style={{ color: "var(--tone-info)", textDecoration: "underline" }}
                >
                  Konfiguracjach → Dostawcy
                </Link>
                , aby wysyłać wiadomości.
              </div>
            ) : (
              <>
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  rows={2}
                  placeholder={`Odpowiedz w wątku do ${thread.supplierOrderEmail}…`}
                  style={{
                    width: "100%",
                    background: "var(--bg-surface)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 6,
                    padding: "8px 10px",
                    fontSize: 12.5,
                    color: "var(--text-primary)",
                    outline: "none",
                    resize: "vertical",
                    boxSizing: "border-box",
                  }}
                />
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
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
                        gap: 5,
                        padding: "5px 10px",
                        borderRadius: 5,
                        border: "1px solid var(--border-subtle)",
                        background: "var(--bg-surface)",
                        color: "var(--text-secondary)",
                        fontSize: 11.5,
                        cursor: uploading ? "not-allowed" : "pointer",
                      }}
                    >
                      <Paperclip size={12} />
                      {uploading ? "Przesyłanie…" : "Załącz plik"}
                    </button>
                    {attachments.map((att, idx) => (
                      <span
                        key={`${att.storageId}-${idx}`}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "2px 7px",
                          borderRadius: 4,
                          background: "rgba(56, 189, 248, 0.1)",
                          color: "var(--tone-info)",
                          fontSize: 11,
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
                          }}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={sendingReply || uploading || !replyText.trim()}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "6px 14px",
                      borderRadius: 6,
                      border: "none",
                      background: "#2563eb",
                      color: "#fff",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor:
                        sendingReply || uploading || !replyText.trim()
                          ? "not-allowed"
                          : "pointer",
                      opacity: sendingReply || uploading || !replyText.trim() ? 0.65 : 1,
                    }}
                  >
                    {sendingReply ? (
                      <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
                    ) : (
                      <Send size={12} />
                    )}
                    {sendingReply ? "Wysyłanie…" : "Wyślij odpowiedź"}
                  </button>
                </div>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
