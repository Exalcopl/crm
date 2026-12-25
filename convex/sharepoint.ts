"use node";

import { v } from "convex/values";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  normalizeOcrItems,
  parseDrawingMeta,
  type NormalizedOcrItem,
  type RawOcrPayload,
} from "./_lib/ocrNormalize";

const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [500, 1500, 4500];

function sanitizeFolderName(raw: string): string {
  let name = raw.replace(/[\\/:*?"<>|#%]/g, "_");
  name = name.replace(/[_\s]+/g, "_");
  name = name.replace(/^[.\s_]+|[.\s_]+$/g, "");
  if (name.length > 200) name = name.slice(0, 200);
  return name || "klient";
}

function buildClientFolderName(contactName: string): string {
  return sanitizeFolderName(contactName);
}

function buildQuoteSubfolderName(
  code: string,
  createdAt: number,
  clientName: string,
  customLabel?: string,
): string {
  const date = new Date(createdAt);
  const dateStr = date.toISOString().split("T")[0];
  const base = `${code}_${dateStr}_${sanitizeFolderName(clientName)}`;
  const cleanLabel = customLabel?.trim() ? sanitizeFolderName(customLabel) : "";
  return cleanLabel ? `${base}_${cleanLabel}` : base;
}

async function getGraphToken(
  tenantId: string,
  clientId: string,
  clientSecret: string,
): Promise<string> {
  const url = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
    scope: "https://graph.microsoft.com/.default",
  });

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Graph auth failed ${res.status}: ${text}`);
  }

  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

async function ensureFolder(
  token: string,
  driveId: string,
  parentPath: string,
  folderName: string,
): Promise<{ id: string; webUrl: string }> {
  const encodedPath = parentPath
    ? encodeURIComponent(parentPath).replace(/%2F/g, "/")
    : "";

  const base = "https://graph.microsoft.com/v1.0";

  const checkUrl = encodedPath
    ? `${base}/drives/${driveId}/root:/${encodedPath}/${encodeURIComponent(folderName)}`
    : `${base}/drives/${driveId}/root:/${encodeURIComponent(folderName)}`;

  const createUrl = encodedPath
    ? `${base}/drives/${driveId}/root:/${encodedPath}:/children`
    : `${base}/drives/${driveId}/root/children`;

  const checkRes = await fetch(checkUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (checkRes.ok) {
    const existing = (await checkRes.json()) as { id: string; webUrl: string };
    return { id: existing.id, webUrl: existing.webUrl };
  }

  if (checkRes.status !== 404) {
    const text = await checkRes.text();
    throw new Error(`Graph check failed ${checkRes.status}: ${text}`);
  }

  const createRes = await fetch(createUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: folderName,
      folder: {},
      "@microsoft.graph.conflictBehavior": "fail",
    }),
  });

  if (createRes.status === 409) {
    const retryRes = await fetch(checkUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (retryRes.ok) {
      const existing = (await retryRes.json()) as { id: string; webUrl: string };
      return { id: existing.id, webUrl: existing.webUrl };
    }
  }

  if (!createRes.ok) {
    const text = await createRes.text();
    throw new Error(`Graph create folder failed ${createRes.status}: ${text}`);
  }

  const created = (await createRes.json()) as {
    id: string;
    webUrl: string;
    parentReference?: { driveId: string };
  };
  return { id: created.id, webUrl: created.webUrl };
}

async function ensureSubfolderById(
  token: string,
  driveId: string,
  parentItemId: string,
  folderName: string,
): Promise<{ id: string }> {
  const base = "https://graph.microsoft.com/v1.0";
  const checkUrl = `${base}/drives/${driveId}/items/${parentItemId}:/${encodeURIComponent(folderName)}`;

  const checkRes = await fetch(checkUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (checkRes.ok) {
    const existing = (await checkRes.json()) as { id: string };
    return { id: existing.id };
  }
  if (checkRes.status !== 404) {
    const text = await checkRes.text();
    throw new Error(`Graph subfolder check failed ${checkRes.status}: ${text}`);
  }

  const createRes = await fetch(
    `${base}/drives/${driveId}/items/${parentItemId}/children`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: folderName,
        folder: {},
        "@microsoft.graph.conflictBehavior": "fail",
      }),
    },
  );
  if (createRes.status === 409) {
    const retryRes = await fetch(checkUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (retryRes.ok) {
      const existing = (await retryRes.json()) as { id: string };
      return { id: existing.id };
    }
  }
  if (!createRes.ok) {
    const text = await createRes.text();
    throw new Error(`Graph subfolder create failed ${createRes.status}: ${text}`);
  }
  const created = (await createRes.json()) as { id: string };
  return { id: created.id };
}

async function deleteFolder(
  token: string,
  driveId: string,
  itemId: string,
): Promise<void> {
  const base = "https://graph.microsoft.com/v1.0";
  const url = `${base}/drives/${driveId}/items/${itemId}`;

  const res = await fetch(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    throw new Error(`Graph delete failed ${res.status}: ${text}`);
  }
}

export const deleteQuoteFolders = internalAction({
  args: { quoteId: v.id("quotes") },
  handler: async (ctx, { quoteId }) => {
    const quote = await ctx.runQuery(internal.quotes._getInternal, { quoteId });
    if (!quote?.sharepoint?.subfolderItemId) return;

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    const driveId = process.env.MS_GRAPH_DRIVE_ID;

    if (!tenantId || !clientId || !clientSecret || !driveId) {
      console.warn("[sharepoint] Brak env config — pomijam usuwanie folderów wyceny");
      return;
    }

    try {
      const token = await getGraphToken(tenantId, clientId, clientSecret);
      await deleteFolder(token, driveId, quote.sharepoint.subfolderItemId);
      console.log(`[sharepoint] Usunięty folder wyceny: ${quote.code}`);
    } catch (err) {
      console.error(
        `[sharepoint] Błąd usunięcia folderu wyceny ${quote.code}:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  },
});

export const deleteOldSharepointFolders = internalAction({
  args: {},
  handler: async (ctx) => {
    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    const driveId = process.env.MS_GRAPH_DRIVE_ID;

    if (!tenantId || !clientId || !clientSecret || !driveId) {
      console.warn("[sharepoint] Brak env config — pomijam migrację");
      return;
    }

    const quotes = await ctx.runQuery(internal.quotes._getAll, {});
    const token = await getGraphToken(tenantId, clientId, clientSecret);

    let deleted = 0;
    let failed = 0;

    for (const quote of quotes) {
      if (!quote.sharepoint?.subfolderItemId || quote.sharepoint.status !== "created") {
        continue;
      }

      try {
        await deleteFolder(token, driveId, quote.sharepoint.subfolderItemId);
        if (quote.sharepoint.parentFolderItemId) {
          await deleteFolder(token, driveId, quote.sharepoint.parentFolderItemId);
        }
        await ctx.runMutation(internal.quotes._clearSharepoint, {
          quoteId: quote._id,
        });
        deleted++;
        console.log(`[sharepoint] Usunięty folder: ${quote.code}`);
      } catch (err) {
        failed++;
        console.error(
          `[sharepoint] Błąd usunięcia ${quote.code}:`,
          err instanceof Error ? err.message : String(err),
        );
      }
    }

    console.log(
      `[sharepoint] Migracja: usunięto ${deleted}, błędy ${failed}`,
    );
  },
});

export const listQuoteFiles = action({
  args: { quoteId: v.id("quotes") },
  handler: async (ctx, { quoteId }) => {
    const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
    const sp = quote?.sharepoint;
    if (!sp?.subfolderItemId || !sp?.driveId) return [];

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) return [];

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${sp.subfolderItemId}/children` +
        `?$select=id,name,size,lastModifiedDateTime,file`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (res.status === 404) {
      console.warn(
        `[sharepoint] Subfolder ${sp.subfolderItemId} wyceny ${quoteId} nie istnieje — czyszczę stan`,
      );
      await ctx.runMutation(internal.quotes._clearSharepoint, { quoteId });
      return [];
    }

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graph list files ${res.status}: ${text}`);
    }

    const data = (await res.json()) as {
      value: Array<{
        id: string;
        name: string;
        size: number;
        lastModifiedDateTime: string;
        file?: { mimeType: string };
      }>;
    };

    return data.value
      .filter((item) => !!item.file)
      .map((item) => ({
        id: item.id,
        name: item.name,
        size: item.size,
        lastModifiedDateTime: item.lastModifiedDateTime,
        mimeType: item.file?.mimeType ?? "",
      }));
  },
});

const PUBLIC_ALLOWED_EXTENSIONS = [
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "pdf",
  "dwg",
  "dxf",
];

const PUBLIC_MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  if (idx < 0) return "";
  return name.slice(idx + 1).toLowerCase();
}

export const createPublicUploadSession = action({
  args: {
    quoteId: v.id("quotes"),
    token: v.string(),
    fileName: v.string(),
    fileSize: v.number(),
  },
  handler: async (
    ctx,
    { quoteId, token, fileName, fileSize },
  ): Promise<{ uploadUrl: string }> => {
    if (fileSize > PUBLIC_MAX_FILE_BYTES) {
      throw new Error("Plik jest za duży (max 20 MB)");
    }
    const ext = getFileExtension(fileName);
    if (!PUBLIC_ALLOWED_EXTENSIONS.includes(ext)) {
      throw new Error(
        `Nieobsługiwany typ pliku (.${ext || "?"}). Dozwolone: ${PUBLIC_ALLOWED_EXTENSIONS.join(", ")}`,
      );
    }

    const quote = await ctx.runQuery(internal.quotes._getForPublicUpload, {
      quoteId,
      token,
    });
    if (!quote) {
      throw new Error("Sesja uploadu wygasła lub jest nieprawidłowa");
    }
    const sp = quote.sharepoint;
    if (!sp?.subfolderItemId || !sp?.driveId || sp.status !== "created") {
      throw new Error("Folder dla wyceny nie jest jeszcze gotowy");
    }

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token2 = await getGraphToken(tenantId, clientId, clientSecret);

    const attachmentFolder = await ensureSubfolderById(
      token2,
      sp.driveId,
      sp.subfolderItemId,
      "Załącznik",
    );

    const encodedName = encodeURIComponent(fileName);
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${attachmentFolder.id}:/${encodedName}:/createUploadSession`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token2}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          item: { "@microsoft.graph.conflictBehavior": "rename" },
        }),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graph public upload session ${res.status}: ${text}`);
    }

    const data = (await res.json()) as { uploadUrl: string };
    return { uploadUrl: data.uploadUrl };
  },
});

export const createUploadSession = action({
  args: { quoteId: v.id("quotes"), fileName: v.string(), targetFolderId: v.optional(v.string()) },
  handler: async (ctx, { quoteId, fileName, targetFolderId }) => {
    const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
    const sp = quote?.sharepoint;
    if (!sp?.subfolderItemId || !sp?.driveId) {
      throw new Error("Brak folderu SharePoint dla tej wyceny");
    }

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    const encodedName = encodeURIComponent(fileName);
    const folderToUse = targetFolderId || sp.subfolderItemId;
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${folderToUse}:/${encodedName}:/createUploadSession`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          item: { "@microsoft.graph.conflictBehavior": "rename" },
        }),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graf upload session ${res.status}: ${text}`);
    }

    const data = (await res.json()) as { uploadUrl: string };
    return { uploadUrl: data.uploadUrl };
  },
});

export const listQuoteFolderContents = action({
  args: { quoteId: v.id("quotes"), folderId: v.optional(v.string()) },
  handler: async (ctx, { quoteId, folderId }) => {
    const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
    const sp = quote?.sharepoint;
    if (!sp?.subfolderItemId || !sp?.driveId) return [];

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) return [];

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    const targetFolderId = folderId || sp.subfolderItemId;
    
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${targetFolderId}/children` +
        `?$select=id,name,size,lastModifiedDateTime,file,folder,webUrl`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (res.status === 404) {
      if (!folderId) {
        console.warn(`[sharepoint] Subfolder ${sp.subfolderItemId} wyceny ${quoteId} nie istnieje — czyszczę stan`);
        await ctx.runMutation(internal.quotes._clearSharepoint, { quoteId });
      }
      return [];
    }

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graph list folder contents ${res.status}: ${text}`);
    }

    const data = (await res.json()) as {
      value: Array<{
        id: string;
        name: string;
        size: number;
        lastModifiedDateTime: string;
        file?: { mimeType: string };
        folder?: any;
        webUrl?: string;
      }>;
    };

    return data.value.map((item) => ({
      id: item.id,
      name: item.name,
      isFolder: !!item.folder,
      size: item.size,
      lastModifiedDateTime: item.lastModifiedDateTime,
      mimeType: item.file?.mimeType ?? "",
      url: item.webUrl,
    }));
  },
});

export const createQuoteFolder = action({
  args: { quoteId: v.id("quotes"), parentFolderId: v.string(), name: v.string() },
  handler: async (ctx, { quoteId, parentFolderId, name }) => {
    const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
    const sp = quote?.sharepoint;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint dla tej wyceny");

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) throw new Error("SharePoint nie jest skonfigurowany");

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    await ensureSubfolderById(token, sp.driveId, parentFolderId, name);
  },
});

export const deleteQuoteItem = action({
  args: { quoteId: v.id("quotes"), itemId: v.string() },
  handler: async (ctx, { quoteId, itemId }) => {
    const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
    const sp = quote?.sharepoint;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint dla tej wyceny");

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) throw new Error("SharePoint nie jest skonfigurowany");

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    await deleteFolder(token, sp.driveId, itemId);
  },
});

export const getFileForPreview = action({
  args: { quoteId: v.id("quotes"), fileId: v.string() },
  handler: async (ctx, { quoteId, fileId }): Promise<{ base64: string; contentType: string }> => {
    const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
    const sp = quote?.sharepoint;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint");

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${fileId}/content`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (!res.ok) throw new Error(`Nie można pobrać pliku (${res.status})`);

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > 10 * 1024 * 1024) {
      throw new Error("Plik jest za duży do podglądu (max 10 MB)");
    }

    const base64 = Buffer.from(buffer).toString("base64");
    const contentType = res.headers.get("content-type") ?? "application/octet-stream";
    return { base64, contentType };
  },
});

export const ensureClientFolder = action({
  args: { clientId: v.id("clients") },
  handler: async (
    ctx,
    { clientId },
  ): Promise<{ webUrl: string; itemId: string; driveId: string } | null> => {
    const client = await ctx.runQuery(api.clients.get, { id: clientId });
    if (!client) throw new Error("Klient nie istnieje");

    const existing = client.sharepointFolder;
    if (existing?.status === "created" && existing.itemId && existing.driveId) {
      return {
        webUrl: existing.webUrl,
        itemId: existing.itemId,
        driveId: existing.driveId,
      };
    }

    const tenantId = process.env.MS_TENANT_ID;
    const clientIdEnv = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    const driveId = process.env.MS_GRAPH_DRIVE_ID;
    const parentPath = process.env.SHAREPOINT_PARENT_PATH ?? "Klienci";

    if (!tenantId || !clientIdEnv || !clientSecret || !driveId) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientIdEnv, clientSecret);
    const folderName = sanitizeFolderName(client.name);
    const { id, webUrl } = await ensureFolder(
      token,
      driveId,
      parentPath,
      folderName,
    );

    await ctx.runMutation(internal.clients._attachSharepointFolder, {
      clientId,
      itemId: id,
      driveId,
      webUrl,
    });

    return { webUrl, itemId: id, driveId };
  },
});

export const listClientFiles = action({
  args: { clientId: v.id("clients") },
  handler: async (ctx, { clientId }) => {
    const client = await ctx.runQuery(api.clients.get, { id: clientId });
    const sp = client?.sharepointFolder;
    if (!sp?.itemId || !sp?.driveId) return [];

    const tenantId = process.env.MS_TENANT_ID;
    const clientIdEnv = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientIdEnv || !clientSecret) return [];

    const token = await getGraphToken(tenantId, clientIdEnv, clientSecret);
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${sp.itemId}/children` +
        `?$select=id,name,size,lastModifiedDateTime,file,folder`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (res.status === 404) return [];
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graph list client files ${res.status}: ${text}`);
    }

    const data = (await res.json()) as {
      value: Array<{
        id: string;
        name: string;
        size: number;
        lastModifiedDateTime: string;
        file?: { mimeType: string };
        folder?: { childCount: number };
      }>;
    };

    return data.value.map((item) => ({
      id: item.id,
      name: item.name,
      size: item.size,
      lastModifiedDateTime: item.lastModifiedDateTime,
      mimeType: item.file?.mimeType ?? "",
      isFolder: !!item.folder,
    }));
  },
});

export const createClientUploadSession = action({
  args: { clientId: v.id("clients"), fileName: v.string() },
  handler: async (ctx, { clientId, fileName }) => {
    const client = await ctx.runQuery(api.clients.get, { id: clientId });
    const sp = client?.sharepointFolder;
    if (!sp?.itemId || !sp?.driveId) {
      throw new Error("Brak folderu SharePoint dla tego klienta");
    }

    const tenantId = process.env.MS_TENANT_ID;
    const clientIdEnv = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientIdEnv || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientIdEnv, clientSecret);
    const encodedName = encodeURIComponent(fileName);
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${sp.itemId}:/${encodedName}:/createUploadSession`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          item: { "@microsoft.graph.conflictBehavior": "rename" },
        }),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graph client upload session ${res.status}: ${text}`);
    }

    const data = (await res.json()) as { uploadUrl: string };
    return { uploadUrl: data.uploadUrl };
  },
});

export const getClientFileForPreview = action({
  args: { clientId: v.id("clients"), fileId: v.string() },
  handler: async (
    ctx,
    { clientId, fileId },
  ): Promise<{ base64: string; contentType: string }> => {
    const client = await ctx.runQuery(api.clients.get, { id: clientId });
    const sp = client?.sharepointFolder;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint");

    const tenantId = process.env.MS_TENANT_ID;
    const clientIdEnv = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientIdEnv || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientIdEnv, clientSecret);
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${fileId}/content`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (!res.ok) throw new Error(`Nie można pobrać pliku (${res.status})`);

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > 10 * 1024 * 1024) {
      throw new Error("Plik jest za duży do podglądu (max 10 MB)");
    }

    const base64 = Buffer.from(buffer).toString("base64");
    const contentType =
      res.headers.get("content-type") ?? "application/octet-stream";
    return { base64, contentType };
  },
});

export const deleteClientCascade = action({
  args: { clientId: v.id("clients") },
  handler: async (
    ctx,
    { clientId },
  ): Promise<{ removedQuotes: number; sharepointDeleted: boolean }> => {
    const data = await ctx.runQuery(internal.clients._getCascadeData, {
      clientId,
    });
    if (!data) throw new Error("Klient nie istnieje");

    const tenantId = process.env.MS_TENANT_ID;
    const clientIdEnv = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    const driveId = process.env.MS_GRAPH_DRIVE_ID;

    let sharepointDeleted = false;

    if (tenantId && clientIdEnv && clientSecret && driveId) {
      try {
        const token = await getGraphToken(tenantId, clientIdEnv, clientSecret);

        for (const quote of data.quotes) {
          const sp = quote.sharepoint;
          if (sp?.subfolderItemId) {
            try {
              await deleteFolder(token, driveId, sp.subfolderItemId);
            } catch (err) {
              console.error(
                `[sharepoint] Nie usunięto subfolderu wyceny ${quote.code}:`,
                err instanceof Error ? err.message : String(err),
              );
            }
          }
        }

        const clientFolderId = data.client.sharepointFolder?.itemId;
        if (clientFolderId) {
          await deleteFolder(token, driveId, clientFolderId);
          sharepointDeleted = true;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(
          `[sharepoint] Błąd usuwania folderów klienta ${data.client.name}:`,
          msg,
        );
        throw new Error(
          `Nie udało się usunąć folderu klienta z SharePoint (${msg}). Klient nie został usunięty z systemu.`,
        );
      }
    } else {
      console.warn(
        "[sharepoint] Brak konfiguracji env — usuwam klienta tylko z bazy",
      );
    }

    await ctx.runMutation(internal.clients._deleteCascade, { clientId });

    return { removedQuotes: data.quotes.length, sharepointDeleted };
  },
});

export const listWycenaSubfolderFiles = action({
  args: { quoteId: v.id("quotes") },
  handler: async (ctx, { quoteId }) => {
    try {
      const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
      const sp = quote?.sharepoint;
      if (!sp?.subfolderItemId || !sp?.driveId || sp.status !== "created") return [];

      const tenantId = process.env.MS_TENANT_ID;
      const clientId = process.env.MS_CLIENT_ID;
      const clientSecret = process.env.MS_CLIENT_SECRET;
      if (!tenantId || !clientId || !clientSecret) return [];

      const token = await getGraphToken(tenantId, clientId, clientSecret);
      const res = await fetch(
        `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${sp.subfolderItemId}:/Wycena:/children` +
          `?$select=id,name,size,lastModifiedDateTime,file`,
        { headers: { Authorization: `Bearer ${token}` } },
      );

      if (res.status === 404 || res.status === 400) {
        console.warn(`[sharepoint] Podfolder Wycena dla wyceny ${quoteId} nie został odnaleziony (status ${res.status})`);
        return [];
      }

      if (!res.ok) {
        const text = await res.text();
        console.warn(`[sharepoint] Graph list Wycena files ${res.status}: ${text}`);
        return [];
      }

      const data = (await res.json()) as {
        value: Array<{
          id: string;
          name: string;
          size: number;
          lastModifiedDateTime: string;
          file?: { mimeType: string };
        }>;
      };

      return (data.value || [])
        .filter((item) => !!item.file && item.name.toLowerCase().endsWith(".pdf"))
        .map((item) => ({
          id: item.id,
          name: item.name,
          size: item.size,
          lastModifiedDateTime: item.lastModifiedDateTime,
          mimeType: item.file?.mimeType ?? "application/pdf",
        }));
    } catch (err: any) {
      console.error("[sharepoint] Błąd pobierania plików z podfolderu Wycena:", err);
      return [];
    }
  },
});

async function extractOfferItemsFromDriveFile(
  ctx: ActionCtx,
  {
    driveId,
    fileItemId,
    vatRate,
  }: {
    driveId: string;
    fileItemId: string;
    vatRate: number;
  }
) {
  const tenantId = process.env.MS_TENANT_ID;
  const clientId = process.env.MS_CLIENT_ID;
  const clientSecret = process.env.MS_CLIENT_SECRET;
  const ocrProvider = await ctx.runQuery(api.systemSettings.getOcrProvider);
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;

  if (!tenantId || !clientId || !clientSecret) {
    throw new Error("SharePoint nie jest skonfigurowany");
  }

  if (ocrProvider === "gemini") {
    if (!geminiKey) {
      throw new Error("Brak klucza GEMINI_API_KEY w konfiguracji Convex");
    }
  } else {
    if (!anthropicKey) {
      throw new Error("Brak klucza ANTHROPIC_API_KEY w konfiguracji Convex");
    }
  }

  const token = await getGraphToken(tenantId, clientId, clientSecret);
  const fileRes = await fetch(
    `https://graph.microsoft.com/v1.0/drives/${driveId}/items/${fileItemId}/content`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!fileRes.ok) {
    throw new Error(`Nie można pobrać pliku z SharePoint (${fileRes.status})`);
  }

  const buffer = await fileRes.arrayBuffer();
  if (buffer.byteLength > 10 * 1024 * 1024) {
    throw new Error("Plik jest za duży do OCR (max 10 MB)");
  }
  const base64 = Buffer.from(buffer).toString("base64");

  const modelsToTry = [
    "claude-sonnet-4-5-20250929",
    "claude-sonnet-4-6",
    "claude-haiku-4-5-20251001",
    "claude-opus-4-5-20251101",
    "claude-3-7-sonnet-20250219",
    "claude-3-5-sonnet-20241022",
  ];

  const promptText = `Jesteś ekspertem od analizy ofert handlowych (stolarka aluminiowa, zadaszenia, pergole, osłony okienne, ogrodzenia, montaż).
Twoim zadaniem jest wyodrębnić z dokumentu WSZYSTKIE pozycje oferty, niezależnie od tego, jak są przedstawione.

GDZIE SZUKAĆ POZYCJI — dokument może mieć dowolną strukturę:
- tabela z kolumnami (Lp., opis, ilość, j.m., cena, wartość),
- lista wypunktowana lub numerowana (•, -, *, 1., a), I.),
- akapity opisowe, w których każdy oferowany element / usługa to osobna pozycja,
- zestawienia konstrukcji (np. "Okno O1 1200x1500 – 3 szt."), karty produktowe, rysunki z opisami,
- pozycje rozłożone na wiele stron lub kontynuowane w kolejnych tabelach.
Przeanalizuj CAŁY dokument, wszystkie strony.

CO JEST POZYCJĄ:
- każdy oferowany produkt, konstrukcja, element, materiał lub usługa (np. montaż, transport, demontaż, obróbki, projekt),
- jeżeli pozycja ma podpunkty techniczne (wymiary, kolor, szyba, system, okucia), połącz je w jeden opis tej pozycji — NIE twórz z nich osobnych pozycji.

CZEGO NIE TRAKTOWAĆ JAKO POZYCJI:
- dane sprzedawcy i nabywcy, nagłówki, stopki, numer i data oferty,
- warunki płatności, termin realizacji, gwarancja, ważność oferty, uwagi ogólne,
- wiersze podsumowań ("Razem", "Suma", "Netto", "VAT", "Brutto", "Do zapłaty", "Rabat razem").

ZASADY DANYCH:
- "opis": pełny, zwięzły opis pozycji po polsku (nazwa + kluczowe parametry: wymiary, kolor, system), bez zbędnych powtórzeń.
- "ilosc": liczba; jeśli brak ilości, a pozycja to pojedynczy element/usługa — wpisz 1.
- "jednostka": np. "szt.", "kpl", "m2", "mb", "usł."; jeśli brak — null.
- "cena_netto": cena jednostkowa NETTO; jeśli w dokumencie są tylko ceny brutto, przelicz na netto dzieląc przez (1 + stawka VAT) i podaj wynik.
- "wartosc_netto": wartość NETTO pozycji (ilość × cena netto) albo wartość podana w dokumencie.
- Liczby zwracaj jako czyste liczby z kropką dziesiętną (np. 12500.50), bez spacji, walut i jednostek.
- Jeżeli danej wartości nie ma w dokumencie — ustaw null. NIE wymyślaj cen.
- Rabat przypisany do konkretnej pozycji uwzględnij w jej cenie; rabat ogólny pomiń.
- Warianty i opcje oznacz na początku opisu: "[Wariant A] ...", "[Opcja] ...".

CENA CAŁOŚCIOWA:
- Jeżeli pozycje NIE mają indywidualnych cen, a dokument podaje jedną cenę za całość, zwróć ją w polu "cena_calosciowa_netto" (netto, liczba). W przeciwnym razie ustaw null.

LAKIERNIA (LAKIEROWANIE PROSZKOWE):
- Ustaw "lakiernia.zaplanowana": true WYŁĄCZNIE wtedy, gdy w dokumencie jest JASNO I WPROST napisane "Lakierowanie" (szczególnie w polu/opisie "Kolor profili", np. "Lakierowanie niestandardowe RAL...", "Lakierowanie RAL...", "Lakierowanie proszkowe", "Lakierowanie bikolor", albo jako osobna pozycja usługi lakierowania).
- BARDZO WAŻNE — CZEGO NIE TRAKTOWAĆ JAKO LAKIERNI:
  1) ZIGNORUJ ogólne formułki/stopki typu "Zawiera: konstrukcje, szkło, montaż, obróbki, malowanie" — samo słowo "malowanie" w takiej ogólnej liście NIE oznacza lakierni!
  2) ZIGNORUJ standardowy kolor profili (np. "Kolor profili: RAL 7016", "RAL 9005", "RAL 9016", "kolor standard") jeśli NIE ma przy nim wyraźnego określenia "Lakierowanie". Profile w kolorze standardowym NIE idą do lakierni.
- Jeśli brak wyraźnego określenia "Lakierowanie" w ofercie — ustaw "lakiernia.zaplanowana": false oraz "lakiernia.szczegoly": null.
- "lakiernia.szczegoly": krótki opis wykrytego lakierowania (np. "Lakierowanie niestandardowe RAL 9005 dr str", "Lakierowanie bikolor RAL 7016/9016") albo null.

RYSUNEK TECHNICZNY / GRAFIKA POZYCJI:
- Jeśli przy danej pozycji (nad, pod lub obok niej w dokumencie) widnieje rysunek techniczny / szkic konstrukcji (okno, drzwi, witryna, pergola, roleta itp.), podaj jego dokładne położenie w polu "rysunek":
  {"strona": numer_strony_od_1, "ymin": liczba_0_1000, "xmin": liczba_0_1000, "ymax": liczba_0_1000, "xmax": liczba_0_1000}
- Współrzędne znormalizuj do przedziału 0..1000 względem danej strony (ymin = górna krawędź, xmin = lewa krawędź, ymax = dolna krawędź, xmax = prawa krawędź).
- BARDZO WAŻNE: Prostokąt MUSI obejmować CAŁY rysunek razem z zewnętrznymi liniami i liczbami wymiarowymi (strzałki wymiarów u góry i po bokach, oznaczenie szyby). Lepiej dodać minimalny zapas niż uciąć wymiar.
- Dla pozycji bez rysunku (np. montaż, transport, obróbki, usługa) ustaw "rysunek": null.

Zwróć TYLKO czysty JSON (bez markdown, bez \`\`\`json, bez komentarzy), dokładnie w tej strukturze:

{
  "pozycje": [
    {
      "lp": 1,
      "opis": "opis pozycji",
      "ilosc": liczba_lub_null,
      "jednostka": "jednostka lub null",
      "cena_netto": liczba_lub_null,
      "wartosc_netto": liczba_lub_null,
      "rysunek": { "strona": 1, "ymin": 120, "xmin": 50, "ymax": 420, "xmax": 520 }
    }
  ],
  "cena_calosciowa_netto": liczba_lub_null,
  "lakiernia": {
    "zaplanowana": true_lub_false_lub_null,
    "szczegoly": "opis lub null"
  }
}

Jeśli dokument nie zawiera żadnych pozycji oferty, zwróć: {"pozycje": [], "cena_calosciowa_netto": null, "lakiernia": {"zaplanowana": null, "szczegoly": null}}`;

  let rawText = "";

  async function executeGeminiOcr(): Promise<string> {
    if (!geminiKey) throw new Error("Brak klucza GEMINI_API_KEY w konfiguracji Convex");
    const geminiModelsToTry = [
      "gemini-2.0-flash",
      "gemini-1.5-flash",
      "gemini-1.5-pro",
    ];
    let geminiRes: Response | null = null;
    let geminiErrText = "";

    for (const gModel of geminiModelsToTry) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${gModel}:generateContent?key=${geminiKey}`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  inlineData: {
                    mimeType: "application/pdf",
                    data: base64,
                  },
                },
                {
                  text: promptText,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0,
            maxOutputTokens: 16000,
          },
        }),
      });

      if (res.ok) {
        geminiRes = res;
        break;
      } else {
        geminiErrText = await res.text();
        if (res.status === 404 || geminiErrText.includes("NOT_FOUND")) {
          console.warn(`Model Gemini ${gModel} niedostępny, próbuję kolejny...`);
          continue;
        }
        break;
      }
    }

    if (!geminiRes || !geminiRes.ok) {
      if (geminiErrText.includes("API_KEY_INVALID") || geminiErrText.includes("API key not valid")) {
        throw new Error("Klucz GEMINI_API_KEY w konfiguracji Convex jest nieprawidłowy.");
      }
      if (geminiErrText.includes("RESOURCE_EXHAUSTED") || geminiErrText.includes("quota")) {
        throw new Error("Przekroczono limit zapytań (Quota / Credits) dla Gemini API.");
      }
      throw new Error(`Błąd API Gemini: ${geminiErrText.slice(0, 250)}`);
    }

    const geminiData = (await geminiRes.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    };

    return geminiData.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  }

  if (ocrProvider === "gemini") {
    rawText = await executeGeminiOcr();
  } else {
    let anthropicRes: Response | null = null;
    let lastErrorText = "";

    async function tryModel(modelName: string): Promise<Response> {
      return await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": anthropicKey!,
          "anthropic-version": "2023-06-01",
          "anthropic-beta": "pdfs-2024-09-25",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: modelName,
          max_tokens: modelName.includes("3-5-sonnet") ? 8192 : 16000,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "document",
                  source: {
                    type: "base64",
                    media_type: "application/pdf",
                    data: base64,
                  },
                },
                {
                  type: "text",
                  text: promptText,
                },
              ],
            },
          ],
        }),
      });
    }

    for (const model of modelsToTry) {
      try {
        const res = await tryModel(model);
        if (res.ok) {
          anthropicRes = res;
          break;
        } else {
          const text = await res.text();
          lastErrorText = text;
          console.warn(`[sharepoint] Anthropic model ${model} zwrócił status ${res.status}: ${text}`);

          if (text.includes("credit balance is too low") || text.includes("insufficient_quota")) {
            throw new Error("Brak środków (kredytów) na koncie Anthropic API. Doładuj saldo w panelu Anthropic (Plans & Billing).");
          }
          if (text.includes("invalid_api_key") || text.includes("authentication_error")) {
            throw new Error("Klucz ANTHROPIC_API_KEY w konfiguracji Convex jest nieprawidłowy.");
          }

          if (res.status === 404 || text.includes("not_found_error")) {
            continue;
          }
          break;
        }
      } catch (err: any) {
        if (err.message && (err.message.includes("Brak środków") || err.message.includes("Klucz ANTHROPIC_API_KEY"))) {
          throw err;
        }
        console.warn(`Nie udało się połączyć z modelem ${model}:`, err);
      }
    }

    if (!anthropicRes || !anthropicRes.ok) {
      if (geminiKey) {
        console.warn("[sharepoint] Próba awaryjnego odczytu przez Gemini API...");
        try {
          rawText = await executeGeminiOcr();
        } catch (geminiFallbackErr: any) {
          throw new Error(`Błąd Anthropic API (${lastErrorText.slice(0, 150)}), a próba użycia Gemini API zwróciła: ${geminiFallbackErr.message}`);
        }
      } else {
        let cleanReason = lastErrorText;
        try {
          const parsedErr = JSON.parse(lastErrorText);
          if (parsedErr.error?.message) cleanReason = parsedErr.error.message;
        } catch (_) {}

        throw new Error(`Błąd API Anthropic: ${cleanReason || "Nie udało się połączyć z żadnym modelem Anthropic"}`);
      }
    } else {
      const anthropicData = (await anthropicRes.json()) as {
        content: Array<{ type: string; text: string }>;
      };
      rawText = anthropicData.content.find((c) => c.type === "text")?.text ?? "";
    }
  }

  const ocrJson = parseJsonFromLlmText(rawText) as Record<string, unknown> & RawOcrPayload;
  const normalized = normalizeOcrItems(ocrJson, vatRate);
  return {
    ocrJson,
    fileSize: buffer.byteLength,
    ...normalized,
  };
}

function parseJsonFromLlmText(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {}

  const cleaned = raw
    .replace(/^```[a-z]*\s*/im, "")
    .replace(/\s*```$/im, "")
    .trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {}

  const firstBrace = raw.indexOf("{");
  const lastBrace = raw.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    const substring = raw.slice(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(substring) as Record<string, unknown>;
    } catch {}
  }

  return { raw };
}

function attachDrawingSourceFile(
  items: NormalizedOcrItem[],
  fileItemId: string,
) {
  return items.map((item) =>
    item.drawingPage !== undefined && item.drawingBbox !== undefined
      ? { ...item, drawingFileItemId: fileItemId }
      : item,
  );
}

async function resolveDriveForOrder(ctx: ActionCtx, orderId: Id<"orders">) {
  const order = (await ctx.runQuery(api.orders.get, { id: orderId })) as {
    quoteId?: Id<"quotes">;
    sharepoint?: { subfolderItemId?: string; driveId?: string };
    vatRate?: number;
  } | null;
  if (!order) throw new Error("Zlecenie nie istnieje");

  const quote = order.quoteId
    ? ((await ctx.runQuery(api.quotes.get, { id: order.quoteId })) as {
        sharepoint?: { subfolderItemId?: string; driveId?: string };
        vatRate?: number;
      } | null)
    : null;

  const hasQuoteSp = Boolean(quote?.sharepoint?.subfolderItemId && quote?.sharepoint?.driveId);
  const driveId = hasQuoteSp ? quote?.sharepoint?.driveId : order.sharepoint?.driveId;
  const subfolderItemId = hasQuoteSp
    ? quote?.sharepoint?.subfolderItemId
    : order.sharepoint?.subfolderItemId;

  const spLocations: Array<{ driveId: string; subfolderItemId: string }> = [];
  if (quote?.sharepoint?.driveId && quote?.sharepoint?.subfolderItemId) {
    spLocations.push({
      driveId: quote.sharepoint.driveId,
      subfolderItemId: quote.sharepoint.subfolderItemId,
    });
  }
  if (
    order.sharepoint?.driveId &&
    order.sharepoint?.subfolderItemId &&
    !spLocations.some(
      (loc) =>
        loc.driveId === order.sharepoint?.driveId &&
        loc.subfolderItemId === order.sharepoint?.subfolderItemId
    )
  ) {
    spLocations.push({
      driveId: order.sharepoint.driveId,
      subfolderItemId: order.sharepoint.subfolderItemId,
    });
  }

  return { order, quote, hasQuoteSp, driveId, subfolderItemId, spLocations };
}

export const runOcrForFile = action({
  args: {
    quoteId: v.id("quotes"),
    fileItemId: v.string(),
    fileName: v.string(),
  },
  handler: async (ctx, { quoteId, fileItemId, fileName }): Promise<Record<string, unknown>> => {
    const quote = (await ctx.runQuery(api.quotes.get, { id: quoteId })) as {
      sharepoint?: { driveId?: string };
      vatRate?: number;
    } | null;
    const sp = quote?.sharepoint;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint dla tej wyceny");

    const vatRate = quote?.vatRate ?? 23;
    const { ocrJson, fileSize, items: rawItems, valueNetto, valueVat, valueBrutto } =
      await extractOfferItemsFromDriveFile(ctx, {
        driveId: sp.driveId,
        fileItemId,
        vatRate,
      });
    const items = attachDrawingSourceFile(rawItems, fileItemId);

    // Save raw OCR result (legacy table kept for backward compat)
    await ctx.runMutation(internal.quoteOcr._saveResult, {
      quoteId,
      fileItemId,
      fileName,
      ocrJson,
    });

    // Extract additional structured data if present
    const {
      pozycje: _p,
      podsumowanie: _s,
      cena_calosciowa_netto: _c,
      ...additionalData
    } = ocrJson;

    await ctx.runMutation(internal.quoteVersions._saveOcrVersion, {
      quoteId,
      fileItemId,
      fileName,
      fileSize,
      fileCreatedAt: Date.now(),
      valueNetto,
      valueVat,
      valueBrutto,
      vatRate,
      items,
      additionalData,
    });

    return { ...ocrJson, items, vatRate };
  },
});

export const runOrderItemsOcrForFile = action({
  args: {
    orderId: v.id("orders"),
    fileItemId: v.string(),
    fileName: v.string(),
  },
  handler: async (ctx, { orderId, fileItemId, fileName }): Promise<Record<string, unknown>> => {
    const { order, quote, driveId } = await resolveDriveForOrder(ctx, orderId);
    if (!driveId) throw new Error("Brak folderu SharePoint dla tego zlecenia");

    const vatRate = order.vatRate ?? quote?.vatRate ?? 23;
    const { ocrJson, items: rawItems } = await extractOfferItemsFromDriveFile(ctx, {
      driveId,
      fileItemId,
      vatRate,
    });
    const items = attachDrawingSourceFile(rawItems, fileItemId);

    await ctx.runMutation(internal.orderOcr._saveResult, {
      orderId,
      fileItemId,
      fileName,
      items,
      ocrJson,
    });

    return { ...ocrJson, items, vatRate };
  },
});

export const listFolderContents = action({
  args: { quoteId: v.id("quotes"), folderId: v.optional(v.string()) },
  handler: async (ctx, { quoteId, folderId }) => {
    const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
    const sp = quote?.sharepoint;
    if (!sp?.subfolderItemId || !sp?.driveId) return [];

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) return [];

    const targetId = folderId ?? sp.subfolderItemId;
    const token = await getGraphToken(tenantId, clientId, clientSecret);

    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${targetId}/children` +
        `?$select=id,name,size,lastModifiedDateTime,file,folder`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (res.status === 404) return [];
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graph list folder ${res.status}: ${text}`);
    }

    const data = (await res.json()) as {
      value: Array<{
        id: string;
        name: string;
        size: number;
        lastModifiedDateTime: string;
        file?: { mimeType: string };
        folder?: { childCount: number };
      }>;
    };

    const items = data.value.map((item) => ({
      id: item.id,
      name: item.name,
      isFolder: !!item.folder,
      size: item.size ?? 0,
      lastModifiedDateTime: item.lastModifiedDateTime ?? "",
      mimeType: item.file?.mimeType ?? "",
      childCount: item.folder?.childCount ?? 0,
    }));

    items.sort((a, b) => {
      if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
      return a.name.localeCompare(b.name, "pl");
    });

    return items;
  },
});

export const createSharepointSubfolder = action({
  args: { quoteId: v.id("quotes"), parentItemId: v.string(), name: v.string() },
  handler: async (ctx, { quoteId, parentItemId, name }) => {
    const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
    const sp = quote?.sharepoint;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint");

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    const cleanName = sanitizeFolderName(name);
    if (!cleanName) throw new Error("Nieprawidłowa nazwa folderu");

    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${parentItemId}/children`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: cleanName,
          folder: {},
          "@microsoft.graph.conflictBehavior": "rename",
        }),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graph create folder ${res.status}: ${text}`);
    }

    const data = (await res.json()) as {
      id: string;
      name: string;
      lastModifiedDateTime: string;
    };

    return {
      id: data.id,
      name: data.name,
      isFolder: true as const,
      size: 0,
      lastModifiedDateTime: data.lastModifiedDateTime ?? new Date().toISOString(),
      mimeType: "",
      childCount: 0,
    };
  },
});

export const deleteSharepointItem = action({
  args: { quoteId: v.id("quotes"), itemId: v.string() },
  handler: async (ctx, { quoteId, itemId }) => {
    const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
    const sp = quote?.sharepoint;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint");

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    await deleteFolder(token, sp.driveId, itemId);
  },
});

export const createUploadSessionInFolder = action({
  args: { quoteId: v.id("quotes"), parentItemId: v.string(), fileName: v.string() },
  handler: async (ctx, { quoteId, parentItemId, fileName }) => {
    const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
    const sp = quote?.sharepoint;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint");

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    const encodedName = encodeURIComponent(fileName);
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${parentItemId}:/${encodedName}:/createUploadSession`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          item: { "@microsoft.graph.conflictBehavior": "rename" },
        }),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graph upload session ${res.status}: ${text}`);
    }

    const data = (await res.json()) as { uploadUrl: string };
    return { uploadUrl: data.uploadUrl };
  },
});

const QUOTE_SUBFOLDERS = ["Wycena", "Produkcja", "Załącznik", "Zamówienia", "Dokumentacja", "Umowy"];

async function createQuoteSubfolders(
  token: string,
  driveId: string,
  parentPath: string,
  quoteFolderName: string,
): Promise<{ wycenaFolderId: string | null }> {
  let wycenaFolderId: string | null = null;
  for (const folderName of QUOTE_SUBFOLDERS) {
    const folder = await ensureFolder(token, driveId, `${parentPath}/${quoteFolderName}`, folderName);
    if (folderName === "Wycena") {
      wycenaFolderId = folder.id;
    }
  }
  return { wycenaFolderId };
}

export const createFolderForQuote = internalAction({
  args: { quoteId: v.id("quotes") },
  handler: async (ctx, { quoteId }) => {
    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    const driveId = process.env.MS_GRAPH_DRIVE_ID;
    const parentPath = process.env.SHAREPOINT_PARENT_PATH ?? "Klienci";

    if (!tenantId || !clientId || !clientSecret || !driveId) {
      console.warn(
        "[sharepoint] Brak konfiguracji env (MS_TENANT_ID / MS_CLIENT_ID / MS_CLIENT_SECRET / MS_GRAPH_DRIVE_ID) — pomijam tworzenie folderu",
      );
      return;
    }

    const quote = (await ctx.runQuery(internal.quotes._getInternal, { quoteId })) as {
      _id: Id<"quotes">;
      code: string;
      contact: { name: string };
      clientId?: Id<"clients">;
      customLabel?: string;
      _creationTime: number;
    } | null;

    if (!quote) {
      console.warn(`[sharepoint] Wycena ${quoteId} nie istnieje — pomijam`);
      return;
    }

    let lastError = "";

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        if (attempt > 1) {
          await new Promise((r) => setTimeout(r, BACKOFF_MS[attempt - 2]));
        }

        const token = await getGraphToken(tenantId, clientId, clientSecret);

        let client = null;
        if (quote.clientId) {
          client = (await ctx.runQuery(api.clients.get, { id: quote.clientId })) as {
            name: string;
            type?: string;
            nip?: string;
          } | null;
        }

        let clientFolderName;
        if (client && client.type === "business" && client.nip) {
          const cleanNip = client.nip.replace(/\D/g, "");
          clientFolderName = `${sanitizeFolderName(client.name)}_${cleanNip}`;
        } else {
          clientFolderName = buildClientFolderName(quote.contact.name);
        }

        const { id: clientFolderId, webUrl: clientWebUrl } = await ensureFolder(
          token,
          driveId,
          parentPath,
          clientFolderName,
        );

        if (quote.clientId) {
          await ctx.runMutation(internal.clients._attachSharepointFolder, {
            clientId: quote.clientId,
            itemId: clientFolderId,
            driveId,
            webUrl: clientWebUrl,
          });
        }

        const quoteFolderName = buildQuoteSubfolderName(
          quote.code,
          quote._creationTime,
          client && client.type === "business" ? client.name : quote.contact.name,
          quote.customLabel,
        );
        const { id: quoteFolderId, webUrl: quoteWebUrl } = await ensureFolder(
          token,
          driveId,
          `${parentPath}/${clientFolderName}`,
          quoteFolderName,
        );

        const { wycenaFolderId } = await createQuoteSubfolders(
          token,
          driveId,
          `${parentPath}/${clientFolderName}`,
          quoteFolderName,
        );

        await ctx.runMutation(internal.quotes._attachSharepoint, {
          quoteId,
          parentFolderItemId: clientFolderId,
          subfolderItemId: quoteFolderId,
          driveId,
          webUrl: quoteWebUrl,
        });

        // Trigger SharePoint webhook registration
        if (wycenaFolderId) {
          const siteUrl = process.env.CONVEX_SITE_URL;
          if (siteUrl && !siteUrl.includes("127.0.0.1") && !siteUrl.includes("localhost")) {
            const notificationUrl = `${siteUrl}/api/sharepoint/webhook`;
            console.log(`[sharepoint] Rejestracja webhooka dla folderu Wycena: ${wycenaFolderId}`);
            await ctx.scheduler.runAfter(0, internal.sharepointWebhook.subscribeToWycenaFolder, {
              quoteId,
              driveId,
              itemId: wycenaFolderId,
              notificationUrl,
            });
          } else {
            console.warn(
              `[sharepoint] Pomijam rejestrację webhooka dla localhost/brak siteUrl (${siteUrl}).`,
            );
          }
        }

        console.log(
          `[sharepoint] Folder wyceny: ${quoteFolderName} → ${quoteWebUrl} (próba ${attempt})`,
        );
        return;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        console.error(`[sharepoint] Próba ${attempt}/${MAX_ATTEMPTS} nieudana:`, lastError);
      }
    }

    await ctx.runMutation(internal.quotes._markSharepointFailed, {
      quoteId,
      error: lastError,
      attempts: MAX_ATTEMPTS,
    });
  },
});

export const createFolderForOrder = internalAction({
  args: { orderId: v.id("orders") },
  handler: async (ctx, { orderId }) => {
    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    const driveId = process.env.MS_GRAPH_DRIVE_ID;
    const parentPath = process.env.SHAREPOINT_PARENT_PATH ?? "Klienci";

    if (!tenantId || !clientId || !clientSecret || !driveId) {
      console.warn(
        "[sharepoint] Brak konfiguracji env — pomijam tworzenie folderu dla zlecenia",
      );
      return;
    }

    const order = (await ctx.runQuery(internal.orders._getInternal, { orderId })) as {
      _id: Id<"orders">;
      orderNumber: string;
      clientName: string;
      clientId?: Id<"clients">;
      customLabel?: string;
      createdAt: number;
    } | null;

    if (!order) {
      console.warn(`[sharepoint] Zlecenie ${orderId} nie istnieje — pomijam`);
      return;
    }

    let lastError = "";

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        if (attempt > 1) {
          await new Promise((r) => setTimeout(r, BACKOFF_MS[attempt - 2]));
        }

        const token = await getGraphToken(tenantId, clientId, clientSecret);

        let client = null;
        if (order.clientId) {
          client = (await ctx.runQuery(api.clients.get, { id: order.clientId })) as {
            name: string;
            type?: string;
            nip?: string;
          } | null;
        }

        let clientFolderName;
        if (client && client.type === "business" && client.nip) {
          const cleanNip = client.nip.replace(/\D/g, "");
          clientFolderName = `${sanitizeFolderName(client.name)}_${cleanNip}`;
        } else {
          clientFolderName = buildClientFolderName(order.clientName);
        }

        const { id: clientFolderId, webUrl: clientWebUrl } = await ensureFolder(
          token,
          driveId,
          parentPath,
          clientFolderName,
        );

        if (order.clientId) {
          await ctx.runMutation(internal.clients._attachSharepointFolder, {
            clientId: order.clientId,
            itemId: clientFolderId,
            driveId,
            webUrl: clientWebUrl,
          });
        }

        const orderFolderName = buildQuoteSubfolderName(
          order.orderNumber,
          order.createdAt,
          client && client.type === "business" ? client.name : order.clientName,
          order.customLabel,
        );
        const { id: orderFolderId, webUrl: orderWebUrl } = await ensureFolder(
          token,
          driveId,
          `${parentPath}/${clientFolderName}`,
          orderFolderName,
        );

        // Tworzymy podfoldery
        const ORDER_SUBFOLDERS = ["Produkcja", "Załącznik", "Zamówienia", "Dokumentacja", "Umowy"];
        for (const folderName of ORDER_SUBFOLDERS) {
          await ensureFolder(
            token,
            driveId,
            `${parentPath}/${clientFolderName}/${orderFolderName}`,
            folderName
          );
        }
        await ctx.runMutation(internal.orders._attachSharepoint, {
          orderId,
          parentFolderItemId: clientFolderId,
          subfolderItemId: orderFolderId,
          driveId,
          webUrl: orderWebUrl,
        });

        console.log(
          `[sharepoint] Folder zlecenia: ${orderFolderName} → ${orderWebUrl} (próba ${attempt})`,
        );
        return;
      } catch (err: any) {
        lastError = err instanceof Error ? err.message : String(err);
        console.error(`[sharepoint] Próba ${attempt}/${MAX_ATTEMPTS} nieudana dla zlecenia:`, err, err?.stack);
      }
    }

    await ctx.runMutation(internal.orders._markSharepointFailed, {
      orderId,
      error: lastError,
      attempts: MAX_ATTEMPTS,
    });
  },
});

// ─── Internal variants for webhook-triggered OCR ──────────────────────────────

// Internal version of listWycenaSubfolderFiles (no auth check)
export const listWycenaSubfolderFilesInternal = internalAction({
  args: { quoteId: v.id("quotes") },
  handler: async (ctx, { quoteId }) => {
    const quote = await ctx.runQuery(api.quotes.get, { id: quoteId });
    const sp = quote?.sharepoint;
    if (!sp?.subfolderItemId || !sp?.driveId || sp.status !== "created") return [];

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) return [];

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${sp.subfolderItemId}:/Wycena:/children` +
        `?$select=id,name,size,lastModifiedDateTime,file`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (res.status === 404) return [];
    if (!res.ok) return [];

    const data = (await res.json()) as {
      value: Array<{ id: string; name: string; size: number; lastModifiedDateTime: string; file?: { mimeType: string } }>;
    };

    return data.value
      .filter((item) => !!item.file && item.name.toLowerCase().endsWith(".pdf"))
      .map((item) => ({ id: item.id, name: item.name }));
  },
});

// Internal version of runOcrForFile (called from webhook handler)
export const runOcrForFileInternal = internalAction({
  args: {
    quoteId: v.id("quotes"),
    fileItemId: v.string(),
    fileName: v.string(),
  },
  handler: async (ctx, args): Promise<void> => {
    // Delegate to the public action — it has all the logic
    await ctx.runAction(api.sharepoint.runOcrForFile, args);
  },
});

export const listAvailableAnthropicModels = action({
  args: {},
  handler: async (ctx) => {
    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    if (!anthropicKey) return { error: "Brak ANTHROPIC_API_KEY w konfiguracji Convex" };
    const res = await fetch("https://api.anthropic.com/v1/models", {
      headers: {
        "x-api-key": anthropicKey,
        "anthropic-version": "2023-06-01",
      },
    });
    if (!res.ok) {
      return { status: res.status, errorText: await res.text() };
    }
    const data = (await res.json()) as { data?: Array<{ id: string; display_name?: string; created_at?: string }> };
    return { status: res.status, models: data.data ?? [] };
  },
});


// --- ORDER SHAREPOINT METHODS ---
export const listOrderFolderContents = action({
  args: { orderId: v.id("orders"), folderId: v.optional(v.string()) },
  handler: async (ctx, { orderId, folderId }) => {
    const order = await ctx.runQuery(api.orders.get, { id: orderId });
    const sp = order?.sharepoint;
    if (!sp?.subfolderItemId || !sp?.driveId) return [];

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) return [];

    const targetId = folderId ?? sp.subfolderItemId;
    const token = await getGraphToken(tenantId, clientId, clientSecret);

    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${targetId}/children` +
        `?$select=id,name,size,lastModifiedDateTime,file,folder`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (res.status === 404) return [];
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graph list folder ${res.status}: ${text}`);
    }

    const data = (await res.json()) as {
      value: Array<{
        id: string;
        name: string;
        size: number;
        lastModifiedDateTime: string;
        file?: { mimeType: string };
        folder?: { childCount: number };
      }>;
    };

    const items = data.value.map((item) => ({
      id: item.id,
      name: item.name,
      isFolder: !!item.folder,
      size: item.size ?? 0,
      lastModifiedDateTime: item.lastModifiedDateTime ?? "",
      mimeType: item.file?.mimeType ?? "",
      childCount: item.folder?.childCount ?? 0,
    }));

    items.sort((a, b) => {
      if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
      return a.name.localeCompare(b.name, "pl");
    });

    return items;
  },
});

export const createOrderSharepointSubfolder = action({
  args: { orderId: v.id("orders"), parentItemId: v.string(), name: v.string() },
  handler: async (ctx, { orderId, parentItemId, name }) => {
    const order = await ctx.runQuery(api.orders.get, { id: orderId });
    const sp = order?.sharepoint;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint");

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    const cleanName = sanitizeFolderName(name);
    if (!cleanName) throw new Error("Nieprawidłowa nazwa folderu");

    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${parentItemId}/children`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: cleanName,
          folder: {},
          "@microsoft.graph.conflictBehavior": "rename",
        }),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graph create folder ${res.status}: ${text}`);
    }

    const data = (await res.json()) as {
      id: string;
      name: string;
      lastModifiedDateTime: string;
    };

    return {
      id: data.id,
      name: data.name,
      isFolder: true as const,
      size: 0,
      lastModifiedDateTime: data.lastModifiedDateTime ?? new Date().toISOString(),
      mimeType: "",
      childCount: 0,
    };
  },
});

export async function uploadFileToOrderSubfolder(args: {
  driveId: string;
  orderFolderItemId: string;
  subfolderName: string;
  fileName: string;
  contentType: string;
  bytes: ArrayBuffer;
}): Promise<{ itemId: string; webUrl: string; fileName: string } | null> {
  const tenantId = process.env.MS_TENANT_ID;
  const clientId = process.env.MS_CLIENT_ID;
  const clientSecret = process.env.MS_CLIENT_SECRET;
  if (!tenantId || !clientId || !clientSecret) {
    return null;
  }

  const token = await getGraphToken(tenantId, clientId, clientSecret);
  const cleanSubfolder = sanitizeFolderName(args.subfolderName) || args.subfolderName;

  // 1. Sprawdź czy podfolder (np. "Faktury") już istnieje w folderze zlecenia
  const listRes = await fetch(
    `https://graph.microsoft.com/v1.0/drives/${args.driveId}/items/${args.orderFolderItemId}/children?$select=id,name,folder`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!listRes.ok) {
    const text = await listRes.text();
    throw new Error(`Graph list folder ${listRes.status}: ${text}`);
  }
  const listData = (await listRes.json()) as {
    value?: Array<{ id: string; name: string; folder?: unknown }>;
  };
  let targetFolderId = listData.value?.find(
    (item) => item.folder && item.name.toLowerCase() === cleanSubfolder.toLowerCase()
  )?.id;

  // 2. Jeśli nie istnieje, utwórz podfolder "Faktury"
  if (!targetFolderId) {
    const createRes = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${args.driveId}/items/${args.orderFolderItemId}/children`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: cleanSubfolder,
          folder: {},
          "@microsoft.graph.conflictBehavior": "fail",
        }),
      }
    );
    if (createRes.ok) {
      const created = (await createRes.json()) as { id: string };
      targetFolderId = created.id;
    } else if (createRes.status === 409) {
      // Równoległe utworzenie — pobierz ponownie
      const retryRes = await fetch(
        `https://graph.microsoft.com/v1.0/drives/${args.driveId}/items/${args.orderFolderItemId}/children?$select=id,name,folder`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (retryRes.ok) {
        const retryData = (await retryRes.json()) as {
          value?: Array<{ id: string; name: string; folder?: unknown }>;
        };
        targetFolderId = retryData.value?.find(
          (item) => item.folder && item.name.toLowerCase() === cleanSubfolder.toLowerCase()
        )?.id;
      }
    } else {
      const text = await createRes.text();
      throw new Error(`Graph create folder ${createRes.status}: ${text}`);
    }
  }

  if (!targetFolderId) {
    throw new Error("Nie udało się utworzyć ani odnaleźć folderu na OneDrive.");
  }

  // 3. Zapisz plik PDF w folderze "Faktury"
  const safeFileName = args.fileName.replace(/[/\\:*?"<>|]+/g, "_");
  const uploadRes = await fetch(
    `https://graph.microsoft.com/v1.0/drives/${args.driveId}/items/${targetFolderId}:/${encodeURIComponent(safeFileName)}:/content`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": args.contentType,
      },
      body: args.bytes,
    }
  );
  if (!uploadRes.ok) {
    const text = await uploadRes.text();
    throw new Error(`Graph upload file ${uploadRes.status}: ${text}`);
  }
  const uploaded = (await uploadRes.json()) as {
    id: string;
    webUrl: string;
    name: string;
  };

  return {
    itemId: uploaded.id,
    webUrl: uploaded.webUrl,
    fileName: uploaded.name || safeFileName,
  };
}

export async function deleteDriveItem(args: {
  driveId: string;
  itemId: string;
}): Promise<boolean> {
  const tenantId = process.env.MS_TENANT_ID;
  const clientId = process.env.MS_CLIENT_ID;
  const clientSecret = process.env.MS_CLIENT_SECRET;
  if (!tenantId || !clientId || !clientSecret) {
    return false;
  }

  const token = await getGraphToken(tenantId, clientId, clientSecret);
  const res = await fetch(
    `https://graph.microsoft.com/v1.0/drives/${args.driveId}/items/${args.itemId}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (res.status === 404) {
    return false;
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Graph delete item ${res.status}: ${text}`);
  }
  return true;
}

export const getOrderFileForPreview = action({
  args: { orderId: v.id("orders"), fileId: v.string() },
  handler: async (ctx, { orderId, fileId }): Promise<{ base64: string; contentType: string }> => {
    const order = await ctx.runQuery(api.orders.get, { id: orderId });
    const sp = order?.sharepoint;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint");

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${fileId}/content`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    if (!res.ok) throw new Error(`Nie można pobrać pliku (${res.status})`);

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > 10 * 1024 * 1024) {
      throw new Error("Plik jest za duży do podglądu (max 10 MB)");
    }

    const base64 = Buffer.from(buffer).toString("base64");
    const contentType = res.headers.get("content-type") ?? "application/octet-stream";
    return { base64, contentType };
  },
});

export const deleteOrderSharepointItem = action({
  args: { orderId: v.id("orders"), itemId: v.string() },
  handler: async (ctx, { orderId, itemId }) => {
    const order = await ctx.runQuery(api.orders.get, { id: orderId });
    const sp = order?.sharepoint;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint");

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    await deleteFolder(token, sp.driveId, itemId);
  },
});

export const createOrderUploadSessionInFolder = action({
  args: { orderId: v.id("orders"), parentItemId: v.string(), fileName: v.string() },
  handler: async (ctx, { orderId, parentItemId, fileName }) => {
    const order = await ctx.runQuery(api.orders.get, { id: orderId });
    const sp = order?.sharepoint;
    if (!sp?.driveId) throw new Error("Brak folderu SharePoint");

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    const encodedName = encodeURIComponent(fileName);
    const res = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${parentItemId}:/${encodedName}:/createUploadSession`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          item: { "@microsoft.graph.conflictBehavior": "rename" },
        }),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Graph upload session ${res.status}: ${text}`);
    }

    const data = (await res.json()) as { uploadUrl: string };
    return { uploadUrl: data.uploadUrl };
  },
});

export const uploadPartnerFileToOrder = internalAction({
  args: {
    orderIdOrNumber: v.string(),
    fileType: v.union(v.literal("RW"), v.literal("Rysunek")),
    fileName: v.string(),
    fileBase64: v.string(),
  },
  handler: async (ctx, args) => {
    // 1. Find the order by ID or orderNumber
    let order = null;
    if (args.orderIdOrNumber.length === 32) {
      order = await ctx.runQuery(internal.orders._getInternal, { orderId: args.orderIdOrNumber as any });
    }
    if (!order) {
      order = await ctx.runQuery(internal.orders.getByOrderNumberInternal, { orderNumber: args.orderIdOrNumber });
    }
    if (!order) throw new Error("Nie znaleziono zlecenia.");

    const targetOrderId = order._id;

    let sp = order.sharepoint;
    if (!sp?.driveId || !sp?.subfolderItemId) {
      for (let attempt = 0; attempt < 10; attempt++) {
        await new Promise((r) => setTimeout(r, 1000));
        const refetched = await ctx.runQuery(internal.orders._getInternal, { orderId: targetOrderId });
        sp = refetched?.sharepoint;
        if (sp?.driveId && sp?.subfolderItemId) {
          order = refetched;
          break;
        }
      }
    }

    if (!sp?.driveId || !sp?.subfolderItemId) {
      try {
        await ctx.runAction(internal.sharepoint.createFolderForOrder, { orderId: targetOrderId });
        order = await ctx.runQuery(internal.orders._getInternal, { orderId: targetOrderId });
        sp = order?.sharepoint;
      } catch (e) {
        console.error("Błąd synchronicznego tworzenia folderu SharePoint:", e);
      }
    }

    if (!sp?.driveId || !sp?.subfolderItemId) {
      throw new Error("Zlecenie nie ma utworzonego folderu SharePoint.");
    }

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany w zmiennych środowiskowych.");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);

    // 2. Upload to "Dokumentacja" subfolder on SharePoint if present, otherwise main folder
    let targetFolderId = sp.subfolderItemId;
    try {
      const folderRes = await fetch(
        `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${sp.subfolderItemId}:/Dokumentacja`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (folderRes.ok) {
        const folderData = (await folderRes.json()) as { id: string };
        targetFolderId = folderData.id;
      }
    } catch (e) {
      console.warn("Nie udało się odnaleźć podfolderu Dokumentacja, zapisuję w folderze głównym:", e);
    }

    // 3. Upload file content to SharePoint under targetFolderId
    const binaryBuffer = Buffer.from(args.fileBase64, "base64");

    // Format the filename: e.g. "RW_specyfikacja.pdf" or "Rysunek_layout.png"
    const prefixedName = `${args.fileType}_${args.fileName.replace(/[^a-zA-Z0-9.-]/g, "_")}`;
    const encodedName = encodeURIComponent(prefixedName);

    const uploadRes = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${sp.driveId}/items/${targetFolderId}:/${encodedName}:/content`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/octet-stream",
        },
        body: binaryBuffer,
      }
    );

    if (!uploadRes.ok) {
      const txt = await uploadRes.text();
      throw new Error(`Graph file upload failed ${uploadRes.status}: ${txt}`);
    }

    const uploadData = await uploadRes.json() as { id: string; name: string; webUrl: string };

    // 4. Log order activity
    await ctx.runMutation(internal.orders.logFileActivity, {
      orderId: targetOrderId,
      title: "Przesłano dokument przez API",
      detail: `Dodano plik ${prefixedName} do głównego folderu zlecenia w SharePoint`,
    });

    return {
      success: true,
      fileId: uploadData.id,
      fileName: uploadData.name,
      webUrl: uploadData.webUrl,
    };
  },
});

function parseLocaleNumber(val: unknown): number | undefined {
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : undefined;
  }
  if (typeof val !== "string") return undefined;
  const cleaned = val
    .replace(/\u00a0/g, " ")
    .replace(/[^0-9,.\-]/g, "")
    .replace(/\s+/g, "")
    .replace(",", ".");
  if (!cleaned) return undefined;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export const runMaterialOrderOcrForFile = action({
  args: {
    orderId: v.id("orders"),
    fileItemId: v.string(),
    fileName: v.string(),
    sourceType: v.union(v.literal("quote"), v.literal("order")),
    materialName: v.optional(v.string()),
    supplierName: v.optional(v.string()),
  },
  handler: async (
    ctx,
    { orderId, fileItemId, fileName, sourceType, materialName: overrideMaterialName, supplierName: overrideSupplierName },
  ): Promise<{
    id: string;
    orderNumber: string;
    supplierName: string;
    materialName: string;
    positionsCount: number;
    priceTotal: number;
    updated: boolean;
  }> => {
    const order = (await ctx.runQuery(api.orders.get, { id: orderId })) as {
      _id: string;
      quoteId?: string;
      sharepoint?: { driveId?: string };
    } | null;
    if (!order) throw new Error("Zlecenie nie istnieje.");

    let driveId: string | undefined;
    if (sourceType === "quote" && order.quoteId) {
      const quote = (await ctx.runQuery(api.quotes.get, {
        id: order.quoteId as any,
      })) as { sharepoint?: { driveId?: string } } | null;
      driveId = quote?.sharepoint?.driveId;
    } else {
      driveId = order.sharepoint?.driveId;
    }

    if (!driveId) {
      throw new Error("Brak skonfigurowanego folderu SharePoint dla tego zlecenia.");
    }

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany.");
    }

    const ocrProvider = await ctx.runQuery(api.systemSettings.getOcrProvider);
    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY;

    if (ocrProvider === "gemini") {
      if (!geminiKey) throw new Error("Brak klucza GEMINI_API_KEY w konfiguracji Convex.");
    } else {
      if (!anthropicKey) throw new Error("Brak klucza ANTHROPIC_API_KEY w konfiguracji Convex.");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    const fileRes = await fetch(
      `https://graph.microsoft.com/v1.0/drives/${driveId}/items/${fileItemId}/content`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!fileRes.ok) {
      throw new Error(`Nie można pobrać pliku z SharePoint (${fileRes.status})`);
    }

    const buffer = await fileRes.arrayBuffer();
    if (buffer.byteLength > 10 * 1024 * 1024) {
      throw new Error("Plik jest za duży do OCR (max 10 MB).");
    }
    const base64 = Buffer.from(buffer).toString("base64");

    const promptText = `Jesteś ekspertem od odczytu dokumentów zamówień materiałów budowlanych / szkła / wypełnień (np. zestawienia typu ZM_GLASS).
Przeanalizuj załączony dokument PDF (wszystkie niepuste strony) i wyodrębnij z niego dokładne dane zamówienia.

ZASADY:
- Liczby zwracaj jako czyste liczby z kropką dziesiętną (np. 1828.52, 0.65), bez spacji, jednostek i walut.
- Wymiary (szerokosc_mm, wysokosc_mm) podawaj jako liczby całkowite w mm (np. 804, 1876).
- Zachowaj wszystkie wiersze tabeli dokładnie w kolejności L.p. (nie scalaj identycznych wierszy!).
- Jeśli jakiegoś pola nie ma w dokumencie — ustaw null.

Zwróć TYLKO czysty JSON (bez markdown, bez \`\`\`json, bez komentarzy), dokładnie w tej strukturze:
{
  "numer_zamowienia": "np. ZM_GLASS 0007/12/2026/SGG Lubartów",
  "data_dokumentu": "np. 07.12.2026 lub null",
  "dostawca": {
    "nazwa": "nazwa dostawcy",
    "telefon": "telefon lub null",
    "email": "email lub null"
  },
  "odbiorca": {
    "nazwa": "nazwa odbiorcy lub null",
    "adres": "adres odbiorcy lub null"
  },
  "material": {
    "nazwa": "główna nazwa materiału/wypełnienia",
    "wariant": "dodatkowy opis/wariant obok nazwy lub null",
    "grubosc": "np. 24 mm, 0,5 mm lub null"
  },
  "pozycje": [
    {
      "lp": 1,
      "szerokosc_mm": 804,
      "wysokosc_mm": 1876,
      "ilosc": 1,
      "powierzchnia_poj_m2": 1.51,
      "powierzchnia_razem_m2": 1.51,
      "masa_razem_kg": 46.13,
      "cena_za_m2": 290.0,
      "cena_za_szt": 437.41,
      "cena_razem": 437.41,
      "polozenie_szkla": "np. ST-260806724-produkcja:1:2 lub null"
    }
  ],
  "podsumowanie": {
    "ilosc": 4,
    "powierzchnia_razem_m2": 6.31,
    "masa_razem_kg": 192.82,
    "cena_razem": 1828.52,
    "liczba_pozycji": 3
  }
}`;

    let rawText = "";

    async function executeGeminiOcr(): Promise<string> {
      if (!geminiKey) throw new Error("Brak klucza GEMINI_API_KEY w konfiguracji Convex.");
      const geminiModels = ["gemini-2.0-flash", "gemini-1.5-flash", "gemini-1.5-pro"];
      let geminiRes: Response | null = null;
      let geminiErrText = "";

      for (const gModel of geminiModels) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${gModel}:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { inlineData: { mimeType: "application/pdf", data: base64 } },
                    { text: promptText },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0,
                maxOutputTokens: 16000,
              },
            }),
          },
        );
        if (res.ok) {
          geminiRes = res;
          break;
        }
        geminiErrText = await res.text();
        if (res.status === 404 || geminiErrText.includes("NOT_FOUND")) continue;
        break;
      }

      if (!geminiRes || !geminiRes.ok) {
        throw new Error(`Błąd API Gemini: ${geminiErrText.slice(0, 250)}`);
      }
      const geminiData = (await geminiRes.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return geminiData.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    }

    if (ocrProvider === "gemini") {
      rawText = await executeGeminiOcr();
    } else {
      const modelsToTry = [
        "claude-sonnet-4-5-20250929",
        "claude-sonnet-4-6",
        "claude-haiku-4-5-20251001",
        "claude-3-7-sonnet-20250219",
      ];
      let anthropicRes: Response | null = null;
      let lastErrorText = "";

      for (const model of modelsToTry) {
        try {
          const res = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
              "x-api-key": anthropicKey!,
              "anthropic-version": "2023-06-01",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model,
              max_tokens: 8000,
              messages: [
                {
                  role: "user",
                  content: [
                    {
                      type: "document",
                      source: {
                        type: "base64",
                        media_type: "application/pdf",
                        data: base64,
                      },
                    },
                    { type: "text", text: promptText },
                  ],
                },
              ],
            }),
          });
          if (res.ok) {
            anthropicRes = res;
            break;
          }
          const text = await res.text();
          lastErrorText = text;
          if (res.status === 404 || text.includes("not_found_error")) continue;
          break;
        } catch (err) {
          console.warn(`[sharepoint] Błąd modelu ${model}:`, err);
        }
      }

      if (!anthropicRes || !anthropicRes.ok) {
        if (geminiKey) {
          rawText = await executeGeminiOcr();
        } else {
          throw new Error(`Błąd API Anthropic: ${lastErrorText.slice(0, 250)}`);
        }
      } else {
        const anthropicData = (await anthropicRes.json()) as {
          content: Array<{ type: string; text: string }>;
        };
        rawText = anthropicData.content.find((c) => c.type === "text")?.text ?? "";
      }
    }

    function parseOcrJson(raw: string): Record<string, any> {
      try {
        return JSON.parse(raw);
      } catch {}
      const cleaned = raw
        .replace(/^```[a-z]*\s*/im, "")
        .replace(/\s*```$/im, "")
        .trim();
      try {
        return JSON.parse(cleaned);
      } catch {}
      const firstBrace = raw.indexOf("{");
      const lastBrace = raw.lastIndexOf("}");
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        try {
          return JSON.parse(raw.slice(firstBrace, lastBrace + 1));
        } catch {}
      }
      throw new Error("OCR nie zwrócił poprawnego formatu JSON dla tego pliku.");
    }

    const parsed = parseOcrJson(rawText);
    const rawItems = Array.isArray(parsed.pozycje) ? parsed.pozycje : [];

    const items = rawItems.map((row: Record<string, unknown>, idx: number) => ({
      lp: parseLocaleNumber(row.lp) ?? idx + 1,
      widthMm: parseLocaleNumber(row.szerokosc_mm),
      heightMm: parseLocaleNumber(row.wysokosc_mm),
      quantity: parseLocaleNumber(row.ilosc) ?? 1,
      areaUnitM2: parseLocaleNumber(row.powierzchnia_poj_m2),
      areaTotalM2: parseLocaleNumber(row.powierzchnia_razem_m2),
      weightTotalKg: parseLocaleNumber(row.masa_razem_kg),
      pricePerM2: parseLocaleNumber(row.cena_za_m2),
      pricePerUnit: parseLocaleNumber(row.cena_za_szt),
      priceTotal: parseLocaleNumber(row.cena_razem) ?? 0,
      glassPosition:
        typeof row.polozenie_szkla === "string" && row.polozenie_szkla.trim()
          ? row.polozenie_szkla.trim()
          : undefined,
    }));

    const summary = (parsed.podsumowanie ?? {}) as Record<string, unknown>;
    const supplier = (parsed.dostawca ?? {}) as Record<string, unknown>;
    const recipient = (parsed.odbiorca ?? {}) as Record<string, unknown>;
    const material = (parsed.material ?? {}) as Record<string, unknown>;

    const saved = await ctx.runMutation(internal.orderMaterialOrders._upsertFromOcr, {
      orderId,
      fileItemId,
      fileName,
      orderNumber:
        typeof parsed.numer_zamowienia === "string" && parsed.numer_zamowienia.trim()
          ? parsed.numer_zamowienia.trim()
          : fileName.replace(/\.pdf$/i, ""),
      documentDate:
        typeof parsed.data_dokumentu === "string" && parsed.data_dokumentu.trim()
          ? parsed.data_dokumentu.trim()
          : undefined,
      supplierName:
        overrideSupplierName?.trim()
          ? overrideSupplierName.trim()
          : typeof supplier.nazwa === "string" && supplier.nazwa.trim()
            ? supplier.nazwa.trim()
            : "Nieznany dostawca",
      supplierPhone:
        typeof supplier.telefon === "string" && supplier.telefon.trim()
          ? supplier.telefon.trim()
          : undefined,
      supplierEmail:
        typeof supplier.email === "string" && supplier.email.trim()
          ? supplier.email.trim()
          : undefined,
      recipientName:
        typeof recipient.nazwa === "string" && recipient.nazwa.trim()
          ? recipient.nazwa.trim()
          : undefined,
      recipientAddress:
        typeof recipient.adres === "string" && recipient.adres.trim()
          ? recipient.adres.trim()
          : undefined,
      materialName:
        overrideMaterialName?.trim()
          ? overrideMaterialName.trim()
          : typeof material.nazwa === "string" && material.nazwa.trim()
            ? material.nazwa.trim()
            : fileName.replace(/\.pdf$/i, ""),
      materialVariant:
        typeof material.wariant === "string" && material.wariant.trim()
          ? material.wariant.trim()
          : undefined,
      thicknessLabel:
        typeof material.grubosc === "string" && material.grubosc.trim()
          ? material.grubosc.trim()
          : undefined,
      items,
      totals: {
        quantity: parseLocaleNumber(summary.ilosc),
        areaTotalM2: parseLocaleNumber(summary.powierzchnia_razem_m2),
        weightTotalKg: parseLocaleNumber(summary.masa_razem_kg),
        priceTotal: parseLocaleNumber(summary.cena_razem),
        positionsCount: parseLocaleNumber(summary.liczba_pozycji),
      },
    });

    return {
      ...saved,
      id: String(saved.id),
    };
  },
});

export const getOfferPdfForOrder = action({
  args: { orderId: v.id("orders"), fileId: v.string() },
  handler: async (
    ctx,
    { orderId, fileId }
  ): Promise<{ base64: string; contentType: string }> => {
    const { driveId, spLocations } = await resolveDriveForOrder(ctx, orderId);
    const candidateDriveIds = Array.from(
      new Set(
        [driveId, ...spLocations.map((loc) => loc.driveId)].filter(
          (id): id is string => Boolean(id)
        )
      )
    );
    if (candidateDriveIds.length === 0) {
      throw new Error("Brak folderu SharePoint dla tego zlecenia");
    }

    const tenantId = process.env.MS_TENANT_ID;
    const clientId = process.env.MS_CLIENT_ID;
    const clientSecret = process.env.MS_CLIENT_SECRET;
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error("SharePoint nie jest skonfigurowany");
    }

    const token = await getGraphToken(tenantId, clientId, clientSecret);
    let res: Response | null = null;
    for (const candidateDriveId of candidateDriveIds) {
      const attempt = await fetch(
        `https://graph.microsoft.com/v1.0/drives/${candidateDriveId}/items/${fileId}/content`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (attempt.ok) {
        res = attempt;
        break;
      }
      res = attempt;
      if (attempt.status !== 404) break;
    }

    if (!res || !res.ok) {
      throw new Error(`Nie można pobrać pliku PDF (${res?.status ?? "unknown"})`);
    }

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > 10 * 1024 * 1024) {
      throw new Error("Plik PDF jest za duży (max 10 MB)");
    }

    return {
      base64: Buffer.from(buffer).toString("base64"),
      contentType: res.headers.get("content-type") ?? "application/pdf",
    };
  },
});

export const resolveOrderOfferPdfSources = action({
  args: { orderId: v.id("orders") },
  handler: async (
    ctx,
    { orderId }
  ): Promise<{
    hasSharepoint: boolean;
    files: Array<{ fileItemId: string; fileName: string; origin: string }>;
  }> => {
    const { order, spLocations } = await resolveDriveForOrder(ctx, orderId);
    const seen = new Set<string>();
    const files: Array<{ fileItemId: string; fileName: string; origin: string }> = [];

    const addCandidate = (fileItemId: string | undefined, fileName: string | undefined, origin: string) => {
      if (!fileItemId || seen.has(fileItemId)) return;
      seen.add(fileItemId);
      files.push({
        fileItemId,
        fileName: fileName || "Oferta.pdf",
        origin,
      });
    };

    const orderOcr = (await ctx.runQuery(api.orderOcr.listByOrder, { orderId })) as Array<{
      fileItemId: string;
      fileName: string;
      processedAt: number;
    }>;
    for (const r of [...orderOcr].sort((a, b) => b.processedAt - a.processedAt)) {
      addCandidate(r.fileItemId, r.fileName, "order_ocr");
    }

    if (order.quoteId) {
      const versions = (await ctx.runQuery(api.quoteVersions.listByQuote, {
        quoteId: order.quoteId,
      })) as Array<{
        status?: string;
        source?: string;
        fileItemId?: string;
        fileName?: string;
      }>;
      const acceptedFirst = [...versions].sort((a, b) =>
        a.status === "accepted" && b.status !== "accepted"
          ? -1
          : b.status === "accepted" && a.status !== "accepted"
            ? 1
            : 0
      );
      for (const vDoc of acceptedFirst) {
        if (vDoc.source === "ocr" && vDoc.fileItemId) {
          addCandidate(vDoc.fileItemId, vDoc.fileName, "quote_version");
        }
      }

      const quoteOcr = (await ctx.runQuery(api.quoteOcr.listByQuote, {
        quoteId: order.quoteId,
      })) as Array<{ fileItemId: string; fileName: string; processedAt: number }>;
      for (const r of [...quoteOcr].sort((a, b) => b.processedAt - a.processedAt)) {
        addCandidate(r.fileItemId, r.fileName, "quote_ocr");
      }
    }

    // Always also check PDFs in linked SharePoint folders (Wycena + root) so multi-file folders aren't missed
    if (spLocations.length > 0) {
      const tenantId = process.env.MS_TENANT_ID;
      const clientId = process.env.MS_CLIENT_ID;
      const clientSecret = process.env.MS_CLIENT_SECRET;
      if (tenantId && clientId && clientSecret) {
        const token = await getGraphToken(tenantId, clientId, clientSecret);
        for (const loc of spLocations) {
          const listChildren = async (parentId: string) => {
            const r = await fetch(
              `https://graph.microsoft.com/v1.0/drives/${loc.driveId}/items/${parentId}/children?$select=id,name,file,folder`,
              { headers: { Authorization: `Bearer ${token}` } },
            );
            if (!r.ok) return [] as Array<{ id: string; name: string; file?: { mimeType?: string }; folder?: unknown }>;
            const d = (await r.json()) as {
              value?: Array<{ id: string; name: string; file?: { mimeType?: string }; folder?: unknown }>;
            };
            return d.value ?? [];
          };

          const rootEntries = await listChildren(loc.subfolderItemId);
          const wycenaDir = rootEntries.find(
            (e) => Boolean(e.folder) && e.name.trim().toLowerCase() === "wycena"
          );
          const dirsToScan = wycenaDir ? [await listChildren(wycenaDir.id), rootEntries] : [rootEntries];
          for (const entries of dirsToScan) {
            for (const entry of entries) {
              if (entry.folder) continue;
              const isPdf =
                entry.name.toLowerCase().endsWith(".pdf") ||
                entry.file?.mimeType?.toLowerCase() === "application/pdf";
              if (isPdf) {
                addCandidate(entry.id, entry.name, wycenaDir ? "quote_wycena" : "sharepoint_root");
              }
            }
          }
        }
      }
    }

    return {
      hasSharepoint: spLocations.length > 0,
      files,
    };
  },
});

function extractDrawingBboxFromRow(obj: Record<string, unknown>) {
  const nested =
    (obj.rysunek && typeof obj.rysunek === "object"
      ? (obj.rysunek as Record<string, unknown>)
      : null) ??
    (obj.bbox && typeof obj.bbox === "object" && !Array.isArray(obj.bbox)
      ? (obj.bbox as Record<string, unknown>)
      : null);

  const boxArr = Array.isArray(obj.box_2d)
    ? obj.box_2d
    : Array.isArray(obj.bbox)
      ? obj.bbox
      : nested && Array.isArray(nested.box_2d)
        ? nested.box_2d
        : null;

  const strona = obj.strona ?? obj.page ?? nested?.strona ?? nested?.page;

  if (boxArr && boxArr.length === 4) {
    return parseDrawingMeta({
      strona,
      ymin: boxArr[0],
      xmin: boxArr[1],
      ymax: boxArr[2],
      xmax: boxArr[3],
    });
  }

  return parseDrawingMeta({
    strona,
    ymin: obj.ymin ?? nested?.ymin,
    xmin: obj.xmin ?? nested?.xmin,
    ymax: obj.ymax ?? nested?.ymax,
    xmax: obj.xmax ?? nested?.xmax,
  });
}

export const detectItemDrawingsFromPageImages = action({
  args: {
    pageImages: v.array(
      v.object({
        page: v.number(),
        imageBase64: v.string(),
        mimeType: v.optional(v.string()),
      })
    ),
    items: v.array(
      v.object({
        lp: v.number(),
        description: v.string(),
      })
    ),
  },
  handler: async (
    _ctx,
    { pageImages, items }
  ): Promise<{
    drawings: Array<{
      lp: number;
      drawingPage: number;
      drawingBbox: { ymin: number; xmin: number; ymax: number; xmax: number };
    }>;
  }> => {
    if (pageImages.length === 0 || items.length === 0) {
      return { drawings: [] };
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    if (!geminiKey && !anthropicKey) {
      throw new Error("Brak klucza GEMINI_API_KEY ani ANTHROPIC_API_KEY w Convex.");
    }

    const itemsListText = items
      .map((it) => `item_id="ITEM_${it.lp}" -> ${it.description}`)
      .join("\n");

    const promptText = `Otrzymujesz ponumerowane obrazy stron dokumentu ofertowego (stolarka aluminiowa / okna / drzwi / witryny / pergole) oraz listę pozycji zlecenia.

LISTA POZYCJI DO DOPASOWANIA:
${itemsListText}

ZADANIE:
Dla każdej pozycji z powyższej listy sprawdź, czy na którejkolwiek z załączonych stron widnieje przypisany do niej RYSUNEK TECHNICZNY / SCHEMAT KONSTRUKCJI (szkic okna, drzwi, witryny wraz z wymiarami).
Zwróć współrzędne prostokąta wycinającego ten rysunek na właściwej stronie w skali znormalizowanej 0..1000:
- "item_id": dokładnie identyfikator "ITEM_..." z listy powyżej (UWAGA: na PDF mogą być inne numery "Poz.", np. "Poz. 2" — zawsze zwróć item_id z listy powyżej!),
- "strona": numer strony (zgodny z podanym opisem "Strona N"),
- "ymin": górna krawędź rysunku (0..1000),
- "xmin": lewa krawędź rysunku (0..1000),
- "ymax": dolna krawędź rysunku (0..1000),
- "xmax": prawa krawędź rysunku (0..1000).

BARDZO WAŻNE ZASADY:
1. Dopasuj rysunek po wymiarach, systemie i opisie (np. PE78N B=2780 H=880 albo "B=2 780, H=880", SL1800 B=3020 H=2603).
2. Prostokąt MUSI obejmować CAŁY rysunek konstrukcji razem z zewnętrznymi strzałkami i liczbami wymiarowymi (np. górny wymiar szerokości i prawe wymiary wysokości) oraz opisem szyby wewnątrz rysunku.
3. Jeśli pozycja to usługa (np. montaż, transport) albo jej rysunku nie ma na pokazanych stronach — nie umieszczaj jej w "rysunki".
4. Zwróć TYLKO czysty JSON (bez komentarzy ani markdown):
{
  "rysunki": [
    { "item_id": "ITEM_1", "strona": 1, "ymin": 120, "xmin": 50, "ymax": 420, "xmax": 520 }
  ]
}`;

    let rawText = "";
    const providerErrors: string[] = [];

    if (geminiKey) {
      const parts: Array<Record<string, unknown>> = [];
      for (const p of pageImages) {
        parts.push({ text: `Strona ${p.page}:` });
        parts.push({
          inlineData: {
            mimeType: p.mimeType || "image/jpeg",
            data: p.imageBase64,
          },
        });
      }
      parts.push({ text: promptText });

      const geminiModels = ["gemini-2.0-flash", "gemini-2.5-flash", "gemini-1.5-flash"];
      let geminiRes: Response | null = null;
      let geminiErr = "";
      for (const gModel of geminiModels) {
        const genConfig: Record<string, unknown> = {
          responseMimeType: "application/json",
          temperature: 0,
          maxOutputTokens: 8192,
        };
        if (gModel.includes("2.5")) {
          genConfig.thinkingConfig = { thinkingBudget: 0 };
        }
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${gModel}:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts }],
              generationConfig: genConfig,
            }),
          }
        );
        if (res.ok) {
          geminiRes = res;
          break;
        }
        geminiErr = await res.text();
        if (res.status === 404 || geminiErr.includes("NOT_FOUND")) continue;
        break;
      }

      if (geminiRes?.ok) {
        const geminiData = (await geminiRes.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        rawText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      } else if (geminiErr) {
        providerErrors.push(`Gemini: ${geminiErr.slice(0, 160)}`);
      }
    }

    if (!rawText && anthropicKey) {
      const content: Array<Record<string, unknown>> = [];
      for (const p of pageImages) {
        content.push({ type: "text", text: `Strona ${p.page}:` });
        content.push({
          type: "image",
          source: {
            type: "base64",
            media_type: p.mimeType || "image/jpeg",
            data: p.imageBase64,
          },
        });
      }
      content.push({ type: "text", text: promptText });

      const anthropicModels = [
        "claude-sonnet-4-5-20250929",
        "claude-sonnet-4-6",
        "claude-haiku-4-5-20251001",
        "claude-3-7-sonnet-20250219",
      ];
      let anthropicRes: Response | null = null;
      let lastAnthropicErr = "";

      for (const aModel of anthropicModels) {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": anthropicKey,
            "anthropic-version": "2023-06-01",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: aModel,
            max_tokens: 4096,
            messages: [{ role: "user", content }],
          }),
        });
        if (res.ok) {
          anthropicRes = res;
          break;
        }
        lastAnthropicErr = await res.text();
        if (res.status === 404 || lastAnthropicErr.includes("not_found_error")) continue;
        break;
      }

      if (anthropicRes?.ok) {
        const data = (await anthropicRes.json()) as {
          content: Array<{ type: string; text: string }>;
        };
        rawText = data.content.find((c) => c.type === "text")?.text ?? "";
      } else if (lastAnthropicErr) {
        providerErrors.push(`Anthropic: ${lastAnthropicErr.slice(0, 160)}`);
      }
    }

    if (!rawText) {
      throw new Error(
        providerErrors.length > 0
          ? providerErrors.join(" | ")
          : "Model AI zwrócił pustą odpowiedź przy wykrywaniu rysunków."
      );
    }

    let parsedRaw: unknown;
    try {
      const firstBracket = rawText.indexOf("[");
      const firstBrace = rawText.indexOf("{");
      if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
        const lastBracket = rawText.lastIndexOf("]");
        parsedRaw = JSON.parse(rawText.slice(firstBracket, lastBracket + 1));
      } else {
        parsedRaw = parseJsonFromLlmText(rawText);
      }
    } catch {
      parsedRaw = parseJsonFromLlmText(rawText);
    }

    const rawList: unknown[] = Array.isArray(parsedRaw)
      ? parsedRaw
      : parsedRaw && typeof parsedRaw === "object"
        ? (Array.isArray((parsedRaw as Record<string, unknown>).rysunki)
            ? ((parsedRaw as Record<string, unknown>).rysunki as unknown[])
            : Array.isArray((parsedRaw as Record<string, unknown>).drawings)
              ? ((parsedRaw as Record<string, unknown>).drawings as unknown[])
              : [])
        : [];

    const validLps = new Set(items.map((it) => it.lp));
    const validPages = new Set(pageImages.map((p) => p.page));

    const drawings: Array<{
      lp: number;
      drawingPage: number;
      drawingBbox: { ymin: number; xmin: number; ymax: number; xmax: number };
    }> = [];
    const seenLp = new Set<number>();

    for (const row of rawList) {
      if (!row || typeof row !== "object") continue;
      const obj = row as Record<string, unknown>;

      let lp: number | null = null;
      if (typeof obj.item_id === "string") {
        const m = obj.item_id.match(/(\d+)/);
        if (m) lp = Number(m[1]);
      } else if (obj.lp !== undefined) {
        lp = typeof obj.lp === "number" ? obj.lp : Number(obj.lp);
      }
      if (lp === null || !Number.isFinite(lp) || !validLps.has(lp) || seenLp.has(lp)) continue;

      const meta = extractDrawingBboxFromRow(obj);
      if (!meta.drawingPage || !meta.drawingBbox || !validPages.has(meta.drawingPage)) continue;

      seenLp.add(lp);
      drawings.push({
        lp,
        drawingPage: meta.drawingPage,
        drawingBbox: meta.drawingBbox,
      });
    }

    return { drawings };
  },
});





