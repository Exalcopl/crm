"use node";

import { getAuthUserId } from "@convex-dev/auth/server";
import { ImapFlow } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  applyMappingToCsv,
  decodeCsvBuffer,
  heuristicSchemaFromHeaders,
  matchPresetSchema,
  parseCsvRaw,
  type CsvMappingSchema,
} from "./_lib/csvPzParser";

export const PZ_EMAIL_SYSTEM_PROMPT = `Jesteś precyzyjnym asystentem systemu WMS/CRM firmy Exalco (producent stolarki aluminiowej, fasad, szyb i konstrukcji) analizującym przychodzące wiadomości e-mail ze skrzynki wz@exalco.pl.

Twoim zadaniem jest:
1. Ocenić, czy wiadomość (wraz z załącznikami: PDF, obraz/skan, CSV lub treść maila) stanowi dokument dostawy / podstawę do utworzenia Przyjęcia Zewnętrznego (PZ) w magazynie WMS.
2. Wyekstrahować metadane dokumentu (dostawca, numer WZ/dostawy, data dostawy) oraz listę pozycji towarowych (jeśli nie ma załącznika CSV).

Zwróć WYŁĄCZNIE poprawny obiekt JSON (bez markdown, bez komentarzy, bez dodatkowego tekstu):
{
  "isPz": boolean,
  "confidence": "high" | "medium" | "low",
  "documentType": "WZ" | "PZ" | "DELIVERY_SPEC" | "INVOICE_WITH_DELIVERY" | "OTHER",
  "reason": string,
  "supplier": string | null,
  "externalDocNumber": string | null,
  "deliveryDate": "YYYY-MM-DD" | null,
  "useCsvAttachment": string | null,
  "lines": [
    {
      "description": string,
      "quantityPieces": number,
      "widthMm": number | null,
      "heightMm": number | null,
      "thicknessMm": number | null,
      "lengthMm": number | null,
      "weightKg": number | null,
      "areaM2": number | null,
      "ssccCode": string | null,
      "externalCode": string | null,
      "productionJob": string | null,
      "recipientOrderNumber": string | null,
      "supplierOrderNumber": string | null,
      "positionNo": string | null,
      "note": string | null
    }
  ]
}

ZASADY KLASYFIKACJI ("isPz"):
- Ustaw "isPz": true WYŁĄCZNIE wtedy, gdy wiadomość lub jej załącznik to realny dokument dostawy lub specyfikacja towaru do przyjęcia na magazyn:
  * dokument WZ (Wydanie Zewnętrzne) lub PZ (Przyjęcie Zewnętrzne),
  * specyfikacja dostawy / specyfikacja wysyłki / lista szyb na stojakach (w tym pliki CSV od hut szkła np. Pilkington, Saint-Gobain, Press Glass, Effect Glass, Glasspol),
  * awizacja dostawy zawierająca konkretne pozycje towarowe lub załączony dokument WZ,
  * list przewozowy (CMR / przewozowy) z listą towarów,
  * faktura VAT dokumentująca dostawę materiałów (szyby, profile, okucia, uszczelki, blachy, akcesoria) z wyszczególnionymi pozycjami towarowymi.
- Ustaw "isPz": false w przypadku:
  * autoresponderów (urlop, nieobecność, potwierdzenie otrzymania wiadomości),
  * spamu, newsletterów, reklam, powiadomień systemowych,
  * zapytań ofertowych, wycen, ofert handlowych, cenników,
  * samych potwierdzeń przyjęcia zamówienia do realizacji / produkcji BEZ dokumentu WZ i BEZ wysyłki/dostawy,
  * wezwań do zapłaty, faktur korygujących wyłącznie finansowych (rabat, cena) bez ruchu towaru,
  * ogólnej korespondencji (pytania o termin, prośba o korektę danych, dyskusje mailowe bez dokumentu WZ/dostawy).

ZASADY EKSTRAKCJI:
1. "reason": krótkie, konkretne uzasadnienie decyzji po polsku (maks. 160 znaków).
2. "supplier": nazwa firmy dostawcy (bez formy prawnej jeśli zbędna, np. "Pilkington", "Aluprof", "Saint-Gobain"), lub null jeśli nie da się ustalić.
3. "externalDocNumber": numer dokumentu WZ, numer dostawy lub numer zamówienia dostawcy (np. "WZ/2026/0411", "5340269"), lub null.
4. "deliveryDate": data dostawy / wydania w formacie "YYYY-MM-DD", lub null.
5. "useCsvAttachment": jeśli wiadomość ma załącznik CSV zawierający specyfikację dostawy/szyb, podaj DOKŁADNĄ nazwę tego pliku CSV (np. "specyfikacja.csv") i zostaw tablicę "lines": [] (wiersze zostaną wczytane deterministycznie z CSV). W przeciwnym razie ustaw null.
6. "lines": jeśli "isPz": true i "useCsvAttachment": null, wypisz każdą pozycję towarową z dokumentu WZ/PDF/obrazu/treści maila:
   - wymiary przelicz na milimetry (mm), np. 85,5 cm -> 855, 1.80 m -> 1800,
   - "quantityPieces": dodatnia liczba całkowita (domyślnie 1),
   - "productionJob" / "recipientOrderNumber": numer zlecenia / obiektu / zamówienia klienta Exalco (np. "ZL/2026/0012", nazwa inwestycji), jeśli widoczny przy pozycji lub w nagłówku dokumentu,
   - "ssccCode": kod szyby / kod kreskowy / SSCC jeśli obecny,
   - "externalCode": indeks / kod SKU / numer katalogowy materiału jeśli obecny,
   - jeśli dokument WZ jest nieczytelny (np. zamazany skan) i nie da się odczytać pozycji, nadal ustaw "isPz": true oraz "lines": [].
7. Jeśli "isPz": false, zawsze zwróć "lines": [] i "useCsvAttachment": null.`;

function getPzMailConfig() {
  const host = process.env.ORDER_MAIL_HOST || "s66.cyber-folks.pl";
  const imapPort = Number(process.env.ORDER_MAIL_IMAP_PORT || 993);
  const user = process.env.PZ_MAIL_USER || "wz@exalco.pl";
  const pass = process.env.PZ_MAIL_PASS || process.env.ORDER_MAIL_PASS || "";

  if (!pass) {
    throw new Error(
      "Brak konfiguracji hasła poczty (ORDER_MAIL_PASS) w zmiennych środowiskowych Convex.",
    );
  }

  return { host, imapPort, user, pass };
}

function formatAddressList(addrObj: ParsedMail["from"] | ParsedMail["to"]): string[] {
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

type AiExtractedLine = {
  description?: string;
  quantityPieces: number;
  widthMm?: number;
  heightMm?: number;
  thicknessMm?: number;
  lengthMm?: number;
  weightKg?: number;
  areaM2?: number;
  ssccCode?: string;
  externalCode?: string;
  productionJob?: string;
  recipientOrderNumber?: string;
  supplierOrderNumber?: string;
  positionNo?: string;
  note?: string;
};

type AiPzEmailResult = {
  isPz: boolean;
  confidence: "high" | "medium" | "low";
  documentType: string;
  reason: string;
  supplier?: string;
  externalDocNumber?: string;
  deliveryDate?: string;
  useCsvAttachment?: string;
  lines: AiExtractedLine[];
  provider: string;
};

function toOptionalPositiveNumber(val: unknown): number | undefined {
  if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) return undefined;
  return val;
}

function toOptionalString(val: unknown): string | undefined {
  if (typeof val !== "string") return undefined;
  const t = val.trim();
  return t.length > 0 ? t : undefined;
}

export function parseAiPzEmailResponse(raw: string): Omit<AiPzEmailResult, "provider"> | null {
  const cleaned = raw
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    const isPz = parsed.isPz === true;
    const confidence: "high" | "medium" | "low" =
      parsed.confidence === "high" || parsed.confidence === "medium" || parsed.confidence === "low"
        ? parsed.confidence
        : "medium";
    const documentType =
      typeof parsed.documentType === "string" && parsed.documentType.trim()
        ? parsed.documentType.trim()
        : isPz
          ? "WZ"
          : "OTHER";
    const reason =
      typeof parsed.reason === "string" ? parsed.reason.trim().slice(0, 160) : "";
    const supplier = toOptionalString(parsed.supplier);
    const externalDocNumber = toOptionalString(parsed.externalDocNumber);
    const rawDate = toOptionalString(parsed.deliveryDate);
    const deliveryDate = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
    const useCsvAttachment = isPz ? toOptionalString(parsed.useCsvAttachment) : undefined;

    const rawLines = Array.isArray(parsed.lines) ? parsed.lines : [];
    const lines: AiExtractedLine[] = [];
    if (isPz && !useCsvAttachment) {
      for (const item of rawLines) {
        if (!item || typeof item !== "object") continue;
        const r = item as Record<string, unknown>;
        const qtyRaw = typeof r.quantityPieces === "number" ? r.quantityPieces : Number(r.quantityPieces);
        const quantityPieces = Number.isFinite(qtyRaw) && qtyRaw > 0 ? Math.round(qtyRaw) : 1;
        const description = toOptionalString(r.description);
        const widthMm = toOptionalPositiveNumber(r.widthMm);
        const heightMm = toOptionalPositiveNumber(r.heightMm);
        const thicknessMm = toOptionalPositiveNumber(r.thicknessMm);
        const lengthMm = toOptionalPositiveNumber(r.lengthMm);
        const weightKg = toOptionalPositiveNumber(r.weightKg);
        const areaM2 = toOptionalPositiveNumber(r.areaM2);
        const ssccCode = toOptionalString(r.ssccCode);
        const externalCode = toOptionalString(r.externalCode);
        const productionJob = toOptionalString(r.productionJob);
        const recipientOrderNumber = toOptionalString(r.recipientOrderNumber);
        const supplierOrderNumber = toOptionalString(r.supplierOrderNumber);
        const positionNo = toOptionalString(r.positionNo);
        const note = toOptionalString(r.note);

        if (!description && !widthMm && !heightMm && !externalCode && !ssccCode) continue;

        lines.push({
          description,
          quantityPieces,
          widthMm: widthMm !== undefined ? Math.round(widthMm) : undefined,
          heightMm: heightMm !== undefined ? Math.round(heightMm) : undefined,
          thicknessMm: thicknessMm !== undefined ? Math.round(thicknessMm) : undefined,
          lengthMm: lengthMm !== undefined ? Math.round(lengthMm) : undefined,
          weightKg,
          areaM2,
          ssccCode,
          externalCode,
          productionJob,
          recipientOrderNumber,
          supplierOrderNumber,
          positionNo,
          note,
        });
      }
    }

    return {
      isPz,
      confidence,
      documentType,
      reason,
      supplier,
      externalDocNumber,
      deliveryDate,
      useCsvAttachment,
      lines,
    };
  } catch {
    return null;
  }
}

type RawAttachmentData = {
  fileName: string;
  contentType: string;
  content: Buffer;
  storageId?: Id<"_storage">;
  sizeBytes: number;
};

function isCsvAttachment(att: RawAttachmentData): boolean {
  const lower = att.fileName.toLowerCase();
  return (
    lower.endsWith(".csv") ||
    att.contentType.toLowerCase().includes("text/csv") ||
    (lower.endsWith(".txt") && att.content.length > 0 && att.content.length < 5 * 1024 * 1024)
  );
}

function isBinaryDocAttachment(att: RawAttachmentData): boolean {
  const lower = att.fileName.toLowerCase();
  const ct = att.contentType.toLowerCase();
  return (
    ct.includes("application/pdf") ||
    lower.endsWith(".pdf") ||
    ct.includes("image/png") ||
    lower.endsWith(".png") ||
    ct.includes("image/jpeg") ||
    ct.includes("image/jpg") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    ct.includes("image/webp") ||
    lower.endsWith(".webp")
  );
}

function resolveMimeType(att: RawAttachmentData): string {
  const lower = att.fileName.toLowerCase();
  const ct = att.contentType.toLowerCase();
  if (ct.includes("pdf") || lower.endsWith(".pdf")) return "application/pdf";
  if (ct.includes("png") || lower.endsWith(".png")) return "image/png";
  if (ct.includes("webp") || lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

async function analyzePzEmailWithAi(
  ctx: ActionCtx,
  params: {
    from: string;
    subject: string;
    textBody: string;
    sentAt: number;
    attachments: RawAttachmentData[];
  },
): Promise<AiPzEmailResult | null> {
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!anthropicKey && !geminiKey) return null;

  const preferred = await ctx.runQuery(api.systemSettings.getOcrProvider, {});
  const useGemini =
    (preferred === "gemini" && Boolean(geminiKey)) || (!anthropicKey && Boolean(geminiKey));

  const refDate = new Date(params.sentAt).toISOString().split("T")[0];
  const attSummary =
    params.attachments.length > 0
      ? params.attachments.map((a) => `- ${a.fileName} (${a.contentType}, ${a.sizeBytes} B)`).join("\n")
      : "(brak załączników)";

  // Przygotuj podgląd tekstowy załączników CSV (nagłówki + pierwsze 10 wierszy)
  const csvPreviews: string[] = [];
  for (const att of params.attachments) {
    if (!isCsvAttachment(att)) continue;
    try {
      const { text } = decodeCsvBuffer(att.content);
      const previewLines = text
        .split(/\r?\n/)
        .map((l) => l.trimEnd())
        .filter(Boolean)
        .slice(0, 12)
        .join("\n");
      if (previewLines) {
        csvPreviews.push(`--- Podgląd załącznika CSV: ${att.fileName} ---\n${previewLines.slice(0, 3000)}`);
      }
    } catch {
      // ignoruj niepoprawne kodowanie
    }
  }

  // Załączniki binarne (PDF / obrazy) — maks. 3 pliki, maks. 10 MB każdy
  const binaryDocs = params.attachments
    .filter((a) => isBinaryDocAttachment(a) && a.content.length > 0 && a.content.length <= 10 * 1024 * 1024)
    .slice(0, 3);

  const userText = [
    `Data wiadomości: ${refDate}`,
    `Nadawca: ${params.from}`,
    `Temat: ${params.subject}`,
    `Załączniki:\n${attSummary}`,
    `\nTreść wiadomości:\n${params.textBody.slice(0, 6000)}`,
    csvPreviews.length > 0 ? `\n${csvPreviews.join("\n\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    if (useGemini && geminiKey) {
      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [{ text: userText }];
      for (const doc of binaryDocs) {
        parts.push({
          inlineData: {
            mimeType: resolveMimeType(doc),
            data: doc.content.toString("base64"),
          },
        });
      }

      for (const gModel of ["gemini-2.5-flash", "gemini-2.0-flash"]) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${gModel}:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: PZ_EMAIL_SYSTEM_PROMPT }] },
              contents: [{ parts }],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0,
                maxOutputTokens: 4096,
              },
            }),
          },
        );
        if (!res.ok) continue;
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        const parsed = parseAiPzEmailResponse(rawText);
        if (parsed) return { ...parsed, provider: `gemini:${gModel}` };
      }
    }

    if (anthropicKey) {
      const contentBlocks: Array<Record<string, unknown>> = [];
      for (const doc of binaryDocs) {
        const mime = resolveMimeType(doc);
        if (mime === "application/pdf") {
          contentBlocks.push({
            type: "document",
            source: {
              type: "base64",
              media_type: "application/pdf",
              data: doc.content.toString("base64"),
            },
          });
        } else {
          contentBlocks.push({
            type: "image",
            source: {
              type: "base64",
              media_type: mime,
              data: doc.content.toString("base64"),
            },
          });
        }
      }
      contentBlocks.push({ type: "text", text: userText });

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
            max_tokens: 4096,
            temperature: 0,
            system: PZ_EMAIL_SYSTEM_PROMPT,
            messages: [{ role: "user", content: contentBlocks }],
          }),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          content?: Array<{ type?: string; text?: string }>;
        };
        const rawText = json.content?.find((c) => c.type === "text")?.text ?? "";
        const parsed = parseAiPzEmailResponse(rawText);
        if (parsed) return { ...parsed, provider: `anthropic:${aModel}` };
      }
    }
  } catch (err) {
    console.warn("[pzEmails] Błąd analizy AI wiadomości PZ:", err);
  }

  return null;
}

async function runPzImapSyncCore(
  ctx: ActionCtx,
  triggeredByUserId?: Id<"users">,
): Promise<{
  checked: number;
  draftsCreated: number;
  skipped: number;
  failed: number;
}> {
  const cfg = getPzMailConfig();
  const state = await ctx.runQuery(internal.pzEmailsDb._getPzImapSyncState, {});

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
  let draftsCreated = 0;
  let skipped = 0;
  let failed = 0;

  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const mailbox = client.mailbox;
      const uidValidity =
        mailbox && typeof mailbox !== "boolean" ? Number(mailbox.uidValidity ?? 0) : 0;
      const uidNext =
        mailbox && typeof mailbox !== "boolean" ? Number(mailbox.uidNext ?? 1) : 1;

      let uidsToFetch: number[] = [];

      if (state && state.uidValidity === uidValidity && state.lastUid > 0) {
        if (uidNext > state.lastUid + 1) {
          const range = `${state.lastUid + 1}:*`;
          const found = await client.search({ uid: range }, { uid: true });
          uidsToFetch = (Array.isArray(found) ? found : []).filter((u) => u > state.lastUid);
        }
      } else {
        // Pierwsze uruchomienie lub zmiana UIDVALIDITY: pobierz ostatnie 3 dni
        const since = new Date(Date.now() - 3 * 86400_000);
        const found = await client.search({ since }, { uid: true });
        uidsToFetch = Array.isArray(found) ? found : [];
      }

      uidsToFetch.sort((a, b) => a - b);
      // Bezpieczny limit paczki na jedno uruchomienie crona
      if (uidsToFetch.length > 20) {
        uidsToFetch = uidsToFetch.slice(0, 20);
      }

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
            parsed.messageId?.trim() || `<pz-imap-${uidValidity}-${msg.uid}@${cfg.host}>`;

          const alreadyProcessed = await ctx.runQuery(
            internal.pzEmailsDb._hasProcessedMessage,
            { messageId, imapUid: msg.uid },
          );
          if (alreadyProcessed) {
            skipped += 1;
            continue;
          }

          const textBody =
            (parsed.text || "").trim() ||
            (typeof parsed.html === "string"
              ? parsed.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
              : "");

          const sentAt = parsed.date ? parsed.date.getTime() : Date.now();
          const finalSubject = parsed.subject?.trim() || "(Bez tematu)";
          const finalTextBody = textBody || "(Pusta wiadomość)";

          const rawAttachments: RawAttachmentData[] = [];
          for (const att of parsed.attachments ?? []) {
            if (!att.content || att.content.length === 0) continue;
            if (att.content.length > 15 * 1024 * 1024) continue;
            rawAttachments.push({
              fileName: att.filename || "zalacznik",
              contentType: att.contentType || "application/octet-stream",
              content: att.content,
              sizeBytes: att.size || att.content.length,
            });
          }

          try {
            const aiResult = await analyzePzEmailWithAi(ctx, {
              from: fromEmail,
              subject: finalSubject,
              textBody: finalTextBody,
              sentAt,
              attachments: rawAttachments,
            });

            if (!aiResult) {
              await ctx.runMutation(internal.pzEmailsDb._recordSkippedOrFailedPzEmail, {
                messageId,
                imapUid: msg.uid,
                from: fromEmail,
                to: toList.length > 0 ? toList : [cfg.user],
                subject: finalSubject,
                textBody: finalTextBody,
                sentAt,
                status: "failed",
                errorMessage: "Brak odpowiedzi z modelu AI podczas klasyfikacji wiadomości.",
              });
              failed += 1;
              continue;
            }

            const analyzedAt = Date.now();
            const aiAnalysisRecord = {
              isPz: aiResult.isPz,
              confidence: aiResult.confidence,
              documentType: aiResult.documentType,
              reason: aiResult.reason,
              supplier: aiResult.supplier,
              externalDocNumber: aiResult.externalDocNumber,
              deliveryDate: aiResult.deliveryDate,
              provider: aiResult.provider,
              analyzedAt,
            };

            if (!aiResult.isPz) {
              await ctx.runMutation(internal.pzEmailsDb._recordSkippedOrFailedPzEmail, {
                messageId,
                imapUid: msg.uid,
                from: fromEmail,
                to: toList.length > 0 ? toList : [cfg.user],
                subject: finalSubject,
                textBody: finalTextBody,
                sentAt,
                status: "skipped",
                aiAnalysis: aiAnalysisRecord,
              });
              skipped += 1;
              continue;
            }

            // Wiadomość jest PZ — zapisz załączniki do Convex storage
            const storedAttachments: Array<{
              fileName: string;
              contentType?: string;
              sizeBytes?: number;
              storageId?: Id<"_storage">;
            }> = [];
            for (const att of rawAttachments) {
              const blob = new Blob([new Uint8Array(att.content)], {
                type: att.contentType || "application/octet-stream",
              });
              const storageId = await ctx.storage.store(blob);
              storedAttachments.push({
                fileName: att.fileName,
                contentType: att.contentType,
                sizeBytes: att.sizeBytes,
                storageId,
              });
            }

            // Zbuduj listę pozycji: priorytetowo deterministyczny CSV, inaczej pozycje z AI
            let supplierHint = aiResult.supplier;
            let externalDocNumber = aiResult.externalDocNumber;
            let extraNotes: string | undefined;

            type CandidateLine = {
              rowIndex: number;
              quantityPieces: number;
              widthMm?: number;
              heightMm?: number;
              thicknessMm?: number;
              weightKg?: number;
              ssccCode?: string;
              externalCode?: string;
              description?: string;
              productionJob?: string;
              recipientOrderNumber?: string;
              supplierOrderNumber?: string;
              positionNo?: string;
              note?: string;
              customAttributes?: Record<string, unknown>;
            };

            const candidateLines: CandidateLine[] = [];

            const csvAtt =
              (aiResult.useCsvAttachment
                ? rawAttachments.find(
                    (a) => a.fileName.toLowerCase() === aiResult.useCsvAttachment!.toLowerCase(),
                  )
                : undefined) ?? rawAttachments.find((a) => isCsvAttachment(a));

            if (csvAtt && (aiResult.useCsvAttachment || aiResult.lines.length === 0)) {
              const { text } = decodeCsvBuffer(csvAtt.content);
              const raw = parseCsvRaw(text);
              if (raw.headers.length > 0 && raw.rows.length > 0) {
                let schema: CsvMappingSchema | null = matchPresetSchema(raw.headers);
                if (!schema && raw.headerSignature) {
                  const prof = await ctx.runQuery(
                    internal.pzEmailsDb._getCsvProfileBySignature,
                    { headerSignature: raw.headerSignature },
                  );
                  if (prof?.mapping) schema = prof.mapping as CsvMappingSchema;
                }
                if (!schema) {
                  schema = heuristicSchemaFromHeaders(raw.headers);
                }

                const parsedCsv = applyMappingToCsv(raw.headers, raw.rows, schema);
                if (!supplierHint && schema.suggestedSupplier) {
                  supplierHint = schema.suggestedSupplier;
                }
                if (!externalDocNumber && parsedCsv.supplierOrders.length > 0) {
                  externalDocNumber = parsedCsv.supplierOrders.join(", ");
                }
                extraNotes = `Załącznik CSV: ${csvAtt.fileName} (${parsedCsv.totals.totalPieces} szt.)`;

                for (const l of parsedCsv.lines) {
                  candidateLines.push({
                    rowIndex: l.rowIndex,
                    quantityPieces: l.quantityPieces,
                    widthMm: l.widthMm,
                    heightMm: l.heightMm,
                    thicknessMm: l.thicknessMm,
                    weightKg: l.weightKg,
                    ssccCode: l.ssccCode,
                    externalCode: l.externalCode,
                    description: l.description,
                    productionJob: l.productionJob,
                    recipientOrderNumber: l.recipientOrderNumber,
                    supplierOrderNumber: l.supplierOrderNumber,
                    positionNo: l.positionNo,
                    note: l.note,
                    customAttributes: {
                      glazingType: l.description,
                      areaM2: l.areaM2,
                      recipientOrderNumber: l.recipientOrderNumber,
                      supplierOrderNumber: l.supplierOrderNumber,
                      positionNo: l.positionNo,
                      productionJob: l.productionJob,
                      producedAt: l.producedAt,
                    },
                  });
                }
              }
            }

            if (candidateLines.length === 0 && aiResult.lines.length > 0) {
              aiResult.lines.forEach((l, idx) => {
                const noteParts = [
                  l.recipientOrderNumber ? `Zam: ${l.recipientOrderNumber}` : null,
                  l.positionNo ? `Poz: ${l.positionNo}` : null,
                  l.note ?? null,
                ].filter(Boolean);
                candidateLines.push({
                  rowIndex: idx + 1,
                  quantityPieces: l.quantityPieces,
                  widthMm: l.widthMm,
                  heightMm: l.heightMm,
                  thicknessMm: l.thicknessMm,
                  weightKg: l.weightKg,
                  ssccCode: l.ssccCode,
                  externalCode: l.externalCode,
                  description: l.description,
                  productionJob: l.productionJob,
                  recipientOrderNumber: l.recipientOrderNumber,
                  supplierOrderNumber: l.supplierOrderNumber,
                  positionNo: l.positionNo,
                  note: noteParts.length > 0 ? noteParts.join(" | ") : undefined,
                  customAttributes: {
                    glazingType: l.description,
                    areaM2: l.areaM2,
                    lengthMm: l.lengthMm,
                    recipientOrderNumber: l.recipientOrderNumber,
                    supplierOrderNumber: l.supplierOrderNumber,
                    positionNo: l.positionNo,
                    productionJob: l.productionJob,
                  },
                });
              });
            }

            // Deterministyczne dopasowanie pozycji do otwartych zleceń
            const matchByRow = new Map<
              number,
              {
                matchedOrderId?: Id<"orders">;
                matchedMaterialOrderId?: Id<"orderMaterialOrders">;
                matchedItemLp?: number;
                confidence:
                  | "EXACT"
                  | "DIMENSION_EXACT"
                  | "DIMENSION_TOLERANCE"
                  | "AI_HIGH"
                  | "AI_SUGGESTION"
                  | "MANUAL"
                  | "UNMATCHED";
                duplicateSscc?: boolean;
              }
            >();

            if (candidateLines.length > 0) {
              const detMatch = await ctx.runQuery(
                internal.pzEmailsDb._matchLinesDeterministic,
                {
                  supplierHint,
                  lines: candidateLines.map((l) => ({
                    rowIndex: l.rowIndex,
                    productionJob: l.productionJob,
                    recipientOrderNumber: l.recipientOrderNumber,
                    supplierOrderNumber: l.supplierOrderNumber,
                    positionNo: l.positionNo,
                    widthMm: l.widthMm,
                    heightMm: l.heightMm,
                    quantityPieces: l.quantityPieces,
                    ssccCode: l.ssccCode,
                    description: l.description,
                  })),
                },
              );
              for (const m of detMatch.matches) {
                matchByRow.set(m.rowIndex, {
                  matchedOrderId: m.matchedOrderId,
                  matchedMaterialOrderId: m.matchedMaterialOrderId,
                  matchedItemLp: m.matchedItemLp,
                  confidence: m.confidence,
                  duplicateSscc: m.duplicateSscc,
                });
              }
            }

            const finalLines = candidateLines.map((l) => {
              const m = matchByRow.get(l.rowIndex);
              const canAssign =
                m &&
                !m.duplicateSscc &&
                m.matchedMaterialOrderId &&
                m.matchedItemLp !== undefined;
              return {
                quantityPieces: l.quantityPieces,
                widthMm: l.widthMm,
                heightMm: l.heightMm,
                thicknessMm: l.thicknessMm,
                weightKg: l.weightKg,
                ssccCode: l.ssccCode,
                externalCode: l.externalCode,
                customAttributes: l.customAttributes,
                note: l.note,
                matchedOrderId: canAssign ? m.matchedOrderId : undefined,
                matchedMaterialOrderId: canAssign ? m.matchedMaterialOrderId : undefined,
                matchedItemLp: canAssign ? m.matchedItemLp : undefined,
                matchConfidence: canAssign ? m.confidence : ("UNMATCHED" as const),
              };
            });

            const created = await ctx.runMutation(internal.pzEmailsDb._createDraftPzFromEmail, {
              triggeredByUserId,
              messageId,
              imapUid: msg.uid,
              from: fromEmail,
              to: toList.length > 0 ? toList : [cfg.user],
              subject: finalSubject,
              textBody: finalTextBody,
              sentAt,
              supplier: supplierHint,
              externalDocNumber,
              notes: extraNotes,
              attachments: storedAttachments.length > 0 ? storedAttachments : undefined,
              aiAnalysis: aiAnalysisRecord,
              lines: finalLines,
            });

            if (!created.duplicate && created.pzDocumentId) {
              draftsCreated += 1;
              // Jeśli pozostały nierozpoznane pozycje, spróbuj dopasować je przez AI
              const hasUnmatched = finalLines.some((l) => l.matchConfidence === "UNMATCHED");
              if (hasUnmatched) {
                await ctx
                  .runAction(internal.wmsCsvImport._aiMatchDraftLinesInternal, {
                    documentId: created.pzDocumentId,
                  })
                  .catch((err) => {
                    console.warn("[pzEmails] AI dopasowanie nierozpoznanych linii nie powiodło się:", err);
                  });
              }
            } else {
              skipped += 1;
            }
          } catch (err) {
            const errorMessage = err instanceof Error ? err.message : String(err);
            await ctx.runMutation(internal.pzEmailsDb._recordSkippedOrFailedPzEmail, {
              messageId,
              imapUid: msg.uid,
              from: fromEmail,
              to: toList.length > 0 ? toList : [cfg.user],
              subject: finalSubject,
              textBody: finalTextBody,
              sentAt,
              status: "failed",
              errorMessage: errorMessage.slice(0, 300),
            });
            failed += 1;
          }
        }
      } else if (uidNext > 1 && highestUid === 0) {
        highestUid = uidNext - 1;
      }

      await ctx.runMutation(internal.pzEmailsDb._savePzImapSyncState, {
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

  return { checked, draftsCreated, skipped, failed };
}

export const syncPzInboxImap = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!process.env.PZ_MAIL_PASS && !process.env.ORDER_MAIL_PASS) {
      return { checked: 0, draftsCreated: 0, skipped: 0, failed: 0, disabled: true };
    }
    return runPzImapSyncCore(ctx);
  },
});

export const refreshPzInbox = action({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return runPzImapSyncCore(ctx, userId);
  },
});
