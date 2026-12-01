"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { I, Icon } from "@/app/admin/_lib/icons";
import {
  ACCEPT_ATTR,
  MAX_FILE_BYTES,
  formatFileSize,
  isImage,
  isPdf,
} from "@/app/_lib/file-types";

// ─── Types ───────────────────────────────────────────────────────────────────

type DriveItem = {
  id: string;
  name: string;
  isFolder: boolean;
  size: number;
  lastModifiedDateTime: string;
  mimeType: string;
  childCount?: number;
};

type UploadItem = { name: string; progress: number; error?: string };

type PreviewState = {
  item: DriveItem;
  blobUrl: string | null;
  error: string | null;
  loading: boolean;
  previewable: boolean;
};

type QuoteShape = {
  _id: Id<"quotes">;
  sharepoint?: {
    status: "pending" | "created" | "failed";
    subfolderItemId?: string;
  };
};

type ListFn = (a: {
  quoteId: Id<"quotes">;
  folderId?: string;
}) => Promise<DriveItem[]>;

type UploadSessionFn = (a: {
  quoteId: Id<"quotes">;
  parentItemId: string;
  fileName: string;
}) => Promise<{ uploadUrl: string }>;

type CreateFolderFn = (a: {
  quoteId: Id<"quotes">;
  parentItemId: string;
  name: string;
}) => Promise<DriveItem>;

type DeleteFn = (a: {
  quoteId: Id<"quotes">;
  itemId: string;
}) => Promise<null | void>;

type PreviewFn = (a: {
  quoteId: Id<"quotes">;
  fileId: string;
}) => Promise<{ base64: string; contentType: string }>;

interface Actions {
  list: ListFn;
  uploadSession: UploadSessionFn;
  createFolder: CreateFolderFn;
  deleteItem: DeleteFn;
  getPreview: PreviewFn;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function b64ToBlob(base64: string, mt: string) {
  const bytes = atob(base64);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return new Blob([arr], { type: mt });
}

function canPreviewFile(name: string, mimeType: string) {
  return (
    isImage(name) ||
    isPdf(name) ||
    mimeType === "application/pdf" ||
    mimeType.startsWith("image/")
  );
}

// ─── Inline icons ────────────────────────────────────────────────────────────

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <span
      className="text-muted-foreground"
      style={{ flexShrink: 0, display: "flex", width: 14 }}
    >
      <Icon s={13} sw={2}>
        {open ? (
          <path d="m6 9 6 6 6-6" />
        ) : (
          <path d="m9 18 6-6-6-6" />
        )}
      </Icon>
    </span>
  );
}

function FolderSvg({ open }: { open?: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      style={{ flexShrink: 0 }}
      fill={open ? "#d97706" : "#f59e0b"}
      stroke="none"
    >
      <path d="M4 4h5l2 2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
    </svg>
  );
}

function FileSvg({ name, mimeType, size = 14 }: { name: string; mimeType: string; size?: number }) {
  const isPdfFile = isPdf(name) || mimeType === "application/pdf";
  const isImg = isImage(name) || mimeType.startsWith("image/");
  const color = isPdfFile ? "#ef4444" : isImg ? "#10b981" : "#6b7280";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={{ flexShrink: 0 }}
      fill={color}
      stroke="none"
    >
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z" />
    </svg>
  );
}

// ─── FileRow ─────────────────────────────────────────────────────────────────

interface FileRowProps {
  item: DriveItem;
  depth: number;
  archived?: boolean;
  selectableAll?: boolean;
  selected?: boolean;
  onPreview: () => void;
  onDelete: () => void;
  confirming: boolean;
  onConfirmStart: () => void;
  onConfirmCancel: () => void;
  deleting: boolean;
}

function FileRow({
  item,
  depth,
  archived,
  selectableAll = false,
  selected = false,
  onPreview,
  onDelete,
  confirming,
  onConfirmStart,
  onConfirmCancel,
  deleting,
}: FileRowProps) {
  const clickable = selectableAll || canPreviewFile(item.name, item.mimeType);
  const indent = depth * 16;

  return (
    <div
      className="flex items-center gap-1.5 py-[4px] pr-1.5 rounded group hover:bg-muted/50 text-sm transition-colors"
      style={{
        paddingLeft: `${8 + indent}px`,
        background: selected ? "rgba(59, 130, 246, 0.14)" : undefined,
        borderLeft: selected ? "2px solid #3b82f6" : "2px solid transparent",
      }}
    >
      <span style={{ width: 12, flexShrink: 0 }} />
      <FileSvg name={item.name} mimeType={item.mimeType} />

      {clickable ? (
        <button
          type="button"
          onClick={onPreview}
          className="truncate text-left hover:underline flex-1 min-w-0"
          style={{
            color: selected ? "#60a5fa" : undefined,
            fontWeight: selected ? 600 : undefined,
          }}
          title={item.name}
        >
          {item.name}
        </button>
      ) : (
        <span className="truncate flex-1 min-w-0" title={item.name}>
          {item.name}
        </span>
      )}

      <span className="text-xs text-muted-foreground whitespace-nowrap opacity-0 group-hover:opacity-100">
        {formatFileSize(item.size)}
      </span>
      {!selectableAll && (
        <span className="text-xs text-muted-foreground whitespace-nowrap opacity-0 group-hover:opacity-100">
          {fmtDate(item.lastModifiedDateTime)}
        </span>
      )}

      {!archived && (
        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
          {clickable && !selectableAll && (
            <button
              type="button"
              title="Podgląd"
              className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
              onClick={onPreview}
            >
              <Icon s={13} sw={1.7}>
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
                <circle cx="12" cy="12" r="3" />
              </Icon>
            </button>
          )}
          {confirming ? (
            <>
              <button
                type="button"
                className="text-xs px-1.5 py-0.5 rounded bg-destructive text-destructive-foreground"
                onClick={onDelete}
                disabled={deleting}
              >
                {deleting ? "…" : "Usuń"}
              </button>
              <button
                type="button"
                className="text-xs px-1.5 py-0.5 rounded hover:bg-muted text-muted-foreground"
                onClick={onConfirmCancel}
              >
                Anuluj
              </button>
            </>
          ) : (
            <button
              type="button"
              title="Usuń plik"
              className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-destructive"
              onClick={onConfirmStart}
            >
              <I.trash s={13} sw={1.6} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ─── FolderNode ───────────────────────────────────────────────────────────────

interface FolderNodeProps {
  quoteId: Id<"quotes">;
  item: DriveItem;
  depth: number;
  archived?: boolean;
  selectableAll?: boolean;
  selectedFileId?: string | null;
  actions: Actions;
  onPreview: (item: DriveItem) => void;
  onDeletedFile?: (fileId: string) => void;
  onDeleteSelf: () => void;
}

function FolderNode({
  quoteId,
  item,
  depth,
  archived,
  selectableAll = false,
  selectedFileId,
  actions,
  onPreview,
  onDeletedFile,
  onDeleteSelf,
}: FolderNodeProps) {
  const [expanded, setExpanded] = useState(false);
  const [contents, setContents] = useState<DriveItem[] | null>(null);
  const [contentsLoading, setContentsLoading] = useState(false);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmingDeleteSelf, setConfirmingDeleteSelf] = useState(false);
  const [deletingSelf, setDeletingSelf] = useState(false);
  const newFolderInputRef = useRef<HTMLInputElement>(null);

  const loadContents = useCallback(async () => {
    setContentsLoading(true);
    try {
      const result = await actions.list({ quoteId, folderId: item.id });
      setContents(result);
    } catch (e) {
      console.error("[folder-node] listContents:", e);
      setContents([]);
    } finally {
      setContentsLoading(false);
    }
  }, [quoteId, item.id, actions]);

  function handleToggle() {
    if (!expanded && contents === null) {
      void loadContents();
    }
    setExpanded((v) => !v);
  }

  async function handleUpload(files: FileList | File[]) {
    const arr = Array.from(files).filter((f) => f.size <= MAX_FILE_BYTES);
    if (arr.length === 0) return;
    setUploads(arr.map((f) => ({ name: f.name, progress: 0 })));
    await Promise.all(
      arr.map(async (f) => {
        try {
          const { uploadUrl } = await actions.uploadSession({
            quoteId,
            parentItemId: item.id,
            fileName: f.name,
          });
          const headers: Record<string, string> = {
            "Content-Length": String(f.size),
          };
          if (f.size > 0) {
            headers["Content-Range"] = `bytes 0-${f.size - 1}/${f.size}`;
          }
          const res = await fetch(uploadUrl, {
            method: "PUT",
            headers,
            body: f,
          });
          if (!res.ok && res.status !== 201) throw new Error(`Upload ${res.status}`);
          setUploads((u) =>
            u.map((it) =>
              it.name === f.name ? { ...it, progress: 100 } : it,
            ),
          );
        } catch (e) {
          setUploads((u) =>
            u.map((it) =>
              it.name === f.name
                ? { ...it, error: e instanceof Error ? e.message : "Błąd" }
                : it,
            ),
          );
        }
      }),
    );
    await loadContents();
    setTimeout(() => setUploads([]), 2500);
  }

  async function handleCreateFolder() {
    if (!newFolderName.trim()) return;
    setCreatingFolder(true);
    try {
      await actions.createFolder({
        quoteId,
        parentItemId: item.id,
        name: newFolderName.trim(),
      });
      setNewFolderName("");
      setShowNewFolder(false);
      await loadContents();
    } catch (e) {
      console.error("[folder-node] createFolder:", e);
    } finally {
      setCreatingFolder(false);
    }
  }

  async function handleDeleteChild(childId: string) {
    setDeletingId(childId);
    try {
      await actions.deleteItem({ quoteId, itemId: childId });
      onDeletedFile?.(childId);
      await loadContents();
    } catch (e) {
      console.error("[folder-node] deleteChild:", e);
    } finally {
      setDeletingId(null);
      setConfirmingDeleteId(null);
    }
  }

  async function handleDeleteSelf() {
    setDeletingSelf(true);
    try {
      await actions.deleteItem({ quoteId, itemId: item.id });
      onDeleteSelf();
    } catch (e) {
      console.error("[folder-node] deleteSelf:", e);
      setDeletingSelf(false);
      setConfirmingDeleteSelf(false);
    }
  }

  const indent = depth * 16;

  return (
    <div>
      {/* ── Folder header row ── */}
      <div
        className="flex items-center gap-1 py-[4px] pr-1 rounded group hover:bg-muted/50 text-sm"
        style={{ paddingLeft: `${8 + indent}px` }}
      >
        <button
          type="button"
          onClick={handleToggle}
          className="flex items-center gap-1.5 flex-1 min-w-0 text-left"
        >
          <ChevronIcon open={expanded} />
          <FolderSvg open={expanded} />
          <span className="truncate font-medium">{item.name}</span>
          {typeof item.childCount === "number" && item.childCount > 0 && (
            <span className="text-xs text-muted-foreground">
              ({item.childCount})
            </span>
          )}
        </button>

        {!archived && (
          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
            {/* Upload */}
            <label
              title="Dodaj pliki"
              className="cursor-pointer p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
            >
              <Icon s={13} sw={1.7}>
                <path d="M12 16V4M6 10l6-6 6 6M4 21h16" />
              </Icon>
              <input
                type="file"
                multiple
                accept={ACCEPT_ATTR}
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void handleUpload(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>

            {/* New folder */}
            <button
              type="button"
              title="Nowy folder"
              className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
              onClick={() => {
                setShowNewFolder((v) => !v);
                if (!expanded) {
                  setExpanded(true);
                  if (contents === null) void loadContents();
                }
                setTimeout(() => newFolderInputRef.current?.focus(), 50);
              }}
            >
              <Icon s={13} sw={1.7}>
                <path d="M4 4h5l2 2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
                <path d="M12 10v4M10 12h4" />
              </Icon>
            </button>

            {/* Delete self */}
            {confirmingDeleteSelf ? (
              <>
                <button
                  type="button"
                  className="text-xs px-1.5 py-0.5 rounded bg-destructive text-destructive-foreground"
                  onClick={() => void handleDeleteSelf()}
                  disabled={deletingSelf}
                >
                  {deletingSelf ? "…" : "Usuń"}
                </button>
                <button
                  type="button"
                  className="text-xs px-1.5 py-0.5 rounded hover:bg-muted text-muted-foreground"
                  onClick={() => setConfirmingDeleteSelf(false)}
                >
                  Anuluj
                </button>
              </>
            ) : (
              <button
                type="button"
                title="Usuń folder"
                className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-destructive"
                onClick={() => setConfirmingDeleteSelf(true)}
              >
                <I.trash s={13} sw={1.6} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── Expanded contents ── */}
      {expanded && (
        <div>
          {/* New folder input */}
          {showNewFolder && (
            <div
              className="flex items-center gap-1 py-1 pr-1"
              style={{ paddingLeft: `${8 + indent + 30}px` }}
            >
              <FolderSvg />
              <input
                ref={newFolderInputRef}
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleCreateFolder();
                  if (e.key === "Escape") {
                    setShowNewFolder(false);
                    setNewFolderName("");
                  }
                }}
                placeholder="Nazwa folderu"
                className="flex-1 text-sm border rounded px-2 py-0.5 bg-background focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <button
                type="button"
                onClick={() => void handleCreateFolder()}
                disabled={creatingFolder || !newFolderName.trim()}
                className="text-xs px-2 py-0.5 rounded bg-primary text-primary-foreground disabled:opacity-50"
              >
                {creatingFolder ? "…" : "Utwórz"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowNewFolder(false);
                  setNewFolderName("");
                }}
                className="text-xs px-2 py-0.5 rounded hover:bg-muted text-muted-foreground"
              >
                Anuluj
              </button>
            </div>
          )}

          {/* Loading */}
          {contentsLoading && (
            <div
              className="text-xs text-muted-foreground py-1"
              style={{ paddingLeft: `${8 + indent + 30}px` }}
            >
              Ładowanie…
            </div>
          )}

          {/* Empty */}
          {!contentsLoading &&
            contents !== null &&
            contents.length === 0 &&
            uploads.length === 0 && (
              <div
                className="text-xs text-muted-foreground py-1 italic"
                style={{ paddingLeft: `${8 + indent + 30}px` }}
              >
                Folder jest pusty
              </div>
            )}

          {/* Children */}
          {contents !== null &&
            contents.map((child) =>
              child.isFolder ? (
                <FolderNode
                  key={child.id}
                  quoteId={quoteId}
                  item={child}
                  depth={depth + 1}
                  archived={archived}
                  selectableAll={selectableAll}
                  selectedFileId={selectedFileId}
                  actions={actions}
                  onPreview={onPreview}
                  onDeletedFile={onDeletedFile}
                  onDeleteSelf={() => void loadContents()}
                />
              ) : (
                <FileRow
                  key={child.id}
                  item={child}
                  depth={depth + 1}
                  archived={archived}
                  selectableAll={selectableAll}
                  selected={selectedFileId === child.id}
                  onPreview={() => onPreview(child)}
                  onDelete={() => void handleDeleteChild(child.id)}
                  confirming={confirmingDeleteId === child.id}
                  onConfirmStart={() => setConfirmingDeleteId(child.id)}
                  onConfirmCancel={() => setConfirmingDeleteId(null)}
                  deleting={deletingId === child.id}
                />
              ),
            )}

          {/* Upload progress */}
          {uploads.length > 0 && (
            <div style={{ paddingLeft: `${8 + indent + 30}px` }}>
              {uploads.map((u, i) => (
                <div key={i} className="flex items-center gap-2 text-xs py-0.5">
                  <span className="text-muted-foreground truncate">{u.name}</span>
                  <span
                    className={
                      u.error ? "text-destructive" : "text-muted-foreground"
                    }
                  >
                    {u.error
                      ? u.error
                      : u.progress === 100
                        ? "Wysłano ✓"
                        : "Wysyłanie…"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── QuoteFileBrowser ─────────────────────────────────────────────────────────

export function QuoteFileBrowser({
  quote,
  archived,
  layout = "sidebar",
  topSlot,
}: {
  quote: QuoteShape;
  archived?: boolean;
  layout?: "sidebar" | "split";
  topSlot?: React.ReactNode;
}) {
  const [rootItems, setRootItems] = useState<DriveItem[] | null>(null);
  const [rootLoading, setRootLoading] = useState(false);
  const [rootConfirmingDeleteId, setRootConfirmingDeleteId] = useState<
    string | null
  >(null);
  const [rootDeletingId, setRootDeletingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [downloading, setDownloading] = useState(false);

  const listContents = useAction(api.sharepoint.listFolderContents);
  const uploadSession = useAction(api.sharepoint.createUploadSessionInFolder);
  const createFolder = useAction(api.sharepoint.createSharepointSubfolder);
  const deleteItem = useAction(api.sharepoint.deleteSharepointItem);
  const getFileContent = useAction(api.sharepoint.getFileForPreview);

  const actions: Actions = {
    list: listContents,
    uploadSession,
    createFolder,
    deleteItem,
    getPreview: getFileContent,
  };

  const hasFolder =
    quote.sharepoint?.status === "created" &&
    !!quote.sharepoint.subfolderItemId;

  const isSplit = layout === "split";

  const loadRoot = useCallback(async () => {
    if (!hasFolder) return;
    setRootLoading(true);
    try {
      const result = await listContents({ quoteId: quote._id });
      setRootItems(result);
    } catch (e) {
      console.error("[file-browser] loadRoot:", e);
      setRootItems([]);
    } finally {
      setRootLoading(false);
    }
  }, [quote._id, hasFolder, listContents]);

  useEffect(() => {
    void loadRoot();
  }, [loadRoot]);

  useEffect(() => {
    return () => {
      if (preview?.blobUrl) URL.revokeObjectURL(preview.blobUrl);
    };
  }, [preview?.blobUrl]);

  async function openPreview(item: DriveItem) {
    const previewable = canPreviewFile(item.name, item.mimeType);
    if (!isSplit && !previewable) return;

    if (preview?.blobUrl) URL.revokeObjectURL(preview.blobUrl);

    if (!previewable) {
      setPreview({
        item,
        blobUrl: null,
        error: null,
        loading: false,
        previewable: false,
      });
      return;
    }

    setPreview({
      item,
      blobUrl: null,
      error: null,
      loading: true,
      previewable: true,
    });
    try {
      const { base64, contentType } = await getFileContent({
        quoteId: quote._id,
        fileId: item.id,
      });
      const blob = b64ToBlob(base64, contentType);
      setPreview({
        item,
        blobUrl: URL.createObjectURL(blob),
        error: null,
        loading: false,
        previewable: true,
      });
    } catch (e) {
      setPreview({
        item,
        blobUrl: null,
        error: e instanceof Error ? e.message : "Błąd podglądu",
        loading: false,
        previewable: true,
      });
    }
  }

  function closePreview() {
    if (preview?.blobUrl) URL.revokeObjectURL(preview.blobUrl);
    setPreview(null);
  }

  async function handleDownload(item: DriveItem, existingBlobUrl: string | null) {
    if (existingBlobUrl) {
      const a = document.createElement("a");
      a.href = existingBlobUrl;
      a.download = item.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    setDownloading(true);
    try {
      const { base64, contentType } = await getFileContent({
        quoteId: quote._id,
        fileId: item.id,
      });
      const blob = b64ToBlob(base64, contentType);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = item.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setPreview((prev) =>
        prev && prev.item.id === item.id
          ? { ...prev, error: e instanceof Error ? e.message : "Nie udało się pobrać pliku" }
          : prev,
      );
    } finally {
      setDownloading(false);
    }
  }

  async function handleDeleteRootFile(itemId: string) {
    setRootDeletingId(itemId);
    try {
      await deleteItem({ quoteId: quote._id, itemId });
      if (preview?.item.id === itemId) closePreview();
      await loadRoot();
    } catch (e) {
      console.error("[file-browser] deleteRootFile:", e);
    } finally {
      setRootDeletingId(null);
      setRootConfirmingDeleteId(null);
    }
  }

  if (!hasFolder) {
    if (isSplit) {
      return (
        <div className="quote-files-split">
          <div className="quote-files-left-col">
            {topSlot}
            <section className="quote-files-tree-pane">
              <header className="quote-detail-section-head">
                <div className="quote-detail-section-title">
                  <span className="quote-detail-section-icon">
                    <I.paperclip s={14} />
                  </span>
                  <span>Pliki</span>
                </div>
              </header>
              <div className="quote-files-tree-body">
                <div className="quote-detail-files-no-folder">
                  <I.paperclip s={20} />
                  <div className="quote-detail-files-no-folder-title">
                    Brak folderu SharePoint
                  </div>
                  <div className="quote-detail-files-no-folder-hint">
                    Folder zostanie utworzony automatycznie.
                  </div>
                </div>
              </div>
            </section>
          </div>
          <section className="quote-files-preview-pane">
            <div className="quote-files-preview-body">
              <div className="quote-files-preview-placeholder">
                <I.paperclip s={22} />
                <div style={{ fontSize: 13 }}>Oczekiwanie na folder SharePoint…</div>
              </div>
            </div>
          </section>
        </div>
      );
    }

    return (
      <section className="quote-detail-section">
        <header className="quote-detail-section-head">
          <div className="quote-detail-section-title">
            <span className="quote-detail-section-icon">
              <I.paperclip s={14} />
            </span>
            <span>Pliki</span>
          </div>
        </header>
        <div className="quote-detail-section-body">
          <div className="quote-detail-files-no-folder">
            <I.paperclip s={20} />
            <div className="quote-detail-files-no-folder-title">
              Brak folderu SharePoint
            </div>
            <div className="quote-detail-files-no-folder-hint">
              Folder zostanie utworzony automatycznie. Jeśli się nie pojawia,
              użyj przycisku „Ponów" w sekcji SharePoint.
            </div>
          </div>
        </div>
      </section>
    );
  }

  const folders = rootItems?.filter((i) => i.isFolder) ?? [];
  const rootFiles = rootItems?.filter((i) => !i.isFolder) ?? [];
  const totalCount = rootItems?.length ?? 0;

  const treeContent = (
    <>
      {rootLoading && rootItems === null && (
        <div className="text-sm text-muted-foreground px-2 py-2">
          Ładowanie…
        </div>
      )}

      {!rootLoading && rootItems !== null && rootItems.length === 0 && (
        <div className="text-sm text-muted-foreground px-2 py-2">
          Brak plików i folderów
        </div>
      )}

      {rootItems !== null && rootItems.length > 0 && (
        <div className="py-1">
          {rootFiles.map((item) => (
            <FileRow
              key={item.id}
              item={item}
              depth={0}
              archived={archived}
              selectableAll={isSplit}
              selected={isSplit && preview?.item.id === item.id}
              onPreview={() => void openPreview(item)}
              onDelete={() => void handleDeleteRootFile(item.id)}
              confirming={rootConfirmingDeleteId === item.id}
              onConfirmStart={() => setRootConfirmingDeleteId(item.id)}
              onConfirmCancel={() => setRootConfirmingDeleteId(null)}
              deleting={rootDeletingId === item.id}
            />
          ))}

          {folders.map((item) => (
            <FolderNode
              key={item.id}
              quoteId={quote._id}
              item={item}
              depth={0}
              archived={archived}
              selectableAll={isSplit}
              selectedFileId={isSplit ? preview?.item.id ?? null : null}
              actions={actions}
              onPreview={openPreview}
              onDeletedFile={(deletedId) => {
                if (preview?.item.id === deletedId) closePreview();
              }}
              onDeleteSelf={() => void loadRoot()}
            />
          ))}
        </div>
      )}
    </>
  );

  // ─── Layout 2-kolumnowy (zakładka Pliki w wycenie — bez modala) ─────────────
  if (isSplit) {
    return (
      <div className="quote-files-split">
        {/* Kolumna lewa: Customowy Ribbon + Drzewo plików */}
        <div className="quote-files-left-col">
          {topSlot}
          <section className="quote-files-tree-pane">
            <header className="quote-detail-section-head">
              <div className="quote-detail-section-title">
                <span className="quote-detail-section-icon">
                  <I.paperclip s={14} />
                </span>
                <span>Pliki</span>
                {totalCount > 0 && (
                  <span className="quote-files-count">{totalCount}</span>
                )}
              </div>
              <div className="quote-detail-section-action">
                <button
                  type="button"
                  className="quote-detail-files-refresh"
                  onClick={() => void loadRoot()}
                  disabled={rootLoading}
                  title="Odśwież"
                >
                  <I.refresh s={14} />
                </button>
              </div>
            </header>
            <div className="quote-files-tree-body">{treeContent}</div>
          </section>
        </div>

        {/* Kolumna prawa: Wbudowany podgląd pliku */}
        <section className="quote-files-preview-pane">
          {!preview ? (
            <div className="quote-files-preview-body">
              <div className="quote-files-preview-placeholder">
                <span
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 10,
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid var(--border-subtle)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--text-muted)",
                  }}
                >
                  <I.doc s={20} />
                </span>
                <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text-primary)" }}>
                  Wybierz plik do podglądu
                </div>
                <div style={{ fontSize: 12.5, maxWidth: 340, lineHeight: 1.45 }}>
                  Kliknij dowolny plik w drzewie folderów po lewej stronie, aby wyświetlić go w tym miejscu.
                </div>
              </div>
            </div>
          ) : (
            <>
              <header className="quote-files-preview-head">
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  <FileSvg name={preview.item.name} mimeType={preview.item.mimeType} size={18} />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        color: "var(--text-primary)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={preview.item.name}
                    >
                      {preview.item.name}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      {formatFileSize(preview.item.size)}
                      {preview.item.lastModifiedDateTime
                        ? ` · ${fmtDate(preview.item.lastModifiedDateTime)}`
                        : ""}
                    </div>
                  </div>
                </div>

                <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  {preview.blobUrl && (
                    <a
                      href={preview.blobUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="fluent-btn fluent-btn-ghost"
                      style={{ fontSize: 11.5, padding: "4px 10px", textDecoration: "none" }}
                    >
                      Otwórz w nowej karcie
                    </a>
                  )}
                  <button
                    type="button"
                    className="fluent-btn fluent-btn-ghost"
                    style={{ fontSize: 11.5, padding: "4px 10px", display: "inline-flex", alignItems: "center", gap: 5 }}
                    disabled={downloading}
                    onClick={() => void handleDownload(preview.item, preview.blobUrl)}
                  >
                    <I.download s={13} />
                    <span>{downloading ? "Pobieranie…" : "Pobierz"}</span>
                  </button>
                  <button
                    type="button"
                    className="quote-detail-files-refresh"
                    onClick={closePreview}
                    title="Zamknij podgląd"
                  >
                    <I.x s={14} />
                  </button>
                </div>
              </header>

              <div className="quote-files-preview-body">
                {preview.loading && (
                  <div className="quote-files-preview-placeholder">
                    <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                      Ładowanie podglądu pliku…
                    </div>
                  </div>
                )}

                {preview.error && (
                  <div className="quote-files-preview-placeholder">
                    <div style={{ fontSize: 13, color: "#f85149", fontWeight: 600 }}>
                      {preview.error}
                    </div>
                  </div>
                )}

                {!preview.loading && !preview.error && !preview.previewable && (
                  <div className="quote-files-preview-placeholder">
                    <FileSvg name={preview.item.name} mimeType={preview.item.mimeType} size={36} />
                    <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text-primary)" }}>
                      {preview.item.name}
                    </div>
                    <div style={{ fontSize: 12.5, maxWidth: 360 }}>
                      Ten format pliku nie obsługuje podglądu w przeglądarce. Możesz pobrać plik na dysk.
                    </div>
                    <button
                      type="button"
                      className="fluent-btn fluent-btn-primary"
                      style={{ marginTop: 4, display: "inline-flex", alignItems: "center", gap: 6 }}
                      disabled={downloading}
                      onClick={() => void handleDownload(preview.item, null)}
                    >
                      <I.download s={14} />
                      <span>{downloading ? "Pobieranie…" : "Pobierz plik"}</span>
                    </button>
                  </div>
                )}

                {preview.blobUrl &&
                  (isPdf(preview.item.name) ||
                    preview.item.mimeType === "application/pdf") && (
                    <iframe
                      src={preview.blobUrl}
                      className="quote-files-preview-iframe"
                      title={preview.item.name}
                    />
                  )}

                {preview.blobUrl &&
                  (isImage(preview.item.name) ||
                    preview.item.mimeType.startsWith("image/")) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={preview.blobUrl}
                      alt={preview.item.name}
                      style={{
                        maxWidth: "100%",
                        maxHeight: "100%",
                        objectFit: "contain",
                        padding: 16,
                      }}
                    />
                  )}
              </div>
            </>
          )}
        </section>
      </div>
    );
  }

  // ─── Layout boczny (np. w widoku zlecenia) ──────────────────────────────────
  return (
    <section className="quote-detail-section">
      <header className="quote-detail-section-head">
        <div className="quote-detail-section-title">
          <span className="quote-detail-section-icon">
            <I.paperclip s={14} />
          </span>
          <span>Pliki</span>
          {totalCount > 0 && (
            <span className="quote-files-count">{totalCount}</span>
          )}
        </div>
        <div className="quote-detail-section-action">
          <button
            type="button"
            className="quote-detail-files-refresh"
            onClick={() => void loadRoot()}
            disabled={rootLoading}
            title="Odśwież"
          >
            <I.refresh s={14} />
          </button>
        </div>
      </header>

      <div className="quote-detail-section-body">{treeContent}</div>

      {preview && (
        <>
          <div className="pdf-drawer-overlay" onClick={closePreview} />
          <div className="pdf-drawer">
            <div className="pdf-drawer-header">
              <span className="pdf-drawer-filename">{preview.item.name}</span>
              <button className="pdf-drawer-close" onClick={closePreview}>
                <I.x s={16} />
              </button>
            </div>
            <div className="pdf-drawer-body">
              {preview.loading && (
                <div className="pdf-drawer-state">Ładowanie podglądu…</div>
              )}
              {preview.error && (
                <div className="pdf-drawer-state pdf-drawer-error">
                  {preview.error}
                </div>
              )}
              {preview.blobUrl &&
                (isPdf(preview.item.name) ||
                  preview.item.mimeType === "application/pdf") && (
                  <iframe
                    src={preview.blobUrl}
                    className="pdf-drawer-iframe"
                    title={preview.item.name}
                  />
                )}
              {preview.blobUrl &&
                (isImage(preview.item.name) ||
                  preview.item.mimeType.startsWith("image/")) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={preview.blobUrl}
                    alt={preview.item.name}
                    className="quote-files-preview-img"
                  />
                )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
