import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { auth } from "./auth";
import { extractPartnerSenderName } from "./_lib/partnerSender";

const http = httpRouter();
auth.addHttpRoutes(http);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

// CORS preflight for gallery endpoint
http.route({
  pathPrefix: "/api/gallery/",
  method: "OPTIONS",
  handler: httpAction(async () => {
    return new Response(null, { status: 204, headers: corsHeaders });
  }),
});

// Public gallery endpoint: GET /api/gallery/{typeName}
http.route({
  pathPrefix: "/api/gallery/",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const pathParts = url.pathname.split("/").filter(Boolean);
    // pathParts = ["api", "gallery", "typeName"]
    const typeName = decodeURIComponent(pathParts[2] || "");

    if (!typeName) {
      return new Response(
        JSON.stringify({ error: "Missing type name in URL" }),
        { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const result = await ctx.runQuery(
      internal.projectTypeGallery.listByTypeNameInternal,
      { typeName }
    );

    if (!result) {
      return new Response(
        JSON.stringify({ error: `Project type "${typeName}" not found` }),
        { status: 404, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=60",
        ...corsHeaders,
      },
    });
  }),
});

// CORS preflight for configurator endpoint
http.route({
  pathPrefix: "/api/configurator/",
  method: "OPTIONS",
  handler: httpAction(async () => {
    return new Response(null, { status: 204, headers: corsHeaders });
  }),
});

// Public configurator structure: GET /api/configurator/{slug}
// Jedno źródło prawdy dla konfiguratora na stronie www.
http.route({
  pathPrefix: "/api/configurator/",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const pathParts = url.pathname.split("/").filter(Boolean);
    // pathParts = ["api", "configurator", "slug"]
    const slug = decodeURIComponent(pathParts[2] || "").toLowerCase();

    if (!slug) {
      return new Response(
        JSON.stringify({ error: "Missing configurator slug in URL" }),
        { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const result = await ctx.runQuery(internal.configurator.getStructureInternal, { slug });

    if (!result) {
      return new Response(
        JSON.stringify({ error: `Configurator "${slug}" not found` }),
        { status: 404, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=60",
        ...corsHeaders,
      },
    });
  }),
});

/* ── Lead API (website → CRM integration) ──────────────────────── */

const leadCorsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

const LEAD_SLUG_TO_PROJECT_TYPE: Record<string, string> = {
  pergola: "Pergola",
  zadaszenia: "Zadaszenia",
  stolarka: "Stolarka aluminiowa",
};

// CORS preflight for lead endpoints
http.route({
  pathPrefix: "/api/lead/",
  method: "OPTIONS",
  handler: httpAction(async () => {
    return new Response(null, { status: 204, headers: leadCorsHeaders });
  }),
});

// POST /api/lead/upload-session — create public upload session
http.route({
  path: "/api/lead/upload-session",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const json = (obj: Record<string, unknown>, status: number) =>
      new Response(JSON.stringify(obj), {
        status,
        headers: { "Content-Type": "application/json", ...leadCorsHeaders },
      });

    // API key validation
    const apiKey = process.env.WEBSITE_API_KEY;
    if (!apiKey) {
      return json({ success: false, error: "Server misconfigured" }, 500);
    }

    const authHeader = request.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
    if (!token || token !== apiKey) {
      return json({ success: false, error: "Unauthorized" }, 401);
    }

    let body: { quoteId?: string; token?: string; fileName?: string; fileSize?: number };
    try {
      body = await request.json();
    } catch {
      return json({ success: false, error: "Invalid JSON body" }, 400);
    }

    const { quoteId, token: uploadToken, fileName, fileSize } = body;
    if (!quoteId || !uploadToken || !fileName || fileSize === undefined) {
      return json({ success: false, error: "Brakujące wymagane pola" }, 400);
    }

    try {
      const result = await ctx.runAction(
        api.sharepoint.createPublicUploadSession,
        {
          quoteId: quoteId as any,
          token: uploadToken,
          fileName,
          fileSize,
        }
      );
      return json({ success: true, uploadUrl: result.uploadUrl }, 200);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Błąd serwera";
      return json({ success: false, error: message }, 400);
    }
  }),
});

// POST /api/lead/{slug} — create quote from website form
http.route({
  pathPrefix: "/api/lead/",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const json = (obj: Record<string, unknown>, status: number) =>
      new Response(JSON.stringify(obj), {
        status,
        headers: { "Content-Type": "application/json", ...leadCorsHeaders },
      });

    // API key validation
    const apiKey = process.env.WEBSITE_API_KEY;
    if (!apiKey) {
      return json({ success: false, error: "Server misconfigured" }, 500);
    }

    const authHeader = request.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : "";
    if (!token || token !== apiKey) {
      return json({ success: false, error: "Unauthorized" }, 401);
    }

    // Resolve project type from URL slug
    const url = new URL(request.url);
    const pathParts = url.pathname.split("/").filter(Boolean);
    // pathParts = ["api", "lead", "<slug>"]
    const slug = (pathParts[2] ?? "").toLowerCase();
    const projectType = LEAD_SLUG_TO_PROJECT_TYPE[slug];

    if (!projectType) {
      return json(
        {
          success: false,
          error: `Unknown endpoint. Valid: ${Object.keys(LEAD_SLUG_TO_PROJECT_TYPE).map((s) => `/api/lead/${s}`).join(", ")}`,
        },
        404,
      );
    }

    // Parse request body
    let body: { name?: string; phone?: string; email?: string; description?: string; configuration?: unknown };
    try {
      body = await request.json();
    } catch {
      return json({ success: false, error: "Invalid JSON body" }, 400);
    }

    const name = (body.name ?? "").trim();
    if (!name) {
      return json({ success: false, error: "Pole 'name' jest wymagane" }, 400);
    }

    const phone = (body.phone ?? "").trim() || undefined;
    const email = (body.email ?? "").trim() || undefined;
    if (!phone && !email) {
      return json(
        { success: false, error: "Podaj 'phone' lub 'email'" },
        400,
      );
    }

    // Create the lead
    try {
      const result = await ctx.runMutation(
        internal.quotes.createFromLead,
        {
          contact: { name, phone, email },
          projectType,
          description: body.description?.trim() || undefined,
          configuration: body.configuration ?? undefined,
        },
      );

      return json(
        {
          success: true,
          code: result.code,
          quoteId: result.quoteId,
          uploadToken: result.uploadToken,
        },
        201,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Internal error";
      return json({ success: false, error: message }, 400);
    }
  }),
});

// ─── SharePoint Webhook ────────────────────────────────────────────────────────

// SharePoint sends a GET with validationToken to verify the endpoint during subscription
// Then sends POST notifications when items change.
http.route({
  path: "/api/sharepoint/webhook",
  method: "GET",
  handler: httpAction(async (_ctx, request) => {
    const url = new URL(request.url);
    const validationToken = url.searchParams.get("validationToken");
    if (validationToken) {
      // Respond with the validation token as plain text to confirm endpoint ownership
      return new Response(validationToken, {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }
    return new Response("OK", { status: 200 });
  }),
});

http.route({
  path: "/api/sharepoint/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    // Parse notification payload
    let body: {
      value?: Array<{
        clientState?: string;
        subscriptionId?: string;
        changeType?: string;
      }>;
    };
    try {
      body = await request.json();
    } catch {
      return new Response("Bad request", { status: 400 });
    }

    const notifications = body.value ?? [];

    for (const notification of notifications) {
      const clientState = notification.clientState ?? "";
      // clientState = "quoteId:<id>"
      const match = clientState.match(/^quoteId:(.+)$/);
      if (!match) continue;

      const quoteId = match[1] as string;
      // Schedule handling asynchronously — SharePoint requires fast response
      await ctx.scheduler.runAfter(
        0,
        internal.sharepointWebhook.handleWycenaFolderChanged,
        { quoteId: quoteId as any },
      );
    }

    // Must respond 202 within a few seconds for SharePoint to accept
    return new Response(null, { status: 202 });
  }),
});

// ─── Partner API: CORS preflight ───────────────────────────────────────────────
const partnerCorsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, X-Api-Key, X-Partner-User, X-User-Name, X-Author-Name",
  "Access-Control-Max-Age": "86400",
};

http.route({
  path: "/api/partner/orders",
  method: "OPTIONS",
  handler: httpAction(async () => {
    return new Response(null, { status: 204, headers: partnerCorsHeaders });
  }),
});

// ─── Partner API: POST /api/partner/orders ─────────────────────────────────────
//
// Tworzy zlecenie w imieniu zewnętrznego Partnera.
// Uwierzytelnienie: nagłówek X-Api-Key z kluczem wygenerowanym w panelu CRM.
//
// Request body: { "valueNetto": 12500.00 }
// Response:     { "success": true, "orderNumber": "ZL/2026/042", "orderId": "..." }
//
http.route({
  path: "/api/partner/orders",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const jsonHeaders = {
      "Content-Type": "application/json",
      ...partnerCorsHeaders,
    };

    // 1. Uwierzytelnienie: X-Api-Key
    const rawKey = request.headers.get("X-Api-Key");
    if (!rawKey || !rawKey.startsWith("pk_live_")) {
      return new Response(
        JSON.stringify({ success: false, error: "Brak lub nieprawidłowy nagłówek X-Api-Key." }),
        { status: 401, headers: jsonHeaders }
      );
    }

    // 2. Hash klucza i wyszukanie Partnera
    const encoder = new TextEncoder();
    const data = encoder.encode(rawKey);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const keyHash = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

    const partner = await ctx.runQuery(internal.partners.getByApiKeyHash, { hash: keyHash });

    if (!partner) {
      return new Response(
        JSON.stringify({ success: false, error: "Nieznany klucz API." }),
        { status: 401, headers: jsonHeaders }
      );
    }

    if (!partner.isActive) {
      return new Response(
        JSON.stringify({ success: false, error: "Konto Partnera jest nieaktywne." }),
        { status: 403, headers: jsonHeaders }
      );
    }

    // 3. Parsowanie body
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: "Nieprawidłowy JSON w body requestu." }),
        { status: 400, headers: jsonHeaders }
      );
    }

    const valueNetto = typeof body.valueNetto === "number" ? body.valueNetto : parseFloat(body.valueNetto as string);
    if (isNaN(valueNetto) || valueNetto <= 0) {
      return new Response(
        JSON.stringify({ success: false, error: "Pole 'valueNetto' jest wymagane i musi być liczbą większą od 0." }),
        { status: 422, headers: jsonHeaders }
      );
    }

    // 4. Pobranie danych klienta
    const client = await ctx.runQuery(internal.clients._getInternal, { id: partner.clientId });
    if (!client) {
      return new Response(
        JSON.stringify({ success: false, error: "Konfiguracja Partnera jest nieprawidłowa — brak klienta." }),
        { status: 500, headers: jsonHeaders }
      );
    }

    // 5. Tworzenie zlecenia
    const partnerCompanyNames = [partner.name, partner.clientName];
    const companyAuthor =
      partner.name?.trim().toUpperCase() === "ADK"
        ? "ADK Okna"
        : partner.name?.trim() || partner.clientName?.trim() || "ADK Okna";
    const partnerUserName = extractPartnerSenderName(
      body,
      request.headers,
      partnerCompanyNames
    );

    let notes:
      | string
      | Array<string | { text: string; partnerUserName?: string }>
      | undefined;
    if (typeof body.notes === "string") {
      notes = body.notes;
    } else if (Array.isArray(body.notes)) {
      const mapped: Array<string | { text: string; partnerUserName?: string }> = [];
      for (const item of body.notes) {
        if (typeof item === "string") {
          mapped.push(item);
        } else if (item && typeof item === "object" && !Array.isArray(item)) {
          const itemRec = item as Record<string, unknown>;
          const itemText =
            typeof itemRec.text === "string"
              ? itemRec.text
              : typeof itemRec.note === "string"
                ? itemRec.note
                : typeof itemRec.message === "string"
                  ? itemRec.message
                  : "";
          if (itemText.trim()) {
            const itemSender = extractPartnerSenderName(
              itemRec,
              null,
              partnerCompanyNames
            );
            mapped.push({
              text: itemText,
              ...(itemSender ? { partnerUserName: itemSender } : {}),
            });
          }
        }
      }
      notes = mapped;
    }

    let result: { orderId: string; orderNumber: string };
    try {
      result = await ctx.runMutation(internal.orders.createFromPartnerApi, {
        partnerId: partner._id,
        clientId: partner.clientId,
        clientName: partner.clientName,
        clientEmail: client.email,
        clientPhone: client.phoneRaw,
        projectType: partner.projectType,
        valueNetto,
        margin: partner.margin,
        notes,
        authorName: companyAuthor,
        ...(partnerUserName ? { partnerUserName } : {}),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Błąd wewnętrzny serwera.";
      return new Response(
        JSON.stringify({ success: false, error: message }),
        { status: 500, headers: jsonHeaders }
      );
    }

    // 6. Aktualizacja statystyk Partnera i zarejestrowanie webhookUrl
    const incomingWebhookUrl = typeof body.webhookUrl === "string" ? body.webhookUrl : (typeof body.callbackUrl === "string" ? body.callbackUrl : undefined);
    if (incomingWebhookUrl && incomingWebhookUrl.trim()) {
      await ctx.runMutation(internal.partners.updateWebhookUrlInternal, {
        id: partner._id,
        webhookUrl: incomingWebhookUrl.trim(),
      });
    }

    await ctx.runMutation(internal.partners.recordApiUsage, { id: partner._id });

    // 7. Odpowiedź
    return new Response(
      JSON.stringify({
        success: true,
        orderNumber: result.orderNumber,
        orderId: result.orderId,
        clientName: partner.clientName,
      }),
      { status: 201, headers: jsonHeaders }
    );
  }),
});

// ─── Partner API: OPTIONS for upload-file ─────────────────────────────────────
http.route({
  path: "/api/partner/orders/upload-file",
  method: "OPTIONS",
  handler: httpAction(async () => {
    return new Response(null, { status: 204, headers: partnerCorsHeaders });
  }),
});

// ─── Partner API: POST /api/partner/orders/upload-file ─────────────────────────
//
// Przesyła plik do folderu "Dokumentacja" danego zlecenia.
// Uwierzytelnienie: nagłówek X-Api-Key.
//
// Request body:
// {
//   "orderIdOrNumber": "ZL/2026/042",
//   "fileType": "RW" | "Rysunek",
//   "fileName": "rysunek_techniczny.dwg",
//   "fileBase64": "JVBERi0xLjQK..." // base64 encoded string
// }
//
http.route({
  path: "/api/partner/orders/upload-file",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const jsonHeaders = {
      "Content-Type": "application/json",
      ...partnerCorsHeaders,
    };

    // 1. Uwierzytelnienie: X-Api-Key
    const rawKey = request.headers.get("X-Api-Key");
    if (!rawKey || !rawKey.startsWith("pk_live_")) {
      return new Response(
        JSON.stringify({ success: false, error: "Brak lub nieprawidłowy nagłówek X-Api-Key." }),
        { status: 401, headers: jsonHeaders }
      );
    }

    // 2. Hash klucza i wyszukanie Partnera
    const encoder = new TextEncoder();
    const data = encoder.encode(rawKey);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const keyHash = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

    const partner = await ctx.runQuery(internal.partners.getByApiKeyHash, { hash: keyHash });

    if (!partner) {
      return new Response(
        JSON.stringify({ success: false, error: "Nieznany klucz API." }),
        { status: 401, headers: jsonHeaders }
      );
    }

    if (!partner.isActive) {
      return new Response(
        JSON.stringify({ success: false, error: "Konto Partnera jest nieaktywne." }),
        { status: 403, headers: jsonHeaders }
      );
    }

    // 3. Parsowanie body
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: "Nieprawidłowy JSON w body requestu." }),
        { status: 400, headers: jsonHeaders }
      );
    }

    const { orderIdOrNumber, fileType, fileName, fileBase64 } = body;

    if (!orderIdOrNumber || typeof orderIdOrNumber !== "string") {
      return new Response(
        JSON.stringify({ success: false, error: "Pole 'orderIdOrNumber' jest wymagane i musi być ciągiem znaków." }),
        { status: 422, headers: jsonHeaders }
      );
    }

    if (fileType !== "RW" && fileType !== "Rysunek") {
      return new Response(
        JSON.stringify({ success: false, error: "Pole 'fileType' musi mieć wartość 'RW' lub 'Rysunek'." }),
        { status: 422, headers: jsonHeaders }
      );
    }

    if (!fileName || typeof fileName !== "string") {
      return new Response(
        JSON.stringify({ success: false, error: "Pole 'fileName' jest wymagane i musi być ciągiem znaków." }),
        { status: 422, headers: jsonHeaders }
      );
    }

    if (!fileBase64 || typeof fileBase64 !== "string") {
      return new Response(
        JSON.stringify({ success: false, error: "Pole 'fileBase64' jest wymagane i musi zawierać zakodowaną zawartość pliku." }),
        { status: 422, headers: jsonHeaders }
      );
    }

    // 4. Wywołanie akcji SharePoint (przesłanie pliku)
    try {
      const result = await ctx.runAction(internal.sharepoint.uploadPartnerFileToOrder, {
        orderIdOrNumber,
        fileType,
        fileName,
        fileBase64,
      });

      return new Response(
        JSON.stringify({
          success: true,
          fileId: result.fileId,
          fileName: result.fileName,
          webUrl: result.webUrl,
        }),
        { status: 201, headers: jsonHeaders }
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Błąd serwera przy przesłaniu pliku.";
      return new Response(
        JSON.stringify({ success: false, error: message }),
        { status: 500, headers: jsonHeaders }
      );
    }
  }),
});

// ─── Partner API: OPTIONS for add-note ────────────────────────────────────────
http.route({
  path: "/api/partner/orders/add-note",
  method: "OPTIONS",
  handler: httpAction(async () => {
    return new Response(null, { status: 204, headers: partnerCorsHeaders });
  }),
});

// ─── Partner API: POST /api/partner/orders/add-note ────────────────────────────
http.route({
  path: "/api/partner/orders/add-note",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const jsonHeaders = {
      "Content-Type": "application/json",
      ...partnerCorsHeaders,
    };

    // 1. Uwierzytelnienie
    const rawKey = request.headers.get("X-Api-Key");
    if (!rawKey || !rawKey.startsWith("pk_live_")) {
      return new Response(
        JSON.stringify({ success: false, error: "Brak lub nieprawidłowy nagłówek X-Api-Key." }),
        { status: 401, headers: jsonHeaders }
      );
    }

    // 2. Hash klucza i wyszukanie Partnera
    const encoder = new TextEncoder();
    const data = encoder.encode(rawKey);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const keyHash = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");

    const partner = await ctx.runQuery(internal.partners.getByApiKeyHash, { hash: keyHash });
    if (!partner) {
      return new Response(
        JSON.stringify({ success: false, error: "Nieznany klucz API." }),
        { status: 401, headers: jsonHeaders }
      );
    }

    if (!partner.isActive) {
      return new Response(
        JSON.stringify({ success: false, error: "Konto Partnera jest nieaktywne." }),
        { status: 403, headers: jsonHeaders }
      );
    }

    // 3. Parsowanie body
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: "Nieprawidłowy JSON w body requestu." }),
        { status: 400, headers: jsonHeaders }
      );
    }

    const { orderIdOrNumber, notes } = body;

    if (!orderIdOrNumber || typeof orderIdOrNumber !== "string") {
      return new Response(
        JSON.stringify({ success: false, error: "Pole 'orderIdOrNumber' jest wymagane i musi być ciągiem znaków." }),
        { status: 422, headers: jsonHeaders }
      );
    }

    if (!notes || typeof notes !== "string" || !notes.trim()) {
      return new Response(
        JSON.stringify({ success: false, error: "Pole 'notes' jest wymagane i musi zawierać niepusty ciąg znaków." }),
        { status: 422, headers: jsonHeaders }
      );
    }

    const companyAuthor =
      partner.name?.trim().toUpperCase() === "ADK"
        ? "ADK Okna"
        : partner.name?.trim() || partner.clientName?.trim() || "ADK Okna";
    const partnerUserName = extractPartnerSenderName(
      body,
      request.headers,
      [partner.name, partner.clientName]
    );

    // 4. Dopisywanie notatki do zlecenia
    try {
      const result = await ctx.runMutation(internal.orders.appendNotesFromPartnerApi, {
        orderIdOrNumber,
        notes,
        authorName: companyAuthor,
        ...(partnerUserName ? { partnerUserName } : {}),
      });

      return new Response(
        JSON.stringify({
          success: true,
          orderId: result.orderId,
          notes: result.notes,
        }),
        { status: 200, headers: jsonHeaders }
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Błąd serwera przy zapisywaniu notatki.";
      return new Response(
        JSON.stringify({ success: false, error: message }),
        { status: 500, headers: jsonHeaders }
      );
    }
  }),
});

// ─── Mobilna aplikacja Android WMS (Symbol TC55) ────────────────────────────

const wmsCorsHeaders = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function wmsJson(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: wmsCorsHeaders });
}

async function resolveWmsUserId(
  ctx: { runQuery: typeof Function.prototype },
  providedUserId: string,
): Promise<string> {
  if (providedUserId) return providedUserId;
  const fallback = (await (ctx as { runQuery: (fn: unknown, args: Record<string, never>) => Promise<string | null> }).runQuery(
    internal.wms.getDefaultScannerUserId,
    {},
  )) as string | null;
  if (!fallback) {
    throw new Error("Brak użytkowników w systemie.");
  }
  return fallback;
}

http.route({
  pathPrefix: "/api/wms-mobile/",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: wmsCorsHeaders })),
});

// POST /api/wms-mobile/pin  { pin: "1234" }
http.route({
  path: "/api/wms-mobile/pin",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    try {
      const body = (await request.json()) as { pin?: unknown };
      const pin = typeof body.pin === "string" ? body.pin : "";
      const session = await ctx.runAction(api.authPin.resolvePin, { pin });
      if (!session) {
        return wmsJson({ error: "Nieprawidłowy PIN" }, 401);
      }
      return wmsJson(session, 200);
    } catch (err: unknown) {
      return wmsJson({ error: err instanceof Error ? err.message : "Błąd autoryzacji PIN" }, 400);
    }
  }),
});

// GET /api/wms-mobile/index?sku=...&userId=...
http.route({
  path: "/api/wms-mobile/index",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const sku = (url.searchParams.get("sku") ?? "").trim();
    const providedUserId = (url.searchParams.get("userId") ?? "").trim();
    if (!sku) {
      return wmsJson({ error: "Wymagany parametr: sku" }, 400);
    }
    try {
      const userId = await resolveWmsUserId(ctx, providedUserId);
      const data = await ctx.runQuery(api.wms.appGetIndexBySku, {
        sku,
        currentUserId: userId,
      });
      if (!data) {
        return wmsJson({ error: `Nie znaleziono indeksu o SKU "${sku}"` }, 404);
      }
      return wmsJson(data, 200);
    } catch (err: unknown) {
      return wmsJson({ error: err instanceof Error ? err.message : "Błąd pobierania indeksu" }, 400);
    }
  }),
});

// GET /api/wms-mobile/orders?search=...&userId=...
http.route({
  path: "/api/wms-mobile/orders",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const search = url.searchParams.get("search") ?? "";
    const providedUserId = (url.searchParams.get("userId") ?? "").trim();
    try {
      const userId = await resolveWmsUserId(ctx, providedUserId);
      const orders = await ctx.runQuery(api.wms.appSearchOrders, {
        search,
        status: "produkcja",
        currentUserId: userId,
      });
      return wmsJson({ orders }, 200);
    } catch (err: unknown) {
      return wmsJson({ error: err instanceof Error ? err.message : "Błąd pobierania zleceń" }, 400);
    }
  }),
});

// POST /api/wms-mobile/rw  { materialId, orderId, quantity, userId? }
http.route({
  path: "/api/wms-mobile/rw",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    try {
      const body = (await request.json()) as {
        materialId?: unknown;
        orderId?: unknown;
        quantity?: unknown;
        userId?: unknown;
      };
      const materialId = typeof body.materialId === "string" ? body.materialId : "";
      const orderId = typeof body.orderId === "string" ? body.orderId : "";
      const providedUserId = typeof body.userId === "string" ? body.userId.trim() : "";
      const quantity = typeof body.quantity === "number" ? body.quantity : Number(body.quantity);

      if (!materialId || !orderId || !Number.isFinite(quantity) || quantity <= 0) {
        return wmsJson({ error: "Nieprawidłowe dane wydania RW" }, 400);
      }

      const userId = await resolveWmsUserId(ctx, providedUserId);
      const result = await ctx.runMutation(api.wms.appQuickRw, {
        materialId: materialId as Id<"materials">,
        orderId: orderId as Id<"orders">,
        quantity,
        currentUserId: userId,
      });
      return wmsJson(result, 200);
    } catch (err: unknown) {
      return wmsJson({ error: err instanceof Error ? err.message : "Błąd zatwierdzania RW" }, 400);
    }
  }),
});

export default http;

