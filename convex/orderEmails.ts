"use node";

import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const SUPPLIER_REPLY_SYSTEM_PROMPT = `Jesteś asystentem systemu CRM firmy Exalco analizującym przychodzące odpowiedzi e-mail od dostawców na złożone zamówienia materiałów.
Twoim zadaniem jest dokładne odczytanie z wiadomości dostawcy dwóch informacji i zwrócenie WYŁĄCZNIE poprawnego obiektu JSON (bez markdown, bez komentarzy):
{
  "confirmed": boolean,
  "pickupDate": "YYYY-MM-DD" | null,
  "confidence": "high" | "medium" | "low",
  "summary": string
}

Zasady interpretacji:
1. "confirmed": ustaw true WYŁĄCZNIE wtedy, gdy z odpowiedzi dostawcy jasno wynika potwierdzenie przyjęcia zamówienia do realizacji, akceptacja zamówienia, potwierdzenie wysyłki lub gotowości (np. "Potwierdzamy zamówienie", "Przyjęte do realizacji", "OK, realizujemy", "Towar będzie gotowy...").
   Ustaw false, jeśli wiadomość to: automatyczna odpowiedź (autoresponder / urlop), prośba o doprecyzowanie lub brakujące dane, odmowa / anulowanie, albo wiadomość nie zawiera potwierdzenia przyjęcia zamówienia.
2. "pickupDate": jeśli dostawca wskazał planowaną datę odbioru, dostawy, wysyłki lub gotowości towaru (np. "14.01.2027", "14 stycznia", "w przyszły czwartek", "za tydzień"), przelicz ją na format "YYYY-MM-DD" względem podanej w wiadomości daty referencyjnej. Jeśli nie wskazano żadnego konkretnego terminu, zwróć null.
   Uwaga: ignoruj datę pierwotnego zamówienia lub stare daty z cytowanej historii poprzednich wiadomości poniżej linii odpowiedzi, chyba że dostawca wyraźnie wskazuje ten termin jako datę odbioru/dostawy.
3. "confidence": "high" gdy potwierdzenie i/lub data są jednoznaczne, "medium" przy sformułowaniach pośrednich, "low" przy niejasności.
4. "summary": krótkie, zwięzłe podsumowanie odpowiedzi dostawcy po polsku (maks. 140 znaków).`;

function getMailConfig() {
  const host = process.env.ORDER_MAIL_HOST || "s66.cyber-folks.pl";
  const smtpPort = Number(process.env.ORDER_MAIL_SMTP_PORT || 465);
  const imapPort = Number(process.env.ORDER_MAIL_IMAP_PORT || 993);
  const user = process.env.ORDER_MAIL_USER || "zamowienia@exalco.pl";
  const pass = process.env.ORDER_MAIL_PASS || "";
  const fromName = process.env.ORDER_MAIL_FROM_NAME || "Exalco Zamówienia";

  if (!pass) {
    throw new Error(
      "Brak konfiguracji hasła poczty (ORDER_MAIL_PASS) w zmiennych środowiskowych Convex."
    );
  }

  return { host, smtpPort, imapPort, user, pass, fromName };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatNum(n: number, decimals = 2): string {
  return n.toLocaleString("pl-PL", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function buildOrderEmailContent(params: {
  noteText: string;
  orderNumber: string;
  customLabel?: string;
  materialName: string;
  threadToken: string;
  includeItemsTable: boolean;
  includePrices: boolean;
  items: Array<{
    lp: number;
    materialSku?: string;
    description?: string;
    glassPosition?: string;
    widthMm?: number;
    heightMm?: number;
    quantity: number;
    unit?: string;
    pricePerUnit?: number;
    priceTotal: number;
  }>;
}): { textBody: string; htmlBody: string } {
  const noteTrimmed = params.noteText.trim();
  const orderLabel = params.customLabel
    ? `${params.orderNumber} (${params.customLabel})`
    : params.orderNumber;

  let textItemsBlock = "";
  let htmlItemsBlock = "";

  if (params.includeItemsTable && params.items.length > 0) {
    const textLines = params.items.map((it) => {
      const desc =
        it.description ||
        it.glassPosition ||
        (it.widthMm && it.heightMm ? `${it.widthMm} × ${it.heightMm} mm` : "Pozycja");
      const dimsPart =
        it.widthMm && it.heightMm && it.description
          ? ` (${it.widthMm} × ${it.heightMm} mm)`
          : "";
      const pricePart = params.includePrices
        ? ` | cena jedn.: ${it.pricePerUnit !== undefined ? formatNum(it.pricePerUnit) : "—"} zł | razem: ${formatNum(it.priceTotal)} zł`
        : "";
      return `${it.lp}. ${desc}${dimsPart} — ${it.quantity} ${it.unit || "szt."}${pricePart}`;
    });

    textItemsBlock =
      `\n\n--- Pozycje zamówienia (${params.materialName}) ---\n` +
      textLines.join("\n");

    const rowsHtml = params.items
      .map((it) => {
        const desc =
          it.description ||
          it.glassPosition ||
          (it.widthMm && it.heightMm ? `${it.widthMm} × ${it.heightMm} mm` : "Pozycja");
        const dims =
          it.widthMm && it.heightMm && it.description
            ? `<div style="font-size:11px;color:#64748b;">${it.widthMm} × ${it.heightMm} mm</div>`
            : "";
        return `
          <tr>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center;color:#475569;">${it.lp}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-weight:500;">${escapeHtml(desc)}${dims}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;color:#0f172a;">${it.quantity}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#475569;">${escapeHtml(it.unit || "szt.")}</td>
            ${
              params.includePrices
                ? `<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;color:#475569;">${it.pricePerUnit !== undefined ? `${formatNum(it.pricePerUnit)} zł` : "—"}</td>
                   <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;color:#0f172a;">${formatNum(it.priceTotal)} zł</td>`
                : ""
            }
          </tr>
        `;
      })
      .join("");

    htmlItemsBlock = `
      <div style="margin-top:18px;">
        <div style="font-size:13px;font-weight:700;color:#0f172a;margin-bottom:8px;">
          Zestawienie pozycji · Zlecenie ${escapeHtml(orderLabel)} (${escapeHtml(params.materialName)})
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:13px;border:1px solid #e2e8f0;border-radius:6px;">
          <thead>
            <tr style="background:#f8fafc;color:#475569;font-size:11px;text-transform:uppercase;">
              <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center;">Lp</th>
              <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:left;">Pozycja / Opis</th>
              <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">Ilość</th>
              <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:left;">J.m.</th>
              ${
                params.includePrices
                  ? `<th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">Cena jedn.</th>
                     <th style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">Razem</th>`
                  : ""
              }
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  const textBody = `${noteTrimmed}${textItemsBlock}\n\n--\nExalco · zamowienia@exalco.pl\nRef: [${params.threadToken}]`;

  const noteHtml = escapeHtml(noteTrimmed).replace(/\n/g, "<br/>");
  const htmlBody = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;font-size:14px;line-height:1.55;color:#1e293b;max-width:720px;">
      <div>${noteHtml}</div>
      ${htmlItemsBlock}
      <div style="margin-top:22px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
        Exalco · <a href="mailto:zamowienia@exalco.pl" style="color:#2563eb;text-decoration:none;">zamowienia@exalco.pl</a>
        <span style="margin-left:10px;color:#94a3b8;font-family:monospace;">[${escapeHtml(params.threadToken)}]</span>
      </div>
    </div>
  `;

  return { textBody, htmlBody };
}

export const sendOrderEmail = action({
  args: {
    materialOrderId: v.id("orderMaterialOrders"),
    subject: v.string(),
    noteText: v.string(),
    includeItemsTable: v.optional(v.boolean()),
    includePrices: v.optional(v.boolean()),
    markAsOrdered: v.optional(v.boolean()),
    attachments: v.optional(
      v.array(
        v.object({
          storageId: v.id("_storage"),
          fileName: v.string(),
          contentType: v.optional(v.string()),
          sizeBytes: v.optional(v.number()),
        })
      )
    ),
  },
  handler: async (
    ctx,
    args
  ): Promise<{ ok: true; emailId: Id<"materialOrderEmails">; messageId: string }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");

    const cfg = getMailConfig();
    const ctxData = await ctx.runQuery(internal.orderEmailsDb._getSendContext, {
      materialOrderId: args.materialOrderId,
      callerId: userId,
    });

    if (!ctxData) {
      throw new Error("Zamówienie nie istnieje.");
    }

    const toEmail = ctxData.supplierOrderEmail;
    if (!toEmail) {
      throw new Error(
        `Dostawca „${ctxData.matOrder.supplierName}” nie ma uzupełnionego pola „Email na zamówienia”. Uzupełnij je najpierw.`
      );
    }

    const rawSubject = args.subject.trim();
    if (!rawSubject) throw new Error("Podaj temat wiadomości.");
    const tokenTag = `[${ctxData.threadToken}]`;
    const finalSubject = rawSubject.includes(tokenTag)
      ? rawSubject
      : `${rawSubject} ${tokenTag}`;

    const noteText = args.noteText.trim();
    if (!noteText) throw new Error("Podaj treść wiadomości.");

    const { textBody, htmlBody } = buildOrderEmailContent({
      noteText,
      orderNumber: ctxData.order.orderNumber,
      customLabel: ctxData.order.customLabel,
      materialName: ctxData.matOrder.materialName,
      threadToken: ctxData.threadToken,
      includeItemsTable: args.includeItemsTable ?? true,
      includePrices: args.includePrices ?? false,
      items: ctxData.matOrder.items,
    });

    // Pobierz załączniki ze Storage do wysyłki
    const nodemailerAttachments: Array<{
      filename: string;
      content: Buffer;
      contentType?: string;
    }> = [];
    for (const att of args.attachments ?? []) {
      const blob = await ctx.storage.get(att.storageId);
      if (blob) {
        const arrayBuf = await blob.arrayBuffer();
        nodemailerAttachments.push({
          filename: att.fileName,
          content: Buffer.from(arrayBuf),
          ...(att.contentType ? { contentType: att.contentType } : {}),
        });
      }
    }

    const now = Date.now();
    const domain = cfg.user.includes("@") ? cfg.user.split("@")[1] : "exalco.pl";
    const messageId = `<mo-${String(args.materialOrderId)}-${now}-${Math.random()
      .toString(36)
      .slice(2, 8)}@${domain}>`;

    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.smtpPort,
      secure: cfg.smtpPort === 465,
      auth: {
        user: cfg.user,
        pass: cfg.pass,
      },
    });

    const bccAddress =
      toEmail.trim().toLowerCase() !== cfg.user.trim().toLowerCase()
        ? cfg.user
        : undefined;

    try {
      await transporter.sendMail({
        from: `"${cfg.fromName}" <${cfg.user}>`,
        replyTo: cfg.user,
        to: toEmail,
        ...(bccAddress ? { bcc: bccAddress } : {}),
        subject: finalSubject,
        text: textBody,
        html: htmlBody,
        messageId,
        ...(ctxData.latestMessageId ? { inReplyTo: ctxData.latestMessageId } : {}),
        ...(ctxData.references.length > 0 ? { references: ctxData.references } : {}),
        headers: {
          "X-Exalco-Order-Token": ctxData.threadToken,
        },
        ...(nodemailerAttachments.length > 0
          ? { attachments: nodemailerAttachments }
          : {}),
      });

      const emailId = await ctx.runMutation(internal.orderEmailsDb._recordOutboundEmail, {
        materialOrderId: args.materialOrderId,
        from: cfg.user,
        to: [toEmail],
        subject: finalSubject,
        textBody,
        htmlBody,
        messageId,
        ...(ctxData.latestMessageId ? { inReplyTo: ctxData.latestMessageId } : {}),
        ...(ctxData.references.length > 0 ? { references: ctxData.references } : {}),
        status: "sent",
        sentByUserId: userId,
        sentByName: ctxData.callerName,
        ...(args.attachments && args.attachments.length > 0
          ? { attachments: args.attachments }
          : {}),
        markAsOrdered: args.markAsOrdered ?? false,
        threadToken: ctxData.threadToken,
        supplierId: ctxData.supplierId,
        sentAt: now,
      });

      return { ok: true, emailId, messageId };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      await ctx.runMutation(internal.orderEmailsDb._recordOutboundEmail, {
        materialOrderId: args.materialOrderId,
        from: cfg.user,
        to: [toEmail],
        subject: finalSubject,
        textBody,
        htmlBody,
        messageId,
        ...(ctxData.latestMessageId ? { inReplyTo: ctxData.latestMessageId } : {}),
        ...(ctxData.references.length > 0 ? { references: ctxData.references } : {}),
        status: "failed",
        errorMessage,
        sentByUserId: userId,
        sentByName: ctxData.callerName,
        ...(args.attachments && args.attachments.length > 0
          ? { attachments: args.attachments }
          : {}),
        markAsOrdered: false,
        threadToken: ctxData.threadToken,
        supplierId: ctxData.supplierId,
        sentAt: now,
      });
      throw new Error(`Nie udało się wysłać e-maila przez SMTP (${cfg.host}): ${errorMessage}`);
    }
  },
});

function parseAiJsonResponse(raw: string): {
  confirmed: boolean;
  pickupDate: string | null;
  confidence: string;
  summary: string;
} | null {
  const cleaned = raw
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    const confirmed = parsed.confirmed === true;
    const rawDate =
      typeof parsed.pickupDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.pickupDate.trim())
        ? parsed.pickupDate.trim()
        : null;
    const confidence =
      parsed.confidence === "high" || parsed.confidence === "medium" || parsed.confidence === "low"
        ? parsed.confidence
        : "medium";
    const summary =
      typeof parsed.summary === "string" ? parsed.summary.trim().slice(0, 140) : "";
    return { confirmed, pickupDate: rawDate, confidence, summary };
  } catch {
    return null;
  }
}

async function analyzeSupplierReplyWithAi(
  ctx: ActionCtx,
  params: { from: string; subject: string; textBody: string; sentAt: number }
): Promise<{
  confirmed: boolean;
  pickupDate: string | null;
  confidence: string;
  summary: string;
  provider: string;
} | null> {
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!anthropicKey && !geminiKey) return null;

  const preferred = await ctx.runQuery(api.systemSettings.getOcrProvider, {});
  const useGemini = (preferred === "gemini" && Boolean(geminiKey)) || (!anthropicKey && Boolean(geminiKey));

  const refDate = new Date(params.sentAt).toISOString().split("T")[0];
  const userMessage = `Data referencyjna wiadomości: ${refDate}\nNadawca: ${params.from}\nTemat: ${params.subject}\n\nTreść odpowiedzi dostawcy:\n${params.textBody.slice(0, 6000)}`;

  try {
    if (useGemini && geminiKey) {
      for (const gModel of ["gemini-2.0-flash", "gemini-1.5-flash"]) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${gModel}:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: SUPPLIER_REPLY_SYSTEM_PROMPT }] },
              contents: [{ parts: [{ text: userMessage }] }],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0,
                maxOutputTokens: 512,
              },
            }),
          }
        );
        if (!res.ok) continue;
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        const parsed = parseAiJsonResponse(rawText);
        if (parsed) return { ...parsed, provider: `gemini:${gModel}` };
      }
    }

    if (anthropicKey) {
      for (const aModel of ["claude-haiku-4-5-20251001", "claude-sonnet-4-5-20250929"]) {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": anthropicKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: aModel,
            max_tokens: 512,
            temperature: 0,
            system: SUPPLIER_REPLY_SYSTEM_PROMPT,
            messages: [{ role: "user", content: userMessage }],
          }),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          content?: Array<{ type?: string; text?: string }>;
        };
        const rawText = json.content?.find((c) => c.type === "text")?.text ?? "";
        const parsed = parseAiJsonResponse(rawText);
        if (parsed) return { ...parsed, provider: `anthropic:${aModel}` };
      }
    }
  } catch (err) {
    console.warn("[orderEmails] Błąd analizy AI odpowiedzi dostawcy:", err);
  }

  return null;
}

function formatAddressList(
  addrObj: ParsedMail["from"] | ParsedMail["to"]
): string[] {
  if (!addrObj) return [];
  const list = Array.isArray(addrObj) ? addrObj : [addrObj];
  const out: string[] = [];
  for (const group of list) {
    for (const v of group.value ?? []) {
      if (v.address) out.push(v.address.trim());
    }
  }
  return out;
}

async function runImapSyncCore(ctx: ActionCtx): Promise<{
  checked: number;
  matched: number;
  skipped: number;
}> {
  const cfg = getMailConfig();
  const state = await ctx.runQuery(internal.orderEmailsDb._getImapSyncState, {});

  const client = new ImapFlow({
    host: cfg.host,
    port: cfg.imapPort,
    secure: cfg.imapPort === 993,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    logger: false,
  });

  let checked = 0;
  let matched = 0;
  let skipped = 0;

  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const mailbox = client.mailbox;
      const uidValidity = mailbox && typeof mailbox !== "boolean" ? Number(mailbox.uidValidity ?? 0) : 0;
      const uidNext = mailbox && typeof mailbox !== "boolean" ? Number(mailbox.uidNext ?? 1) : 1;

      let uidsToFetch: number[] = [];

      if (state && state.uidValidity === uidValidity && state.lastUid > 0) {
        if (uidNext > state.lastUid + 1) {
          const range = `${state.lastUid + 1}:*`;
          const found = await client.search({ uid: range }, { uid: true });
          uidsToFetch = (Array.isArray(found) ? found : []).filter((u) => u > state.lastUid);
        }
      } else {
        // Pierwsze uruchomienie lub zmiana UIDVALIDITY: pobierz ostatnie 14 dni
        const since = new Date(Date.now() - 14 * 86400_000);
        const found = await client.search({ since }, { uid: true });
        uidsToFetch = Array.isArray(found) ? found : [];
      }

      uidsToFetch.sort((a, b) => a - b);
      let highestUid = state?.uidValidity === uidValidity ? state.lastUid : 0;

      if (uidsToFetch.length > 0) {
        const rangeStr = uidsToFetch.join(",");
        for await (const msg of client.fetch(rangeStr, { uid: true, source: true }, { uid: true })) {
          checked += 1;
          if (msg.uid > highestUid) highestUid = msg.uid;
          if (!msg.source) {
            skipped += 1;
            continue;
          }

          const parsed = await simpleParser(msg.source);
          const fromList = formatAddressList(parsed.from);
          const fromEmail = fromList[0] || parsed.from?.text || "nieznany@nadawca";

          // Pomiń własne wiadomości wychodzące jeśli trafiły do INBOX
          if (fromEmail.toLowerCase() === cfg.user.toLowerCase()) {
            skipped += 1;
            continue;
          }

          const toList = formatAddressList(parsed.to);
          const messageId =
            parsed.messageId?.trim() ||
            `<imap-${uidValidity}-${msg.uid}@${cfg.host}>`;
          const inReplyTo = parsed.inReplyTo?.trim() || undefined;
          const references = Array.isArray(parsed.references)
            ? parsed.references.map((r) => r.trim()).filter(Boolean)
            : typeof parsed.references === "string"
              ? parsed.references
                  .split(/\s+/)
                  .map((r) => r.trim())
                  .filter(Boolean)
              : undefined;

          const uploadedAttachments: Array<{
            fileName: string;
            contentType?: string;
            sizeBytes?: number;
            storageId?: Id<"_storage">;
          }> = [];

          for (const att of parsed.attachments ?? []) {
            if (!att.content || att.content.length === 0) continue;
            // Ogranicz pojedynczy załącznik do 15 MB
            if (att.content.length > 15 * 1024 * 1024) continue;
            const blob = new Blob([new Uint8Array(att.content)], {
              type: att.contentType || "application/octet-stream",
            });
            const storageId = await ctx.storage.store(blob);
            uploadedAttachments.push({
              fileName: att.filename || "zalacznik",
              contentType: att.contentType,
              sizeBytes: att.size || att.content.length,
              storageId,
            });
          }

          const textBody =
            (parsed.text || "").trim() ||
            (typeof parsed.html === "string"
              ? parsed.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
              : "");

          const sentAt = parsed.date ? parsed.date.getTime() : Date.now();
          const finalSubject = parsed.subject?.trim() || "(Bez tematu)";
          const finalTextBody = textBody || "(Pusta wiadomość)";

          const res = await ctx.runMutation(internal.orderEmailsDb._ingestInboundEmail, {
            messageId,
            inReplyTo,
            references,
            imapUid: msg.uid,
            from: fromEmail,
            to: toList.length > 0 ? toList : [cfg.user],
            subject: finalSubject,
            textBody: finalTextBody,
            htmlBody: typeof parsed.html === "string" ? parsed.html : undefined,
            sentAt,
            attachments: uploadedAttachments.length > 0 ? uploadedAttachments : undefined,
          });

          if (res.matched && !res.duplicate) {
            matched += 1;
            if (res.emailId) {
              const aiResult = await analyzeSupplierReplyWithAi(ctx, {
                from: fromEmail,
                subject: finalSubject,
                textBody: finalTextBody,
                sentAt,
              });
              if (aiResult) {
                await ctx.runMutation(internal.orderEmailsDb._applyAiAnalysisToInboundEmail, {
                  emailId: res.emailId,
                  confirmed: aiResult.confirmed,
                  pickupDate: aiResult.pickupDate,
                  confidence: aiResult.confidence,
                  summary: aiResult.summary,
                  provider: aiResult.provider,
                });
              }
            }
          } else {
            // Jeśli wiadomość nie pasowała do żadnego zamówienia, usuń wrzucone załączniki
            if (!res.matched) {
              for (const uAtt of uploadedAttachments) {
                if (uAtt.storageId) {
                  await ctx.storage.delete(uAtt.storageId).catch(() => {});
                }
              }
            }
            skipped += 1;
          }
        }
      } else if (uidNext > 1 && highestUid === 0) {
        highestUid = uidNext - 1;
      }

      await ctx.runMutation(internal.orderEmailsDb._saveImapSyncState, {
        lastUid: highestUid,
        uidValidity,
        lastSyncedAt: Date.now(),
      });
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }

  return { checked, matched, skipped };
}

export const syncInboxImap = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!process.env.ORDER_MAIL_PASS) {
      return { checked: 0, matched: 0, skipped: 0, disabled: true };
    }
    return runImapSyncCore(ctx);
  },
});

export const refreshInbox = action({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return runImapSyncCore(ctx);
  },
});
