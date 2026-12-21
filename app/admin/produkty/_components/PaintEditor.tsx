"use client";

import React, { useRef, useState, useEffect, useCallback } from "react";
import {
  Download,
  Pen,
  Check,
  Move,
  PlusCircle,
  Palette,
  Undo2,
  Redo2,
  Trash2,
  RotateCcw,
  Eye,
  Type,
  Ruler,
  CornerDownRight,
  Maximize2,
  Minimize2,
  Focus,
  ZoomIn,
  ZoomOut,
  Hand,
  Lock,
} from "lucide-react";

export interface ProfileNode {
  id: string;
  x: number;
  y: number;
  hemSide?: "above" | "below"; // Zaklepanie na krańcu końcowym + strona zaklepania
}

export interface SegmentCustomization {
  label?: string; // Np. "A", "B", "C"
  lengthMm?: number; // Dokładna wartość w mm, np. 70, 50, 15, 1.5
  showColorSide?: boolean; // Czy ta strona ma oznaczenie "KOLOR ▼"
  colorSideOrientation?: "above" | "below";
}

export interface AngleCustomization {
  overrideText?: string; // Np. "90°", "135°", "45°", "150°"
}

export interface PaintEditorCadData {
  nodes: ProfileNode[];
  segmentCustoms: Record<number, SegmentCustomization>;
  angleCustoms: Record<number, AngleCustomization>;
  scaleFactor: number;
  profileColor: string;
  showLegend: boolean;
}

interface PaintEditorProps {
  onApply: (file: File, cadData?: PaintEditorCadData) => void;
  initialData?: PaintEditorCadData | null;
  resetKey?: string | number;
  applyLabel?: string;
  exportFormat?: "webp" | "png";
  readOnly?: boolean;
  /** full = wszystko; dimensions = wymiary i kąty; color = strona koloru; plain = sam profil bez dodatków */
  viewMode?: "full" | "dimensions" | "color" | "plain";
  /** Uproszczony podgląd (bez paska narzędzi i stopki) — do aplikacji tabletowej */
  minimal?: boolean;
}

type Mode = "profile_add" | "profile_select" | "pan" | "profile_color" | "profile_hem" | "freehand";

// Obliczenie odległości punktu (px, py) do odcinka (x1, y1) - (x2, y2)
function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
}

// Wyznaczanie dociągnięcia do ortogonalnych kątów (0°, 45°, 90°, 135°, 180°...)
function snapToOrtho(start: { x: number; y: number }, current: { x: number; y: number }) {
  const dx = current.x - start.x;
  const dy = current.y - start.y;
  const angle = Math.atan2(dy, dx);
  const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  const distance = Math.hypot(dx, dy);
  return {
    x: start.x + distance * Math.cos(snappedAngle),
    y: start.y + distance * Math.sin(snappedAngle),
  };
}

// Domyślne litery wymiarowe dla kolejnych segmentów
const DEFAULT_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M"];

const TABLET_ZOOM_BTN_STYLE: React.CSSProperties = {
  width: 40,
  height: 40,
  borderRadius: 8,
  border: "1px solid #cbd5e1",
  background: "rgba(255,255,255,0.95)",
  color: "#0f172a",
  fontSize: 20,
  fontWeight: 700,
  cursor: "pointer",
  boxShadow: "0 2px 6px rgba(0,0,0,0.12)",
};

type HistorySnapshot = {
  nodes: ProfileNode[];
  segmentCustoms: Record<number, SegmentCustomization>;
  angleCustoms: Record<number, AngleCustomization>;
};

function cloneSnapshot(
  snapNodes: ProfileNode[],
  snapSegs: Record<number, SegmentCustomization>,
  snapAngles: Record<number, AngleCustomization>
): HistorySnapshot {
  return {
    nodes: JSON.parse(JSON.stringify(snapNodes)),
    segmentCustoms: JSON.parse(JSON.stringify(snapSegs)),
    angleCustoms: JSON.parse(JSON.stringify(snapAngles)),
  };
}

export function PaintEditor({
  onApply,
  initialData,
  resetKey,
  applyLabel,
  exportFormat = "webp",
  readOnly = false,
  viewMode = "full",
  minimal = false,
}: PaintEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Główne stany profilu CAD
  const [nodes, setNodes] = useState<ProfileNode[]>(() => initialData?.nodes ?? []);
  const [segmentCustoms, setSegmentCustoms] = useState<Record<number, SegmentCustomization>>(
    () => initialData?.segmentCustoms ?? {}
  );
  const [angleCustoms, setAngleCustoms] = useState<Record<number, AngleCustomization>>(
    () => initialData?.angleCustoms ?? {}
  );

  // Przelicznik skali (1 piksel = N mm, domyślnie 1.0)
  const [scaleFactor, setScaleFactor] = useState<number>(() => initialData?.scaleFactor ?? 1.0);

  // Tryby i narzędzia
  const [mode, setMode] = useState<Mode>(() =>
    initialData && initialData.nodes.length > 0 ? "profile_select" : "profile_add"
  );
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [showLegend, setShowLegend] = useState(() => initialData?.showLegend ?? true);
  const [profileColor, setProfileColor] = useState(() => initialData?.profileColor ?? "#dc2626"); // Czerwony kolor profilu

  // Rysowanie swobodne (Freehand)
  const [freehandColor] = useState("#000000");
  const [lineWidth] = useState(3);
  const freehandCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Kursor myszy na żywo (dla podglądu dociągania linii)
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);
  const [isShiftPressed, setIsShiftPressed] = useState(false);
  const [isDraggingNode, setIsDraggingNode] = useState(false);
  const hasNodeDraggedRef = useRef(false);
  const [isDraggingProfile, setIsDraggingProfile] = useState(false);
  const [dragProfileStart, setDragProfileStart] = useState<{ x: number; y: number } | null>(null);
  const [dragNodesSnapshot, setDragNodesSnapshot] = useState<ProfileNode[]>([]);
  const [hasProfileDragged, setHasProfileDragged] = useState(false);
  const [pendingSegmentClickIndex, setPendingSegmentClickIndex] = useState<number | null>(null);

  // Historia do Undo / Redo (ref jako źródło prawdy eliminuje stale closures przy szybkim Ctrl+Z)
  const historyRef = useRef<{ entries: HistorySnapshot[]; index: number }>({
    entries: [
      cloneSnapshot(
        initialData?.nodes ?? [],
        initialData?.segmentCustoms ?? {},
        initialData?.angleCustoms ?? {}
      ),
    ],
    index: 0,
  });
  const [historyMeta, setHistoryMeta] = useState({ index: 0, length: 1 });

  // Modal edycji wymiaru segmentu
  const [editingSegmentIndex, setEditingSegmentIndex] = useState<number | null>(null);
  const [editingLabelValue, setEditingLabelValue] = useState("");
  const [editingLengthMmValue, setEditingLengthMmValue] = useState("");

  // Modal edycji kąta gięcia
  const [editingAngleIndex, setEditingAngleIndex] = useState<number | null>(null);
  const [editingAngleValue, setEditingAngleValue] = useState("");

  // Tryb pełnoekranowy (Fullscreen)
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [resizeTick, setResizeTick] = useState(0);
  const hasSizedCanvasRef = useRef(false);
  const pinchRef = useRef<{ dist: number; zoom: number; wx: number; wy: number } | null>(null);
  const pendingAutoCenterRef = useRef(readOnly);
  // Węzły, które zostaną załadowane po zmianie pozycji — wyśrodkowanie dopiero, gdy trafią do stanu
  const expectedNodesRef = useRef<ProfileNode[] | null>(null);

  // Powiększenie i przesuwanie widoku CAD (Zoom & Pan)
  const [zoom, setZoom] = useState(1.0);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStartPos, setPanStartPos] = useState({ x: 0, y: 0 });
  const [panStartOffset, setPanStartOffset] = useState({ x: 0, y: 0 });
  const [isSpacePressed, setIsSpacePressed] = useState(false);

  // Podpowiedź "Przytrzymaj Ctrl, aby powiększyć"
  const [showCtrlZoomHint, setShowCtrlZoomHint] = useState(false);
  const ctrlHintTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Przeładowanie stanu CAD przy zmianie pozycji (resetKey)
  const lastResetKeyRef = useRef<string | number | undefined>(resetKey);
  useEffect(() => {
    if (resetKey === undefined || lastResetKeyRef.current === resetKey) return;
    lastResetKeyRef.current = resetKey;

    const nextNodes = initialData?.nodes ? initialData.nodes.map((n) => ({ ...n })) : [];
    const nextSegs = initialData?.segmentCustoms ? { ...initialData.segmentCustoms } : {};
    const nextAngles = initialData?.angleCustoms ? { ...initialData.angleCustoms } : {};

    if (readOnly) {
      expectedNodesRef.current = nextNodes;
      pendingAutoCenterRef.current = true;
    }
    setNodes(nextNodes);
    setSegmentCustoms(nextSegs);
    setAngleCustoms(nextAngles);
    setScaleFactor(initialData?.scaleFactor ?? 1.0);
    setProfileColor(initialData?.profileColor ?? "#dc2626");
    setShowLegend(initialData?.showLegend ?? true);
    setMode(nextNodes.length > 0 ? "profile_select" : "profile_add");
    setActiveNodeId(null);
    setZoom(1.0);
    setPanOffset({ x: 0, y: 0 });
    setEditingSegmentIndex(null);
    setEditingAngleIndex(null);
    const initialSnap = cloneSnapshot(nextNodes, nextSegs, nextAngles);
    historyRef.current = { entries: [initialSnap], index: 0 };
    setHistoryMeta({ index: 0, length: 1 });

    if (freehandCanvasRef.current) {
      const fhCtx = freehandCanvasRef.current.getContext("2d");
      fhCtx?.clearRect(0, 0, freehandCanvasRef.current.width, freehandCanvasRef.current.height);
    }
  }, [resetKey, initialData, readOnly]);

  // Kółko myszy ze scrollem dla zoomowania - WYŁĄCZNIE z przytrzymanym klawiszem Ctrl (lub Cmd na Macu)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheelNative = (e: WheelEvent) => {
      // Wymóg przytrzymania klawisza Ctrl (lub Cmd na Macu)
      if (!e.ctrlKey && !e.metaKey) {
        setShowCtrlZoomHint(true);
        if (ctrlHintTimeoutRef.current) clearTimeout(ctrlHintTimeoutRef.current);
        ctrlHintTimeoutRef.current = setTimeout(() => {
          setShowCtrlZoomHint(false);
        }, 1500);
        return;
      }

      e.preventDefault();
      setShowCtrlZoomHint(false);

      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      const wx = (sx - panOffset.x) / zoom;
      const wy = (sy - panOffset.y) / zoom;

      // Zoom in / out wokół pozycji kursora
      const zoomFactor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const newZoom = Math.min(5.0, Math.max(0.2, Math.round(zoom * zoomFactor * 100) / 100));

      const newPanX = Math.round(sx - wx * newZoom);
      const newPanY = Math.round(sy - wy * newZoom);

      setZoom(newZoom);
      setPanOffset({ x: newPanX, y: newPanY });
    };

    canvas.addEventListener("wheel", handleWheelNative, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", handleWheelNative);
      if (ctrlHintTimeoutRef.current) clearTimeout(ctrlHintTimeoutRef.current);
    };
  }, [zoom, panOffset]);

  const pushHistory = useCallback(
    (newNodes: ProfileNode[], newSegs = segmentCustoms, newAngles = angleCustoms) => {
      const state = cloneSnapshot(newNodes, newSegs, newAngles);
      const { entries, index } = historyRef.current;
      const current = entries[index];
      // Pomiń identyczny duplikat (np. kliknięcie węzła bez przesunięcia)
      if (current && JSON.stringify(current) === JSON.stringify(state)) {
        return;
      }
      const nextEntries = entries.slice(0, index + 1);
      nextEntries.push(state);
      const nextIndex = nextEntries.length - 1;
      historyRef.current = { entries: nextEntries, index: nextIndex };
      setHistoryMeta({ index: nextIndex, length: nextEntries.length });
    },
    [segmentCustoms, angleCustoms]
  );

  const undo = useCallback(() => {
    const { entries, index } = historyRef.current;
    if (index <= 0) return;
    const prevIndex = index - 1;
    const prev = entries[prevIndex];
    if (!prev) return;
    const restored = cloneSnapshot(prev.nodes, prev.segmentCustoms, prev.angleCustoms);
    historyRef.current = { entries, index: prevIndex };
    setHistoryMeta({ index: prevIndex, length: entries.length });
    setNodes(restored.nodes);
    setSegmentCustoms(restored.segmentCustoms);
    setAngleCustoms(restored.angleCustoms);
    setActiveNodeId((curr) =>
      curr && restored.nodes.some((n) => n.id === curr) ? curr : null
    );
  }, []);

  const redo = useCallback(() => {
    const { entries, index } = historyRef.current;
    if (index >= entries.length - 1) return;
    const nextIndex = index + 1;
    const next = entries[nextIndex];
    if (!next) return;
    const restored = cloneSnapshot(next.nodes, next.segmentCustoms, next.angleCustoms);
    historyRef.current = { entries, index: nextIndex };
    setHistoryMeta({ index: nextIndex, length: entries.length });
    setNodes(restored.nodes);
    setSegmentCustoms(restored.segmentCustoms);
    setAngleCustoms(restored.angleCustoms);
    setActiveNodeId((curr) =>
      curr && restored.nodes.some((n) => n.id === curr) ? curr : null
    );
  }, []);

  // Wyśrodkowanie rysunku na płótnie i optymalne dopasowanie widoku (z uwzględnieniem wymiarów, kątów i KOLOR)
  const centerDrawing = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) return;

    if (nodes.length === 0) {
      setZoom(1.0);
      setPanOffset({ x: 0, y: 0 });
      return;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    const includePoint = (px: number, py: number, pad = 0) => {
      if (px - pad < minX) minX = px - pad;
      if (px + pad > maxX) maxX = px + pad;
      if (py - pad < minY) minY = py - pad;
      if (py + pad > maxY) maxY = py + pad;
    };

    const showDimensionsLayer = viewMode === "full" || viewMode === "dimensions";
    const showColorLayer = viewMode === "full" || viewMode === "color";

    // 1. Wierzchołki + etykiety numerów punktów (1, 2, 3...)
    for (const n of nodes) {
      includePoint(n.x, n.y, 26);
    }

    // 2. Linie wymiarowe, etykiety wymiarów oraz oznaczenia KOLOR (tylko widoczne warstwy)
    for (let i = 0; i < nodes.length - 1; i++) {
      const p1 = nodes[i];
      const p2 = nodes[i + 1];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy);
      if (len < 2) continue;

      const nx = -dy / len;
      const ny = dx / len;
      const custom = segmentCustoms[i] || {};

      if (showDimensionsLayer) {
        const hasColorOnDimSide =
          showColorLayer &&
          Boolean(custom.showColorSide) &&
          (custom.colorSideOrientation ?? "above") === "above";
        const dimOffset = hasColorOnDimSide ? 50 : 34;

        // Końce linii pomocniczych i wymiarowej
        includePoint(p1.x + nx * (dimOffset + 8), p1.y + ny * (dimOffset + 8), 8);
        includePoint(p2.x + nx * (dimOffset + 8), p2.y + ny * (dimOffset + 8), 8);

        // Etykieta wymiaru (np. "B [ 105 mm ]") na środku linii wymiarowej
        const dimMidX = (p1.x + p2.x) / 2 + nx * dimOffset;
        const dimMidY = (p1.y + p2.y) / 2 + ny * dimOffset;
        includePoint(dimMidX, dimMidY, 26);
      }

      // Oznaczenie KOLOR po wybranej stronie
      if (showColorLayer && custom.showColorSide) {
        const sign = custom.colorSideOrientation === "below" ? -1 : 1;
        const cMidX = (p1.x + p2.x) / 2 + nx * (sign * 19);
        const cMidY = (p1.y + p2.y) / 2 + ny * (sign * 19);
        includePoint(cMidX, cMidY, 22);
      }
    }

    // 3. Łuki i etykiety kątów gięcia przy wierzchołkach wewnętrznych
    for (let i = 1; i < (showDimensionsLayer ? nodes.length - 1 : 0); i++) {
      const pPrev = nodes[i - 1];
      const pCurr = nodes[i];
      const pNext = nodes[i + 1];
      const a1 = Math.atan2(pPrev.y - pCurr.y, pPrev.x - pCurr.x);
      const a2 = Math.atan2(pNext.y - pCurr.y, pNext.x - pCurr.x);
      let diff = a2 - a1;
      while (diff < -Math.PI) diff += Math.PI * 2;
      while (diff > Math.PI) diff -= Math.PI * 2;
      const startAngle = diff < 0 ? a2 : a1;
      const endAngle = diff < 0 ? a1 : a2;
      const midAngle = startAngle + (endAngle - startAngle) / 2;
      includePoint(pCurr.x + Math.cos(midAngle) * 39, pCurr.y + Math.sin(midAngle) * 39, 22);
    }

    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const width = Math.max(maxX - minX, 1);
    const height = Math.max(maxY - minY, 1);

    const screenMargin = 24;
    const availW = Math.max(canvas.width - screenMargin * 2, 40);
    const availH = Math.max(canvas.height - screenMargin * 2, 40);
    const rawZoom = Math.min(availW / width, availH / height);
    const maxFitZoom = minimal ? 3.5 : 2.0;
    const fitZoom = Math.min(maxFitZoom, Math.max(0.2, Math.floor(rawZoom * 20) / 20));

    setZoom(fitZoom);
    setPanOffset({
      x: Math.round(canvas.width / 2 - cx * fitZoom),
      y: Math.round(canvas.height / 2 - cy * fitZoom),
    });
  }, [nodes, segmentCustoms, viewMode, minimal]);

  // Automatyczne wyśrodkowanie w trybie podglądu (readOnly) — po zmierzeniu realnego rozmiaru płótna
  useEffect(() => {
    if (readOnly) {
      pendingAutoCenterRef.current = true;
    }
  }, [readOnly, resetKey]);

  useEffect(() => {
    if (!readOnly || nodes.length === 0) return;
    if (!hasSizedCanvasRef.current || !pendingAutoCenterRef.current) return;
    if (expectedNodesRef.current && nodes !== expectedNodesRef.current) return;
    expectedNodesRef.current = null;
    pendingAutoCenterRef.current = false;
    centerDrawing();
  }, [readOnly, resetKey, resizeTick, centerDrawing, nodes]);

  // Obsługa klawiszy (Shift, Space, Escape, Ctrl+Z)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (readOnly) {
        if (e.key === "Escape" && isFullscreen) {
          setIsFullscreen(false);
        }
        return;
      }
      if (e.key === "Shift") setIsShiftPressed(true);
      if (e.code === "Space" && !["INPUT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName)) {
        e.preventDefault();
        setIsSpacePressed(true);
      }
      if (e.key === "Escape") {
        if (editingSegmentIndex !== null) {
          setEditingSegmentIndex(null);
        } else if (editingAngleIndex !== null) {
          setEditingAngleIndex(null);
        } else if (isFullscreen) {
          setIsFullscreen(false);
        } else {
          setActiveNodeId(null);
          if (mode === "profile_add" && nodes.length > 0) {
            setMode("profile_select");
          }
        }
      }
      const targetEl = e.target as HTMLElement | null;
      const isEditableTarget =
        Boolean(targetEl) &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(targetEl!.tagName) ||
          targetEl!.isContentEditable);

      if (!isEditableTarget && (e.ctrlKey || e.metaKey)) {
        if (e.code === "KeyZ" || e.key.toLowerCase() === "z") {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
        } else if (e.code === "KeyY" || e.key.toLowerCase() === "y") {
          e.preventDefault();
          redo();
        }
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift") setIsShiftPressed(false);
      if (e.code === "Space") {
        setIsSpacePressed(false);
        setIsPanning(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [readOnly, nodes, mode, editingSegmentIndex, editingAngleIndex, isFullscreen, undo, redo]);

  // Inicjalizacja pomocniczego canvas dla wolnego rysowania oraz ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    if (!freehandCanvasRef.current) {
      freehandCanvasRef.current = document.createElement("canvas");
      freehandCanvasRef.current.width = canvas.width || 300;
      freehandCanvasRef.current.height = canvas.height || 150;
    }

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width <= 0 || height <= 0) continue;
          const w = Math.round(width);
          const h = Math.round(height);
          if (w <= 0 || h <= 0) continue;
          if (canvas.width !== w || canvas.height !== h) {
            const fhCanvas = freehandCanvasRef.current;
            let existingData: ImageData | null = null;
            if (fhCanvas && fhCanvas.width > 0 && fhCanvas.height > 0) {
              const fhCtx = fhCanvas.getContext("2d");
              if (fhCtx) existingData = fhCtx.getImageData(0, 0, fhCanvas.width, fhCanvas.height);
            }

            canvas.width = w;
            canvas.height = h;
            if (fhCanvas) {
              fhCanvas.width = w;
              fhCanvas.height = h;
            if (existingData) {
              const fhCtx = fhCanvas.getContext("2d");
              fhCtx?.putImageData(existingData, 0, 0);
            }
          }
          hasSizedCanvasRef.current = true;
          setResizeTick((t) => t + 1);
        }
      }
    });

    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, []);

  // RENDEROWANIE GŁÓWNEGO EDYTORA NA CANVAS
  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Clear background (Czysta biała kartka papieru technicznego)
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    // Aplikuj transformację widoku CAD (Zoom & Pan)
    ctx.translate(panOffset.x, panOffset.y);
    ctx.scale(zoom, zoom);

    // Rysowanie dynamicznej siatki milimetrowej w przestrzeni CAD
    const minWorldX = -panOffset.x / zoom;
    const maxWorldX = (canvas.width - panOffset.x) / zoom;
    const minWorldY = -panOffset.y / zoom;
    const maxWorldY = (canvas.height - panOffset.y) / zoom;

    ctx.strokeStyle = "#f1f5f9";
    ctx.lineWidth = 1 / zoom;
    const gridSize = 20;
    const startGridX = Math.floor(minWorldX / gridSize) * gridSize;
    const endGridX = Math.ceil(maxWorldX / gridSize) * gridSize;
    const startGridY = Math.floor(minWorldY / gridSize) * gridSize;
    const endGridY = Math.ceil(maxWorldY / gridSize) * gridSize;

    for (let x = startGridX; x <= endGridX; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, startGridY);
      ctx.lineTo(x, endGridY);
      ctx.stroke();
    }
    for (let y = startGridY; y <= endGridY; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(startGridX, y);
      ctx.lineTo(endGridX, y);
      ctx.stroke();
    }

    // 1. Rysowanie wyrenderowanego layeru freehand
    if (
      freehandCanvasRef.current &&
      freehandCanvasRef.current.width > 0 &&
      freehandCanvasRef.current.height > 0
    ) {
      ctx.drawImage(freehandCanvasRef.current, 0, 0);
    }

    // Jeśli brak wierzchołków, wyrenderuj napis zachęcający
    if (nodes.length === 0) {
      ctx.restore();
      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 14px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        "Kliknij na płótnie, aby rozpocząć rysowanie profilu (obróbki blacharskiej)",
        canvas.width / 2,
        canvas.height / 2
      );
      return;
    }

    // Pomocnicza lista wszystkich punktów (łącznie z rubberband cursor w trybie add)
    const effectiveNodes = [...nodes];
    if (mode === "profile_add" && mousePos && nodes.length > 0) {
      let nextPos = mousePos;
      if (isShiftPressed) {
        nextPos = snapToOrtho(nodes[nodes.length - 1], mousePos);
      }
      effectiveNodes.push({ id: "preview", x: nextPos.x, y: nextPos.y });
    }

    // 2. RYSOWANIE LINII OBSZARU "KOLOR" DLA SEGMENTÓW + PODGLĄD NA ŻYWO W TRYBIE STRONA KOLORU
    const drawColorSideIndicator = (
      p1: ProfileNode,
      p2: ProfileNode,
      orientation: "above" | "below",
      isPreview: boolean
    ) => {
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy);
      if (len < 2) return;

      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const sign = orientation === "below" ? -1 : 1;
      const cOffset = sign * 7;

      ctx.save();
      if (isPreview) {
        ctx.globalAlpha = 0.45;
      }

      // Równoległa linia powłoki lakierowanej
      ctx.beginPath();
      ctx.moveTo(p1.x + nx * cOffset, p1.y + ny * cOffset);
      ctx.lineTo(p2.x + nx * cOffset, p2.y + ny * cOffset);
      ctx.strokeStyle = "#e11d48";
      ctx.lineWidth = isPreview ? 2.5 : 3;
      ctx.setLineDash(isPreview ? [5, 4] : [8, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Obrócona etykieta "KOLOR" ze strzałką skierowaną do blachy (zawsze czytelna)
      const labelDist = sign * 19;
      const mx = (p1.x + p2.x) / 2 + nx * labelDist;
      const my = (p1.y + p2.y) / 2 + ny * labelDist;

      let angle = Math.atan2(dy, dx);
      let flipped = false;
      if (angle > Math.PI / 2 || angle < -Math.PI / 2) {
        angle += Math.PI;
        flipped = true;
      }
      const arrowPointsUp = (sign > 0 && !flipped) || (sign < 0 && flipped);
      const labelText = arrowPointsUp ? "▲ KOLOR" : "▼ KOLOR";

      ctx.translate(mx, my);
      ctx.rotate(angle);
      ctx.fillStyle = "#e11d48";
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText, 0, 0);
      ctx.restore();
    };

    const showDimensionsLayer = viewMode === "full" || viewMode === "dimensions";
    const showColorLayer = viewMode === "full" || viewMode === "color";

    for (let i = 0; i < nodes.length - 1; i++) {
      const p1 = nodes[i];
      const p2 = nodes[i + 1];
      const custom = segmentCustoms[i] || {};
      if (custom.showColorSide && showColorLayer) {
        drawColorSideIndicator(p1, p2, custom.colorSideOrientation ?? "above", false);
      }
    }

    // Podgląd na żywo strony koloru pod kursorem (w trybie profile_color)
    if (!readOnly && mode === "profile_color" && mousePos && nodes.length > 1) {
      let bestIdx = -1;
      let bestDist = 32 / zoom;
      let bestOrientation: "above" | "below" = "above";

      for (let i = 0; i < nodes.length - 1; i++) {
        const p1 = nodes[i];
        const p2 = nodes[i + 1];
        const d = distToSegment(mousePos.x, mousePos.y, p1.x, p1.y, p2.x, p2.y);
        if (d < bestDist) {
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const len = Math.hypot(dx, dy);
          if (len < 2) continue;
          const nx = -dy / len;
          const ny = dx / len;
          const signedDist = (mousePos.x - p1.x) * nx + (mousePos.y - p1.y) * ny;
          bestDist = d;
          bestIdx = i;
          bestOrientation = signedDist < 0 ? "below" : "above";
        }
      }

      if (bestIdx !== -1) {
        const cur = segmentCustoms[bestIdx];
        const alreadySame =
          cur?.showColorSide && (cur.colorSideOrientation ?? "above") === bestOrientation;
        if (!alreadySame) {
          drawColorSideIndicator(nodes[bestIdx], nodes[bestIdx + 1], bestOrientation, true);
        }
      }
    }

    // Helper do rysowania "Zaklepania" na krańcach końcowych (pierwszy i ostatni punkt)
    const drawEndHemIndicator = (
      endNode: ProfileNode,
      adjNode: ProfileNode,
      side: "above" | "below",
      isPreview: boolean
    ) => {
      const dx = adjNode.x - endNode.x;
      const dy = adjNode.y - endNode.y;
      const len = Math.hypot(dx, dy);
      if (len < 2) return;

      const ux = dx / len;
      const uy = dy / len;
      const nx = -dy / len;
      const ny = dx / len;
      const sign = side === "below" ? -1 : 1;
      const sx = nx * sign;
      const sy = ny * sign;

      const gap = 7;
      const hemLen = 18;
      const curveOut = 5;

      const pTurnX = endNode.x + sx * gap;
      const pTurnY = endNode.y + sy * gap;
      const pTipX = pTurnX + ux * hemLen;
      const pTipY = pTurnY + uy * hemLen;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(endNode.x, endNode.y);
      ctx.bezierCurveTo(
        endNode.x - ux * curveOut,
        endNode.y - uy * curveOut,
        pTurnX - ux * curveOut,
        pTurnY - uy * curveOut,
        pTurnX,
        pTurnY
      );
      ctx.lineTo(pTipX, pTipY);
      ctx.strokeStyle = isPreview ? "rgba(220, 38, 38, 0.55)" : profileColor;
      ctx.lineWidth = isPreview ? 2.5 : 3.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (isPreview) {
        ctx.setLineDash([4, 3]);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Etykieta "ZAKL." odsunięta od numeru wierzchołka
      const labelX = pTipX + ux * 6 + sx * 10;
      const labelY = pTipY + uy * 6 + sy * 10;
      ctx.font = "bold 9px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
      ctx.strokeText("ZAKL.", labelX, labelY);
      ctx.fillStyle = isPreview ? "rgba(185, 28, 28, 0.75)" : "#b91c1c";
      ctx.fillText("ZAKL.", labelX, labelY);
      ctx.restore();
    };

    if (nodes.length >= 2) {
      const startNode = nodes[0];
      const endNode = nodes[nodes.length - 1];
      if (startNode.hemSide) {
        drawEndHemIndicator(startNode, nodes[1], startNode.hemSide, false);
      }
      if (endNode.hemSide) {
        drawEndHemIndicator(endNode, nodes[nodes.length - 2], endNode.hemSide, false);
      }
    }

    // Podgląd na żywo "Zaklepania" pod kursorem (w trybie profile_hem)
    if (!readOnly && mode === "profile_hem" && mousePos && nodes.length >= 2) {
      const endpoints: Array<{ end: ProfileNode; adj: ProfileNode }> = [
        { end: nodes[0], adj: nodes[1] },
        { end: nodes[nodes.length - 1], adj: nodes[nodes.length - 2] },
      ];
      let bestEndpoint: { end: ProfileNode; adj: ProfileNode } | null = null;
      let bestDist = 38 / zoom;
      let bestSide: "above" | "below" = "above";

      for (const ep of endpoints) {
        const d = Math.hypot(mousePos.x - ep.end.x, mousePos.y - ep.end.y);
        if (d < bestDist) {
          const dx = ep.adj.x - ep.end.x;
          const dy = ep.adj.y - ep.end.y;
          const len = Math.hypot(dx, dy);
          if (len < 2) continue;
          const nx = -dy / len;
          const ny = dx / len;
          const signedDist = (mousePos.x - ep.end.x) * nx + (mousePos.y - ep.end.y) * ny;
          bestDist = d;
          bestEndpoint = ep;
          bestSide = signedDist < 0 ? "below" : "above";
        }
      }

      if (bestEndpoint && bestEndpoint.end.hemSide !== bestSide) {
        drawEndHemIndicator(bestEndpoint.end, bestEndpoint.adj, bestSide, true);
      }
    }

    // 3. RYSOWANIE GŁÓWNEGO PROFILU (Czerwona gruba linia gięcia)
    ctx.beginPath();
    ctx.moveTo(effectiveNodes[0].x, effectiveNodes[0].y);
    for (let i = 1; i < effectiveNodes.length; i++) {
      ctx.lineTo(effectiveNodes[i].x, effectiveNodes[i].y);
    }
    ctx.strokeStyle = profileColor;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();

    // Rysowanie podglądu ostaniej linii przerywanej w trybie dodawania
    if (!readOnly && mode === "profile_add" && effectiveNodes.length > nodes.length) {
      const pPrev = nodes[nodes.length - 1];
      const pNext = effectiveNodes[effectiveNodes.length - 1];
      ctx.beginPath();
      ctx.moveTo(pPrev.x, pPrev.y);
      ctx.lineTo(pNext.x, pNext.y);
      ctx.strokeStyle = "#3b82f6";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 4. RYSOWANIE LINII WYMIAROWYCH ORAZ ETYKIET SEGMENTÓW (A, B, C... Z DŁUGOŚCIĄ W MM)
    const calculatedSegmentLengths: number[] = [];

    for (let i = 0; i < nodes.length - 1; i++) {
      const p1 = nodes[i];
      const p2 = nodes[i + 1];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const pxLen = Math.hypot(dx, dy);

      if (pxLen < 2) {
        calculatedSegmentLengths.push(0);
        continue;
      }

      // Wyznaczenie wartości w mm
      const custom = segmentCustoms[i] || {};
      const calculatedMm = Math.round(pxLen * scaleFactor);
      const finalMm = custom.lengthMm !== undefined ? custom.lengthMm : calculatedMm;
      calculatedSegmentLengths.push(finalMm);
      if (!showDimensionsLayer) continue;

      const ux = dx / pxLen;
      const uy = dy / pxLen;
      const nx = -uy;
      const ny = ux;

      const hasColorOnDimSide =
        showColorLayer &&
        Boolean(custom.showColorSide) &&
        (custom.colorSideOrientation ?? "above") === "above";
      const offset = hasColorOnDimSide ? 50 : 34; // Odstęp linii wymiarowej (odsuń, gdy po tej samej stronie jest KOLOR)
      const dimP1 = { x: p1.x + nx * offset, y: p1.y + ny * offset };
      const dimP2 = { x: p2.x + nx * offset, y: p2.y + ny * offset };

      // Linie pomocnicze ograniczające (extension lines)
      ctx.beginPath();
      ctx.moveTo(p1.x + nx * 4, p1.y + ny * 4);
      ctx.lineTo(p1.x + nx * (offset + 6), p1.y + ny * (offset + 6));
      ctx.moveTo(p2.x + nx * 4, p2.y + ny * 4);
      ctx.lineTo(p2.x + nx * (offset + 6), p2.y + ny * (offset + 6));
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 1;
      ctx.stroke();

      // Glówna linia wymiarowa ze strzałkami
      ctx.beginPath();
      ctx.moveTo(dimP1.x, dimP1.y);
      ctx.lineTo(dimP2.x, dimP2.y);
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Rysowanie strzałek na końcach linii wymiarowej
      const arrowSize = 6;
      const drawArrowHead = (fromX: number, fromY: number, dirX: number, dirY: number) => {
        ctx.beginPath();
        ctx.moveTo(fromX, fromY);
        ctx.lineTo(
          fromX - dirX * arrowSize + dirY * (arrowSize / 2),
          fromY - dirY * arrowSize - dirX * (arrowSize / 2)
        );
        ctx.lineTo(
          fromX - dirX * arrowSize - dirY * (arrowSize / 2),
          fromY - dirY * arrowSize + dirX * (arrowSize / 2)
        );
        ctx.closePath();
        ctx.fillStyle = "#0f172a";
        ctx.fill();
      };
      drawArrowHead(dimP1.x, dimP1.y, ux, uy);
      drawArrowHead(dimP2.x, dimP2.y, -ux, -uy);

      // Nazwa i wartość wymiaru (np. "A [ 70 mm ]")
      const labelName = custom.label || DEFAULT_LABELS[i] || `L${i + 1}`;
      const labelText = `${labelName} [ ${finalMm} mm ]`;
      const midX = (dimP1.x + dimP2.x) / 2;
      const midY = (dimP1.y + dimP2.y) / 2;

      ctx.save();
      ctx.translate(midX, midY);

      // Orientacja tekstu (zawsze czytelny od lewej do prawej / od dołu do góry)
      let textAngle = Math.atan2(dy, dx);
      if (textAngle > Math.PI / 2 || textAngle < -Math.PI / 2) {
        textAngle += Math.PI;
      }
      ctx.rotate(textAngle);

      // Tło dla etykiety
      ctx.font = "bold 12px sans-serif";
      const metrics = ctx.measureText(labelText);
      const bgW = metrics.width + 12;
      const bgH = 18;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-bgW / 2, -bgH / 2, bgW, bgH);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.strokeRect(-bgW / 2, -bgH / 2, bgW, bgH);

      // Tekst wymiaru
      ctx.fillStyle = "#0f172a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText, 0, 0);
      ctx.restore();
    }

    // 5. RYSOWANIE KĄTÓW GIĘCIA W STOPNIACH NA WSZYSTKICH WIERZCHOŁKACH GIĘCIA
    for (let i = 1; i < (showDimensionsLayer ? nodes.length - 1 : 0); i++) {
      const pPrev = nodes[i - 1];
      const pCurr = nodes[i];
      const pNext = nodes[i + 1];

      const v1 = { x: pPrev.x - pCurr.x, y: pPrev.y - pCurr.y };
      const v2 = { x: pNext.x - pCurr.x, y: pNext.y - pCurr.y };

      const len1 = Math.hypot(v1.x, v1.y);
      const len2 = Math.hypot(v2.x, v2.y);
      if (len1 === 0 || len2 === 0) continue;

      const a1 = Math.atan2(v1.y, v1.x);
      const a2 = Math.atan2(v2.y, v2.x);

      // Obliczanie kąta gięcia w stopniach
      let diff = a2 - a1;
      while (diff < -Math.PI) diff += Math.PI * 2;
      while (diff > Math.PI) diff -= Math.PI * 2;
      const angleRad = Math.abs(diff);
      const angleDeg = Math.round((angleRad * 180) / Math.PI);

      const customAngleText = angleCustoms[i]?.overrideText || `${angleDeg}°`;

      // Łuk wymiarowy
      const radius = 24;
      let startAngle = a1;
      let endAngle = a2;
      if (diff < 0) {
        startAngle = a2;
        endAngle = a1;
      }

      ctx.beginPath();
      ctx.arc(pCurr.x, pCurr.y, radius, startAngle, endAngle, false);
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Wektor środkowy kąta do umieszczenia napisu stopni
      const midAngle = startAngle + (endAngle - startAngle) / 2;
      const labelDist = radius + 15;
      const lx = pCurr.x + Math.cos(midAngle) * labelDist;
      const ly = pCurr.y + Math.sin(midAngle) * labelDist;

      // Badżet / Napis kąta
      ctx.save();
      ctx.font = "bold 11px sans-serif";
      const angleMetrics = ctx.measureText(customAngleText);
      const abgW = angleMetrics.width + 8;
      const abgH = 16;

      ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
      ctx.fillRect(lx - abgW / 2, ly - abgH / 2, abgW, abgH);
      ctx.strokeStyle = "#93c5fd";
      ctx.lineWidth = 1;
      ctx.strokeRect(lx - abgW / 2, ly - abgH / 2, abgW, abgH);

      ctx.fillStyle = "#1d4ed8";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(customAngleText, lx, ly);
      ctx.restore();
    }

    // 6. RYSOWANIE WIERZCHOŁKÓW (PUNKTÓW GIĘCIA)
    nodes.forEach((node, idx) => {
      const isSelected = node.id === activeNodeId;
      ctx.beginPath();
      ctx.arc(node.x, node.y, isSelected ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? "#ef4444" : "#2563eb";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Numer wierzchołka
      ctx.fillStyle = "#475569";
      ctx.font = "600 10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${idx + 1}`, node.x, node.y - 10);
    });

    // Przywrócenie stanu kontekstu po transformacji CAD (zoom & pan) przed rysowaniem nakładki legendy
    ctx.restore();

    // 7. TABELA LEGENDY SPECIFIKACJI ORAZ SUMY ROZWINIĘCIA BLACHY (W MM)
    if (showLegend && !minimal && showDimensionsLayer && nodes.length > 1) {
      const padding = 12;
      const boxWidth = 205;
      const lineHeight = 20;
      const segCount = nodes.length - 1;

      // Liczenie sumy rozwinięcia blachy (w mm)
      let totalMm = 0;
      for (let i = 0; i < segCount; i++) {
        totalMm += calculatedSegmentLengths[i] || 0;
      }

      const boxHeight = 28 + segCount * lineHeight + 30;
      const boxX = canvas.width - boxWidth - 16;
      const boxY = canvas.height - boxHeight - 16;

      ctx.save();
      // Tło tabelki legendarnej
      ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxWidth, boxHeight, 8);
      ctx.fill();
      ctx.stroke();

      // Nagłówek Legendy
      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("ROZWINIĘCIE PROFILU (MM)", boxX + padding, boxY + 18);

      // Wiersze poszczególnych wymiarów
      for (let i = 0; i < segCount; i++) {
        const labelName = segmentCustoms[i]?.label || DEFAULT_LABELS[i] || `L${i + 1}`;
        const valMm = calculatedSegmentLengths[i] || 0;
        const hasColor = segmentCustoms[i]?.showColorSide && showColorLayer;

        const rowY = boxY + 36 + i * lineHeight;
        
        ctx.fillStyle = "#334155";
        ctx.font = "bold 11px sans-serif";
        ctx.fillText(`${labelName}:`, boxX + padding, rowY);

        ctx.fillStyle = "#0f172a";
        ctx.font = "600 11px monospace";
        ctx.fillText(`${valMm} mm`, boxX + padding + 30, rowY);

        if (hasColor) {
          ctx.fillStyle = "#e11d48";
          ctx.font = "bold 10px sans-serif";
          ctx.fillText("🎨 KOLOR", boxX + padding + 125, rowY);
        }
      }

      // Linia podsumowania (Suma rozwinięcia)
      const totalY = boxY + 36 + segCount * lineHeight + 8;
      ctx.beginPath();
      ctx.moveTo(boxX + padding, totalY - 14);
      ctx.lineTo(boxX + boxWidth - padding, totalY - 14);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = "#dc2626";
      ctx.font = "bold 11px sans-serif";
      ctx.fillText("SUMA ROZWINIĘCIA:", boxX + padding, totalY);
      ctx.font = "bold 12px monospace";
      ctx.fillText(`${totalMm} mm`, boxX + padding + 125, totalY);

      ctx.restore();
    }
  }, [
    nodes,
    segmentCustoms,
    angleCustoms,
    scaleFactor,
    mode,
    mousePos,
    isShiftPressed,
    activeNodeId,
    showLegend,
    profileColor,
    zoom,
    panOffset,
    readOnly,
    viewMode,
    minimal,
  ]);

  // Ponowne przeliczenie i wyrenderowanie przy każdej zmianie stanu
  useEffect(() => {
    renderCanvas();
  }, [renderCanvas]);

  // MYSZKA: KLIKNIĘCIE NA PŁÓTNIE (MOUSEDOWN)
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;

    // Przesuwanie widoku (Pan) — w trybie readOnly każde przeciągnięcie przesuwa podgląd
    if (readOnly) {
      setIsPanning(true);
      setPanStartPos({ x: e.clientX, y: e.clientY });
      setPanStartOffset(panOffset);
      return;
    }
    if (mode === "pan" || e.button === 1 || (isSpacePressed && e.button === 0)) {
      setIsPanning(true);
      setPanStartPos({ x: e.clientX, y: e.clientY });
      setPanStartOffset(panOffset);
      return;
    }

    // Przeliczenie na współrzędne CAD w świecie
    const x = (screenX - panOffset.x) / zoom;
    const y = (screenY - panOffset.y) / zoom;

    if (mode === "freehand") {
      const fhCtx = freehandCanvasRef.current?.getContext("2d");
      if (fhCtx) {
        fhCtx.beginPath();
        fhCtx.moveTo(x, y);
      }
      setIsDraggingNode(true);
      return;
    }

    // 1. Sprawdź czy kliknięto w istniejący wierzchołek (tolerancja w pikselach ekranu)
    const clickedNodeIndex = nodes.findIndex((n) => {
      const sx = n.x * zoom + panOffset.x;
      const sy = n.y * zoom + panOffset.y;
      return Math.hypot(sx - screenX, sy - screenY) <= 14;
    });

    if (mode === "profile_color") {
      // Znajdź najbliższy odcinek (działa na całej długości linii, nie tylko na środku)
      let bestIdx = -1;
      let bestDist = 32 / zoom;
      let bestSignedDist = 0;

      for (let i = 0; i < nodes.length - 1; i++) {
        const p1 = nodes[i];
        const p2 = nodes[i + 1];
        const d = distToSegment(x, y, p1.x, p1.y, p2.x, p2.y);
        if (d < bestDist) {
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const len = Math.hypot(dx, dy);
          if (len < 2) continue;
          const nx = -dy / len;
          const ny = dx / len;
          bestDist = d;
          bestIdx = i;
          bestSignedDist = (x - p1.x) * nx + (y - p1.y) * ny;
        }
      }

      if (bestIdx !== -1) {
        const updated = { ...segmentCustoms };
        const cur = updated[bestIdx] || {};
        const curOrientation = cur.colorSideOrientation ?? "above";
        const onAxis = Math.abs(bestSignedDist) <= 4 / zoom;

        if (onAxis) {
          // Kliknięcie dokładnie na linii przełącza cyklicznie: brak -> strona 1 -> strona 2 -> brak
          if (!cur.showColorSide) {
            updated[bestIdx] = { ...cur, showColorSide: true, colorSideOrientation: "above" };
          } else if (curOrientation === "above") {
            updated[bestIdx] = { ...cur, showColorSide: true, colorSideOrientation: "below" };
          } else {
            updated[bestIdx] = { ...cur, showColorSide: false };
          }
        } else {
          // Kliknięcie po konkretnej stronie (zewnętrznej lub wewnętrznej) ustawia tę stronę lub wyłącza, jeśli już była aktywna
          const clickedOrientation: "above" | "below" = bestSignedDist < 0 ? "below" : "above";
          if (cur.showColorSide && curOrientation === clickedOrientation) {
            updated[bestIdx] = { ...cur, showColorSide: false };
          } else {
            updated[bestIdx] = {
              ...cur,
              showColorSide: true,
              colorSideOrientation: clickedOrientation,
            };
          }
        }

        setSegmentCustoms(updated);
        pushHistory(nodes, updated);
      }
      return;
    }

    if (mode === "profile_hem" && nodes.length >= 2) {
      const endpointIndices = [0, nodes.length - 1];
      let bestEndIdx = -1;
      let bestDist = 38 / zoom;
      let bestSignedDist = 0;

      for (const endIdx of endpointIndices) {
        const endNode = nodes[endIdx];
        const adjNode = nodes[endIdx === 0 ? 1 : nodes.length - 2];
        const d = Math.hypot(x - endNode.x, y - endNode.y);
        if (d < bestDist) {
          const dx = adjNode.x - endNode.x;
          const dy = adjNode.y - endNode.y;
          const len = Math.hypot(dx, dy);
          if (len < 2) continue;
          const nx = -dy / len;
          const ny = dx / len;
          bestDist = d;
          bestEndIdx = endIdx;
          bestSignedDist = (x - endNode.x) * nx + (y - endNode.y) * ny;
        }
      }

      if (bestEndIdx !== -1) {
        const curSide = nodes[bestEndIdx].hemSide;
        const onAxis = Math.abs(bestSignedDist) <= 4 / zoom;
        let nextSide: "above" | "below" | undefined;

        if (onAxis) {
          if (!curSide) nextSide = "above";
          else if (curSide === "above") nextSide = "below";
          else nextSide = undefined;
        } else {
          const clickedSide: "above" | "below" = bestSignedDist < 0 ? "below" : "above";
          nextSide = curSide === clickedSide ? undefined : clickedSide;
        }

        const updatedNodes = nodes.map((n, idx) =>
          idx === bestEndIdx ? { ...n, hemSide: nextSide } : n
        );
        setNodes(updatedNodes);
        pushHistory(updatedNodes);
      }
      return;
    }

    if (clickedNodeIndex !== -1) {
      setActiveNodeId(nodes[clickedNodeIndex].id);
      setIsDraggingNode(true);
      hasNodeDraggedRef.current = false;
      if (mode === "profile_add") {
        setMode("profile_select");
      }
      return;
    }

    // 2. Sprawdź czy kliknięto w badżet kąta gięcia lub łuk kąta, aby go edytować
    for (let i = 1; i < nodes.length - 1; i++) {
      const pPrev = nodes[i - 1];
      const pCurr = nodes[i];
      const pNext = nodes[i + 1];
      const a1 = Math.atan2(pPrev.y - pCurr.y, pPrev.x - pCurr.x);
      const a2 = Math.atan2(pNext.y - pCurr.y, pNext.x - pCurr.x);
      let diff = a2 - a1;
      while (diff < -Math.PI) diff += Math.PI * 2;
      while (diff > Math.PI) diff -= Math.PI * 2;
      const startAngle = diff < 0 ? a2 : a1;
      const endAngle = diff < 0 ? a1 : a2;
      const midAngle = startAngle + (endAngle - startAngle) / 2;
      const lx = pCurr.x + Math.cos(midAngle) * 39;
      const ly = pCurr.y + Math.sin(midAngle) * 39;

      const badgeScreenX = lx * zoom + panOffset.x;
      const badgeScreenY = ly * zoom + panOffset.y;
      const distBadge = Math.hypot(badgeScreenX - screenX, badgeScreenY - screenY);

      const vertexScreenX = pCurr.x * zoom + panOffset.x;
      const vertexScreenY = pCurr.y * zoom + panOffset.y;
      const distVertex = Math.hypot(vertexScreenX - screenX, vertexScreenY - screenY);
      const isNearArc = distVertex >= 12 * zoom && distVertex <= 36 * zoom;

      if (distBadge <= 26 || isNearArc) {
        const angleDeg = Math.round((Math.abs(diff) * 180) / Math.PI);
        setEditingAngleIndex(i);
        setEditingAngleValue(angleCustoms[i]?.overrideText || `${angleDeg}°`);
        return;
      }
    }

    // 3. Sprawdź czy kliknięto na etykietę wymiaru, linię wymiarową lub odcinek
    for (let i = 0; i < nodes.length - 1; i++) {
      const p1 = nodes[i];
      const p2 = nodes[i + 1];
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const pxLen = Math.hypot(dx, dy);
      if (pxLen < 1) continue;

      const ux = dx / pxLen;
      const uy = dy / pxLen;
      const nx = -uy;
      const ny = ux;

      const segCustom = segmentCustoms[i] || {};
      const hasColorOnDimSide =
        Boolean(segCustom.showColorSide) && (segCustom.colorSideOrientation ?? "above") === "above";
      const offset = hasColorOnDimSide ? 50 : 34; // Odstęp linii wymiarowej
      const dimP1 = { x: p1.x + nx * offset, y: p1.y + ny * offset };
      const dimP2 = { x: p2.x + nx * offset, y: p2.y + ny * offset };
      const dimMidX = (dimP1.x + dimP2.x) / 2;
      const dimMidY = (dimP1.y + dimP2.y) / 2;
      const segMidX = (p1.x + p2.x) / 2;
      const segMidY = (p1.y + p2.y) / 2;

      // Badżet wymiaru A [ 70 mm ] w przestrzeni ekranu
      const dimScreenX = dimMidX * zoom + panOffset.x;
      const dimScreenY = dimMidY * zoom + panOffset.y;
      const hitDimBadge = Math.hypot(dimScreenX - screenX, dimScreenY - screenY) <= 30;

      // Linia pomocnicza / wymiarowa
      const hitDimLine = distToSegment(x, y, dimP1.x, dimP1.y, dimP2.x, dimP2.y) <= 14 / zoom;

      // Środek odcinka w przestrzeni ekranu
      const segMidScreenX = segMidX * zoom + panOffset.x;
      const segMidScreenY = segMidY * zoom + panOffset.y;
      const hitSegMid = Math.hypot(segMidScreenX - screenX, segMidScreenY - screenY) <= 24;

      // Odcinek profilu w trybie wyboru (pozwala na przesuwanie konstrukcji lub edycję)
      const hitSegLine = mode === "profile_select" && distToSegment(x, y, p1.x, p1.y, p2.x, p2.y) <= 12 / zoom;

      if (hitDimBadge || hitDimLine || hitSegMid) {
        const custom = segmentCustoms[i] || {};
        const currentMm = custom.lengthMm !== undefined ? custom.lengthMm : Math.round(pxLen * scaleFactor);

        setEditingSegmentIndex(i);
        setEditingLabelValue(custom.label || DEFAULT_LABELS[i] || `L${i + 1}`);
        setEditingLengthMmValue(currentMm.toString());
        return;
      }

      if (hitSegLine) {
        setIsDraggingProfile(true);
        setDragProfileStart({ x, y });
        setDragNodesSnapshot([...nodes]);
        setHasProfileDragged(false);
        setPendingSegmentClickIndex(i);
        return;
      }
    }

    // Tryb dodawania punktów
    if (mode === "profile_add") {
      let newPoint = { x, y };
      if (isShiftPressed && nodes.length > 0) {
        newPoint = snapToOrtho(nodes[nodes.length - 1], newPoint);
      }
      const newNode: ProfileNode = {
        id: `node-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        x: newPoint.x,
        y: newPoint.y,
      };
      const updatedNodes = [...nodes, newNode];
      setNodes(updatedNodes);
      setActiveNodeId(newNode.id);
      pushHistory(updatedNodes);
    } else if (mode === "profile_select") {
      setActiveNodeId(null);
    }
  };

  // MYSZKA: RUCH (MOUSEMOVE)
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const worldX = (screenX - panOffset.x) / zoom;
    const worldY = (screenY - panOffset.y) / zoom;

    setMousePos({ x: worldX, y: worldY });

    // Przesuwanie widoku (Pan)
    if (isPanning) {
      setPanOffset({
        x: panStartOffset.x + (e.clientX - panStartPos.x),
        y: panStartOffset.y + (e.clientY - panStartPos.y),
      });
      return;
    }

    if (mode === "pan" || isSpacePressed) {
      canvas.style.cursor = isPanning ? "grabbing" : "grab";
      return;
    }

    // Przeciąganie całej konstrukcji profilu
    if (isDraggingProfile && dragProfileStart) {
      const dx = worldX - dragProfileStart.x;
      const dy = worldY - dragProfileStart.y;
      if (Math.hypot(dx, dy) > 3) {
        setHasProfileDragged(true);
        setNodes(
          dragNodesSnapshot.map((n) => ({
            ...n,
            x: Math.round(n.x + dx),
            y: Math.round(n.y + dy),
          }))
        );
      }
      return;
    }

    // Sprawdź czy kursor unosi się nad interaktywnym wymiarem lub kątem dla wizualnego wskaźnika
    let isHoveringInteractive = false;
    for (let i = 1; i < nodes.length - 1; i++) {
      const pPrev = nodes[i - 1];
      const pCurr = nodes[i];
      const pNext = nodes[i + 1];
      const a1 = Math.atan2(pPrev.y - pCurr.y, pPrev.x - pCurr.x);
      const a2 = Math.atan2(pNext.y - pCurr.y, pNext.x - pCurr.x);
      let diff = a2 - a1;
      while (diff < -Math.PI) diff += Math.PI * 2;
      while (diff > Math.PI) diff -= Math.PI * 2;
      const startAngle = diff < 0 ? a2 : a1;
      const endAngle = diff < 0 ? a1 : a2;
      const midAngle = startAngle + (endAngle - startAngle) / 2;
      const lx = pCurr.x + Math.cos(midAngle) * 39;
      const ly = pCurr.y + Math.sin(midAngle) * 39;
      const badgeScreenX = lx * zoom + panOffset.x;
      const badgeScreenY = ly * zoom + panOffset.y;
      if (Math.hypot(badgeScreenX - screenX, badgeScreenY - screenY) <= 24) {
        isHoveringInteractive = true;
        break;
      }
    }
    if (!isHoveringInteractive) {
      for (let i = 0; i < nodes.length - 1; i++) {
        const p1 = nodes[i];
        const p2 = nodes[i + 1];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const pxLen = Math.hypot(dx, dy);
        if (pxLen < 1) continue;
        const nx = -dy / pxLen;
        const ny = dx / pxLen;
        const dimMidX = (p1.x + p2.x) / 2 + nx * 34;
        const dimMidY = (p1.y + p2.y) / 2 + ny * 34;
        const dimScreenX = dimMidX * zoom + panOffset.x;
        const dimScreenY = dimMidY * zoom + panOffset.y;
        if (Math.hypot(dimScreenX - screenX, dimScreenY - screenY) <= 28) {
          isHoveringInteractive = true;
          break;
        }
      }
    }

    // Sprawdź czy kursor unosi się nad profilem w trybie wyboru (wskaźnik możliwości przesunięcia konstrukcji)
    let isHoveringProfile = false;
    if (mode === "profile_select") {
      for (let i = 0; i < nodes.length - 1; i++) {
        if (distToSegment(worldX, worldY, nodes[i].x, nodes[i].y, nodes[i + 1].x, nodes[i + 1].y) <= 12 / zoom) {
          isHoveringProfile = true;
          break;
        }
      }
    }

    canvas.style.cursor = isHoveringInteractive
      ? "pointer"
      : mode === "profile_add"
      ? "crosshair"
      : mode === "profile_select"
      ? isDraggingProfile || isDraggingNode
        ? "grabbing"
        : isHoveringProfile
        ? "move"
        : "default"
      : mode === "profile_color" || mode === "profile_hem"
      ? "cell"
      : "crosshair";

    if (mode === "freehand" && isDraggingNode) {
      const fhCtx = freehandCanvasRef.current?.getContext("2d");
      if (fhCtx) {
        fhCtx.strokeStyle = freehandColor;
        fhCtx.lineWidth = lineWidth;
        fhCtx.lineCap = "round";
        fhCtx.lineTo(worldX, worldY);
        fhCtx.stroke();
        renderCanvas();
      }
      return;
    }

    // Przeciąganie aktywnego wierzchołka w trybie wyboru
    if (isDraggingNode && activeNodeId && mode === "profile_select") {
      hasNodeDraggedRef.current = true;
      setNodes((prevNodes) =>
        prevNodes.map((n) => {
          if (n.id !== activeNodeId) return n;
          let target = { x: worldX, y: worldY };
          if (isShiftPressed) {
            const idx = prevNodes.findIndex((pn) => pn.id === activeNodeId);
            if (idx > 0) {
              target = snapToOrtho(prevNodes[idx - 1], target);
            }
          }
          return { ...n, x: target.x, y: target.y };
        })
      );
    }
  };

  // MYSZKA: ZWOLNIENIE (MOUSEUP)
  const handleMouseUp = () => {
    if (isPanning) {
      setIsPanning(false);
    }
    if (isDraggingNode) {
      setIsDraggingNode(false);
      if (hasNodeDraggedRef.current) {
        hasNodeDraggedRef.current = false;
        pushHistory(nodes);
      }
    }
    if (isDraggingProfile) {
      setIsDraggingProfile(false);
      if (hasProfileDragged) {
        pushHistory(nodes);
      } else if (pendingSegmentClickIndex !== null) {
        const i = pendingSegmentClickIndex;
        const p1 = nodes[i];
        const p2 = nodes[i + 1];
        if (p1 && p2) {
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const pxLen = Math.hypot(dx, dy);
          const custom = segmentCustoms[i] || {};
          const currentMm = custom.lengthMm !== undefined ? custom.lengthMm : Math.round(pxLen * scaleFactor);
          setEditingSegmentIndex(i);
          setEditingLabelValue(custom.label || DEFAULT_LABELS[i] || `L${i + 1}`);
          setEditingLengthMmValue(currentMm.toString());
        }
      }
      setPendingSegmentClickIndex(null);
      setHasProfileDragged(false);
    }
  };

  // PODWÓJNE KLIKNIĘCIE - ZAKOŃCZENIE DODAWANIA PUNKTÓW
  const handleDoubleClick = () => {
    if (readOnly) return;
    if (mode === "profile_add" && nodes.length > 0) {
      setMode("profile_select");
    }
  };

  // USUWANIE AKTYWNEGO PUNKTU
  const removeActiveNode = () => {
    if (!activeNodeId) return;
    const updated = nodes.filter((n) => n.id !== activeNodeId);
    setNodes(updated);
    setActiveNodeId(null);
    pushHistory(updated);
  };

  // USTAWIENIE ZAKLEPANIA NA AKTYWNYM KRAŃCU KOŃCOWYM
  const activeEndpointIndex =
    nodes.length >= 2 && activeNodeId
      ? nodes[0]?.id === activeNodeId
        ? 0
        : nodes[nodes.length - 1]?.id === activeNodeId
          ? nodes.length - 1
          : -1
      : -1;

  const setActiveEndpointHem = (side: "above" | "below" | undefined) => {
    if (activeEndpointIndex === -1) return;
    const updatedNodes = nodes.map((n, idx) =>
      idx === activeEndpointIndex ? { ...n, hemSide: side } : n
    );
    setNodes(updatedNodes);
    pushHistory(updatedNodes);
  };

  // WYCZYSZCZENIE CAŁEGO EDYTORA
  const clearAll = () => {
    setNodes([]);
    setSegmentCustoms({});
    setAngleCustoms({});
    setActiveNodeId(null);
    if (freehandCanvasRef.current) {
      const fhCtx = freehandCanvasRef.current.getContext("2d");
      fhCtx?.clearRect(0, 0, freehandCanvasRef.current.width, freehandCanvasRef.current.height);
    }
    pushHistory([], {}, {});
  };

  // ZAPIS I ZATWIERDZENIE GŁÓWNEGO SZKICU (WEBP / PNG) + GEOMETRII CAD
  const handleApplyDrawing = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Przelicz przed wygenerowaniem podglądu
    renderCanvas();

    const cadData: PaintEditorCadData = {
      nodes: nodes.map((n) => ({ ...n })),
      segmentCustoms: { ...segmentCustoms },
      angleCustoms: { ...angleCustoms },
      scaleFactor,
      profileColor,
      showLegend,
    };

    const mimeType = exportFormat === "png" ? "image/png" : "image/webp";
    const ext = exportFormat === "png" ? "png" : "webp";

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `szkic-profilu-${Date.now()}.${ext}`, {
          type: mimeType,
        });
        if (isFullscreen) {
          setIsFullscreen(false);
        }
        onApply(file, cadData);
      },
      mimeType,
      0.95
    );
  };

  // POBIERANIE OBRAZU PNG / JPG
  const downloadImage = (format: "png" | "jpeg") => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderCanvas();
    const mimeType = format === "png" ? "image/png" : "image/jpeg";
    const image = canvas.toDataURL(mimeType, 0.95);
    const link = document.createElement("a");
    link.href = image;
    link.download = `szkic-profilu-${Date.now()}.${format}`;
    link.click();
  };

  // ZAPIS EDYCJI ETYKIETY I WYMIARU MM Z MODALA (Z AKTUALIZACJĄ GEOMETRII SZKICU)
  const saveSegmentEdit = () => {
    if (editingSegmentIndex !== null) {
      const idx = editingSegmentIndex;
      const numMatch = editingLengthMmValue.replace(",", ".").match(/[\d.]+/);
      const parsedMm = numMatch ? parseFloat(numMatch[0]) : NaN;

      const updatedCustoms = {
        ...segmentCustoms,
        [idx]: {
          ...segmentCustoms[idx],
          label: editingLabelValue.trim() || DEFAULT_LABELS[idx] || `L${idx + 1}`,
          lengthMm: !isNaN(parsedMm) && parsedMm > 0 ? parsedMm : undefined,
        },
      };

      let newNodes = [...nodes];
      if (!isNaN(parsedMm) && parsedMm > 0 && idx < nodes.length - 1) {
        const p1 = nodes[idx];
        const p2 = nodes[idx + 1];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const currentPx = Math.hypot(dx, dy);

        if (currentPx > 0.001) {
          const targetPx = parsedMm / (scaleFactor || 1);
          const ux = dx / currentPx;
          const uy = dy / currentPx;

          const newP2X = p1.x + ux * targetPx;
          const newP2Y = p1.y + uy * targetPx;

          const deltaX = newP2X - p2.x;
          const deltaY = newP2Y - p2.y;

          // Przesuń wierzchołek i+1 oraz wszystkie kolejne wierzchołki, aby zachować ciągłość
          newNodes = newNodes.map((node, nodeIdx) => {
            if (nodeIdx <= idx) return node;
            return {
              ...node,
              x: Math.round((node.x + deltaX) * 10) / 10,
              y: Math.round((node.y + deltaY) * 10) / 10,
            };
          });
        }
      }

      setNodes(newNodes);
      setSegmentCustoms(updatedCustoms);
      pushHistory(newNodes, updatedCustoms, angleCustoms);
      setEditingSegmentIndex(null);
    }
  };

  // ZAPIS EDYCJI KĄTA GIĘCIA (Z FIZYCZNYM OBRÓTEM GEOMETRII PROFILU)
  const saveAngleEdit = () => {
    if (editingAngleIndex !== null) {
      const idx = editingAngleIndex;
      const numMatch = editingAngleValue.replace(",", ".").match(/[\d.]+/);
      const parsedAngle = numMatch ? parseFloat(numMatch[0]) : NaN;

      const targetText = editingAngleValue.trim().endsWith("°")
        ? editingAngleValue.trim()
        : !isNaN(parsedAngle)
        ? `${Math.round(parsedAngle)}°`
        : editingAngleValue.trim();

      const updatedAngles = {
        ...angleCustoms,
        [idx]: {
          ...angleCustoms[idx],
          overrideText: targetText,
        },
      };

      let newNodes = [...nodes];
      if (
        !isNaN(parsedAngle) &&
        parsedAngle > 0 &&
        parsedAngle < 360 &&
        idx > 0 &&
        idx < nodes.length - 1
      ) {
        const pPrev = nodes[idx - 1];
        const pCurr = nodes[idx];
        const pNext = nodes[idx + 1];

        const v1 = { x: pPrev.x - pCurr.x, y: pPrev.y - pCurr.y };
        const v2 = { x: pNext.x - pCurr.x, y: pNext.y - pCurr.y };

        const len1 = Math.hypot(v1.x, v1.y);
        const len2 = Math.hypot(v2.x, v2.y);

        if (len1 > 0.001 && len2 > 0.001) {
          const a1 = Math.atan2(v1.y, v1.x);
          const a2 = Math.atan2(v2.y, v2.x);

          let currentDiff = a2 - a1;
          while (currentDiff < -Math.PI) currentDiff += Math.PI * 2;
          while (currentDiff > Math.PI) currentDiff -= Math.PI * 2;

          const currentSign = currentDiff >= 0 ? 1 : -1;
          const targetRad = (parsedAngle * Math.PI) / 180;
          const targetDiff = currentSign * targetRad;

          const targetA2 = a1 + targetDiff;
          let deltaTheta = targetA2 - a2;
          while (deltaTheta < -Math.PI) deltaTheta += Math.PI * 2;
          while (deltaTheta > Math.PI) deltaTheta -= Math.PI * 2;

          const cosTheta = Math.cos(deltaTheta);
          const sinTheta = Math.sin(deltaTheta);

          // Obróć wszystkie kolejne wierzchołki wokół pCurr
          newNodes = newNodes.map((node, nodeIdx) => {
            if (nodeIdx <= idx) return node;
            const rx = node.x - pCurr.x;
            const ry = node.y - pCurr.y;
            return {
              ...node,
              x: Math.round((pCurr.x + rx * cosTheta - ry * sinTheta) * 10) / 10,
              y: Math.round((pCurr.y + rx * sinTheta + ry * cosTheta) * 10) / 10,
            };
          });
        }
      }

      setNodes(newNodes);
      setAngleCustoms(updatedAngles);
      pushHistory(newNodes, segmentCustoms, updatedAngles);
      setEditingAngleIndex(null);
    }
  };

  const zoomAtCenter = (factor: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const sx = canvas.width / 2;
    const sy = canvas.height / 2;
    const wx = (sx - panOffset.x) / zoom;
    const wy = (sy - panOffset.y) / zoom;
    const newZoom = Math.min(5.0, Math.max(0.2, Math.round(zoom * factor * 100) / 100));
    setZoom(newZoom);
    setPanOffset({ x: Math.round(sx - wx * newZoom), y: Math.round(sy - wy * newZoom) });
  };

  const btnStyle = (isActive: boolean, variant: "blue" | "red" | "green" | "gray" = "blue"): React.CSSProperties => {
    const activeColor = variant === "red" ? "#f85149" : variant === "green" ? "#2ea043" : "#60a5fa";
    const activeBg = variant === "red" ? "rgba(248,81,73,0.15)" : variant === "green" ? "rgba(46,160,67,0.15)" : "rgba(96,165,250,0.15)";
    const activeBorder = variant === "red" ? "rgba(248,81,73,0.4)" : variant === "green" ? "rgba(46,160,67,0.4)" : "rgba(96,165,250,0.4)";

    return {
      background: isActive ? activeBg : "var(--bg-elevated)",
      border: isActive ? `1px solid ${activeBorder}` : "1px solid var(--border-subtle)",
      color: isActive ? activeColor : "var(--text-secondary)",
      borderRadius: 6,
      padding: "6px 12px",
      cursor: "pointer",
      display: "flex",
      alignItems: "center",
      gap: 6,
      fontSize: 12,
      fontWeight: 600,
      transition: "all 120ms ease",
    };
  };

  return (
    <div
      style={
        isFullscreen
          ? {
              position: "fixed",
              inset: 0,
              zIndex: 99990,
              background: "var(--bg-base)",
              padding: 16,
              display: "flex",
              flexDirection: "column",
              gap: 10,
              width: "100vw",
              height: "100vh",
              boxSizing: "border-box",
            }
          : {
              display: "flex",
              flexDirection: "column",
              gap: 12,
              width: "100%",
              height: "100%",
              flex: 1,
              minWidth: 0,
              minHeight: 0,
            }
      }
    >
      {/* PASEK NARZĘDZI (TOOLBAR) */}
      <div
        style={{
          display: minimal ? "none" : "flex",
          flexWrap: "wrap",
          gap: 8,
          background: "var(--bg-surface)",
          padding: readOnly ? "8px 12px" : 12,
          borderRadius: 8,
          border: "1px solid var(--border-subtle)",
          alignItems: "center",
        }}
      >
        {readOnly ? (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12,
              fontWeight: 600,
              color: "var(--text-muted)",
              marginRight: "auto",
            }}
          >
            <Lock size={13} /> Podgląd rysunku (tylko do odczytu)
          </span>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setMode("profile_add")}
              style={btnStyle(mode === "profile_add")}
              title="Klikaj na płótnie, aby dodawać wierzchołki profilu"
            >
              <PlusCircle size={14} /> 📐 Rysuj Profil
            </button>

            <button
              type="button"
              onClick={() => setMode("pan")}
              style={btnStyle(mode === "pan")}
              title="Łapka: Przesuwaj widok płótna / konstrukcję (możesz też przytrzymać Spację)"
            >
              <Hand size={14} /> ✋ Łapka
            </button>

            <button
              type="button"
              onClick={() => setMode("profile_select")}
              style={btnStyle(mode === "profile_select")}
              title="Przesuwaj punkty lub całą konstrukcję profilu"
            >
              <Move size={14} /> ↔️ Przesuń / Zaznacz
            </button>

            <button
              type="button"
              onClick={() => setMode("profile_color")}
              style={btnStyle(mode === "profile_color", "red")}
              title="Kliknij na segment profilu, aby oznaczyć stronę malowaną (KOLOR ▼)"
            >
              <Palette size={14} /> 🎨 Strona Koloru
            </button>

            <button
              type="button"
              onClick={() => setMode("profile_hem")}
              style={btnStyle(mode === "profile_hem", "red")}
              title="Kliknij przy pierwszym lub ostatnim punkcie profilu, aby zaznaczyć Zaklepanie oraz jego stronę"
            >
              <CornerDownRight size={14} /> ↩️ Zaklepanie
            </button>

            <button
              type="button"
              onClick={() => setMode("freehand")}
              style={btnStyle(mode === "freehand")}
              title="Dowolny ołówek do dodawania odręcznych notatek"
            >
              <Pen size={14} /> ✏️ Ołówek
            </button>

            <span style={{ borderLeft: "1px solid var(--border-subtle)", height: 20, margin: "0 4px" }} />

            {/* PRZELICZNIK SKALI MM */}
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12,
                color: "var(--text-muted)",
                fontWeight: 600,
              }}
              title="Mnożnik przelicznika z pikseli na mm"
            >
              <Ruler size={14} style={{ color: "#60a5fa" }} /> Skala mm:
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="10"
                value={scaleFactor}
                onChange={(e) => setScaleFactor(Math.max(0.1, parseFloat(e.target.value) || 1))}
                style={{
                  width: 50,
                  background: "var(--bg-base)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 4,
                  color: "var(--text-primary)",
                  fontSize: 12,
                  padding: "2px 6px",
                }}
              />
            </label>

            {/* KOLOR PROFILU */}
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12,
                color: "var(--text-muted)",
                fontWeight: 600,
                marginLeft: 4,
              }}
            >
              Profil:
              <input
                type="color"
                value={profileColor}
                onChange={(e) => setProfileColor(e.target.value)}
                style={{
                  width: 24,
                  height: 24,
                  padding: 0,
                  border: "none",
                  borderRadius: 4,
                  background: "transparent",
                  cursor: "pointer",
                }}
              />
            </label>

            {/* PRZYCISKI AKCJI COFNIJ / PONÓW */}
            <button
              type="button"
              onClick={undo}
              disabled={historyMeta.index <= 0}
              style={{
                ...btnStyle(false),
                opacity: historyMeta.index <= 0 ? 0.4 : 1,
                cursor: historyMeta.index <= 0 ? "not-allowed" : "pointer",
              }}
              title="Cofnij (Ctrl+Z / Cmd+Z)"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={historyMeta.index >= historyMeta.length - 1}
              style={{
                ...btnStyle(false),
                opacity: historyMeta.index >= historyMeta.length - 1 ? 0.4 : 1,
                cursor: historyMeta.index >= historyMeta.length - 1 ? "not-allowed" : "pointer",
              }}
              title="Ponów (Ctrl+Shift+Z / Ctrl+Y)"
            >
              <Redo2 size={14} />
            </button>

            <span style={{ borderLeft: "1px solid var(--border-subtle)", height: 20, margin: "0 4px" }} />
          </>
        )}

        {/* PRZEŁĄCZNIK LEGENDY */}
        <button
          type="button"
          onClick={() => setShowLegend(!showLegend)}
          style={btnStyle(showLegend)}
          title="Pokaż/ukryj tabelę legendarnej specyfikacji wymiarów"
        >
          <Eye size={14} /> Legenda
        </button>

        {/* WYŚRODKUJ RYSUNEK */}
        <button
          type="button"
          onClick={centerDrawing}
          disabled={nodes.length === 0}
          style={{
            ...btnStyle(false),
            opacity: nodes.length === 0 ? 0.4 : 1,
            cursor: nodes.length === 0 ? "not-allowed" : "pointer",
          }}
          title="Wyśrodkuj rysunek i dopasuj widok"
        >
          <Focus size={14} /> Wyśrodkuj
        </button>

        {/* KONTROLKI ZOOM CAD */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 2,
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-subtle)",
            borderRadius: 6,
            padding: "2px 6px",
          }}
          title="Scrolluj kółkiem myszy (lub przytrzymaj Ctrl/Cmd/Alt) aby powiększać i pomniejszać"
        >
          <button
            type="button"
            onClick={() => {
              const canvas = canvasRef.current;
              const sx = canvas ? canvas.width / 2 : 0;
              const sy = canvas ? canvas.height / 2 : 0;
              const wx = (sx - panOffset.x) / zoom;
              const wy = (sy - panOffset.y) / zoom;
              const newZoom = Math.max(0.2, Math.round((zoom - 0.2) * 10) / 10);
              setZoom(newZoom);
              setPanOffset({ x: Math.round(sx - wx * newZoom), y: Math.round(sy - wy * newZoom) });
            }}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--text-secondary)",
              cursor: "pointer",
              padding: "2px 4px",
              display: "flex",
              alignItems: "center",
            }}
            title="Oddal (Zoom -)"
          >
            <ZoomOut size={13} />
          </button>
          <span
            onClick={() => {
              setZoom(1.0);
              setPanOffset({ x: 0, y: 0 });
            }}
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: "#58a6ff",
              minWidth: 38,
              textAlign: "center",
              cursor: "pointer",
              userSelect: "none",
            }}
            title="Kliknij, aby zresetować zoom do 100%"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              const canvas = canvasRef.current;
              const sx = canvas ? canvas.width / 2 : 0;
              const sy = canvas ? canvas.height / 2 : 0;
              const wx = (sx - panOffset.x) / zoom;
              const wy = (sy - panOffset.y) / zoom;
              const newZoom = Math.min(5.0, Math.round((zoom + 0.2) * 10) / 10);
              setZoom(newZoom);
              setPanOffset({ x: Math.round(sx - wx * newZoom), y: Math.round(sy - wy * newZoom) });
            }}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--text-secondary)",
              cursor: "pointer",
              padding: "2px 4px",
              display: "flex",
              alignItems: "center",
            }}
            title="Przybliż (Zoom +)"
          >
            <ZoomIn size={13} />
          </button>
        </div>

        {/* PEŁNY EKRAN */}
        <button
          type="button"
          onClick={() => setIsFullscreen(!isFullscreen)}
          style={btnStyle(isFullscreen, "green")}
          title={isFullscreen ? "Zmniejsz widok (Wyjdź z pełnego ekranu)" : "Tryb pełnoekranowy (Fullscreen)"}
        >
          {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          {isFullscreen ? "Zmniejsz" : "Pełny ekran"}
        </button>

        {!readOnly && activeNodeId && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: "auto", flexWrap: "wrap" }}>
            {activeEndpointIndex !== -1 && (
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "2px 6px",
                  borderRadius: 6,
                  border: "1px solid var(--border-subtle)",
                  background: "var(--bg-base)",
                  fontSize: 11,
                }}
              >
                <span style={{ color: "var(--text-muted)", fontWeight: 600 }}>Zaklepanie:</span>
                <button
                  type="button"
                  onClick={() => setActiveEndpointHem(undefined)}
                  style={{
                    ...btnStyle(!nodes[activeEndpointIndex]?.hemSide),
                    padding: "2px 7px",
                    fontSize: 11,
                  }}
                >
                  Brak
                </button>
                <button
                  type="button"
                  onClick={() => setActiveEndpointHem("above")}
                  style={{
                    ...btnStyle(nodes[activeEndpointIndex]?.hemSide === "above", "red"),
                    padding: "2px 7px",
                    fontSize: 11,
                  }}
                >
                  Strona A
                </button>
                <button
                  type="button"
                  onClick={() => setActiveEndpointHem("below")}
                  style={{
                    ...btnStyle(nodes[activeEndpointIndex]?.hemSide === "below", "red"),
                    padding: "2px 7px",
                    fontSize: 11,
                  }}
                >
                  Strona B
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={removeActiveNode}
              style={btnStyle(false, "red")}
            >
              <Trash2 size={14} /> Usuń Punkt
            </button>
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: !readOnly && activeNodeId ? 0 : readOnly ? 0 : "auto", flexWrap: "wrap" }}>
          {!readOnly && (
            <button
              type="button"
              onClick={clearAll}
              style={{
                ...btnStyle(false, "red"),
                color: "#f85149",
                borderColor: "rgba(248,81,73,0.3)",
              }}
            >
              <RotateCcw size={14} /> Wyczyść
            </button>
          )}

          <div style={{ display: "flex", gap: 4 }}>
            <button
              type="button"
              onClick={() => downloadImage("png")}
              style={{ ...btnStyle(false), fontSize: 11, padding: "4px 8px" }}
              title="Pobierz PNG"
            >
              <Download size={13} /> PNG
            </button>
            <button
              type="button"
              onClick={() => downloadImage("jpeg")}
              style={{ ...btnStyle(false), fontSize: 11, padding: "4px 8px" }}
              title="Pobierz JPG"
            >
              <Download size={13} /> JPG
            </button>
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={handleApplyDrawing}
              style={{
                background: "#238636",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: 6,
                color: "#ffffff",
                fontSize: 12,
                fontWeight: 700,
                padding: "6px 14px",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                whiteSpace: "nowrap",
                boxShadow: "0 1px 4px rgba(35, 134, 54, 0.25)",
              }}
            >
              <Check size={14} /> {applyLabel ?? "Zatwierdź Szkic"}
            </button>
          )}
        </div>
      </div>

      {/* PASEK SZYBKIEJ EDYCJI WYMIARÓW I KĄTÓW */}
      {!readOnly && nodes.length > 1 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            overflowX: "auto",
            padding: "8px 12px",
            background: "var(--bg-surface)",
            borderRadius: 8,
            border: "1px solid var(--border-subtle)",
            fontSize: 12,
            scrollbarWidth: "thin",
          }}
        >
          <span style={{ color: "var(--text-muted)", fontWeight: 700, fontSize: 11, whiteSpace: "nowrap" }}>
            📐 Wymiary (kliknij aby edytować):
          </span>
          {nodes.slice(0, -1).map((_, i) => {
            const p1 = nodes[i];
            const p2 = nodes[i + 1];
            const pxLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
            const custom = segmentCustoms[i] || {};
            const valMm = custom.lengthMm !== undefined ? custom.lengthMm : Math.round(pxLen * scaleFactor);
            const label = custom.label || DEFAULT_LABELS[i] || `L${i + 1}`;

            return (
              <button
                key={`chip-seg-${i}`}
                type="button"
                onClick={() => {
                  setEditingSegmentIndex(i);
                  setEditingLabelValue(label);
                  setEditingLengthMmValue(valMm.toString());
                }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-subtle)",
                  color: "#58a6ff",
                  padding: "4px 10px",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontWeight: 600,
                  fontSize: 11,
                  whiteSpace: "nowrap",
                }}
                title={`Kliknij, aby edytować wymiar odcinka ${label}`}
              >
                <span>{label}: <b>{valMm} mm</b></span>
                <Type size={11} style={{ opacity: 0.7 }} />
              </button>
            );
          })}

          {nodes.length > 2 && (
            <>
              <span style={{ borderLeft: "1px solid var(--border-subtle)", height: 18, margin: "0 4px" }} />
              <span style={{ color: "var(--text-muted)", fontWeight: 700, fontSize: 11, whiteSpace: "nowrap" }}>
                📐 Kąty:
              </span>
              {nodes.slice(1, -1).map((_, idx) => {
                const i = idx + 1;
                const pPrev = nodes[i - 1];
                const pCurr = nodes[i];
                const pNext = nodes[i + 1];
                const a1 = Math.atan2(pPrev.y - pCurr.y, pPrev.x - pCurr.x);
                const a2 = Math.atan2(pNext.y - pCurr.y, pNext.x - pCurr.x);
                let diff = a2 - a1;
                while (diff < -Math.PI) diff += Math.PI * 2;
                while (diff > Math.PI) diff -= Math.PI * 2;
                const angleDeg = Math.round((Math.abs(diff) * 180) / Math.PI);
                const text = angleCustoms[i]?.overrideText || `${angleDeg}°`;

                return (
                  <button
                    key={`chip-ang-${i}`}
                    type="button"
                    onClick={() => {
                      setEditingAngleIndex(i);
                      setEditingAngleValue(text);
                    }}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      background: "var(--bg-elevated)",
                      border: "1px solid var(--border-subtle)",
                      color: "#a5d6ff",
                      padding: "4px 10px",
                      borderRadius: 6,
                      cursor: "pointer",
                      fontWeight: 600,
                      fontSize: 11,
                      whiteSpace: "nowrap",
                    }}
                    title={`Kliknij, aby edytować kąt gięcia w punkcie ${i + 1}`}
                  >
                    <span>∡ P{i + 1}: <b>{text}</b></span>
                    <CornerDownRight size={11} style={{ opacity: 0.7 }} />
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* KONTENER CANVAS */}
      <div
        ref={containerRef}
        style={{
          width: "100%",
          flex: 1,
          minWidth: 0,
          minHeight: minimal ? 220 : isFullscreen ? 500 : 450,
          position: "relative",
          background: "var(--bg-base)",
          border: readOnly ? "1px solid var(--border-subtle)" : "2px dashed var(--border-subtle)",
          borderRadius: 8,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        <canvas
          ref={canvasRef}
          style={{
            cursor:
              readOnly || mode === "pan"
                ? isPanning
                  ? "grabbing"
                  : "grab"
                : mode === "profile_add"
                ? "crosshair"
                : mode === "profile_select"
                ? isDraggingProfile || isDraggingNode
                  ? "grabbing"
                  : "default"
                : mode === "profile_color" || mode === "profile_hem"
                ? "cell"
                : "crosshair",
            background: "#ffffff",
            touchAction: "none",
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onDoubleClick={handleDoubleClick}
          onTouchStart={(e) => {
            if (e.touches.length === 2) {
              const [t1, t2] = [e.touches[0], e.touches[1]];
              const canvas = canvasRef.current;
              if (canvas) {
                const rect = canvas.getBoundingClientRect();
                const sx = (t1.clientX + t2.clientX) / 2 - rect.left;
                const sy = (t1.clientY + t2.clientY) / 2 - rect.top;
                pinchRef.current = {
                  dist: Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY) || 1,
                  zoom,
                  wx: (sx - panOffset.x) / zoom,
                  wy: (sy - panOffset.y) / zoom,
                };
                setIsPanning(false);
              }
              return;
            }
            if (e.touches.length === 1) {
              const touch = e.touches[0];
              const fakeMouseEvent = {
                clientX: touch.clientX,
                clientY: touch.clientY,
                button: 0,
                preventDefault: () => e.preventDefault(),
              } as unknown as React.MouseEvent<HTMLCanvasElement>;
              handleMouseDown(fakeMouseEvent);
            }
          }}
          onTouchMove={(e) => {
            if (e.touches.length === 2 && pinchRef.current) {
              const [t1, t2] = [e.touches[0], e.touches[1]];
              const canvas = canvasRef.current;
              if (canvas) {
                const rect = canvas.getBoundingClientRect();
                const sx = (t1.clientX + t2.clientX) / 2 - rect.left;
                const sy = (t1.clientY + t2.clientY) / 2 - rect.top;
                const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY) || 1;
                const newZoom = Math.min(
                  5.0,
                  Math.max(0.2, Math.round(pinchRef.current.zoom * (dist / pinchRef.current.dist) * 100) / 100)
                );
                setZoom(newZoom);
                setPanOffset({
                  x: Math.round(sx - pinchRef.current.wx * newZoom),
                  y: Math.round(sy - pinchRef.current.wy * newZoom),
                });
              }
              return;
            }
            if (e.touches.length === 1) {
              const touch = e.touches[0];
              const fakeMouseEvent = {
                clientX: touch.clientX,
                clientY: touch.clientY,
                preventDefault: () => e.preventDefault(),
              } as unknown as React.MouseEvent<HTMLCanvasElement>;
              handleMouseMove(fakeMouseEvent);
            }
          }}
          onTouchEnd={() => {
            pinchRef.current = null;
            handleMouseUp();
          }}
        />

        {/* Przyciski zoomu dla uproszczonego podglądu na tablecie */}
        {minimal && (
          <div
            style={{
              position: "absolute",
              top: 8,
              right: 8,
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <button type="button" title="Przybliż" onClick={() => zoomAtCenter(1.25)} style={TABLET_ZOOM_BTN_STYLE}>
              +
            </button>
            <button type="button" title="Oddal" onClick={() => zoomAtCenter(1 / 1.25)} style={TABLET_ZOOM_BTN_STYLE}>
              −
            </button>
            <button type="button" title="Wyśrodkuj" onClick={() => centerDrawing()} style={TABLET_ZOOM_BTN_STYLE}>
              ◎
            </button>
          </div>
        )}

        {/* Podpowiedź dla użytkownika, gdy scrolluje bez klawisza Ctrl */}
        {showCtrlZoomHint && (
          <div
            style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              background: "rgba(15, 23, 42, 0.9)",
              backdropFilter: "blur(6px)",
              color: "#ffffff",
              padding: "10px 20px",
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 600,
              pointerEvents: "none",
              boxShadow: "0 10px 25px rgba(0,0,0,0.6)",
              zIndex: 30,
              display: "flex",
              alignItems: "center",
              gap: 8,
              border: "1px solid var(--overlay-border)",
            }}
          >
            <ZoomIn size={16} style={{ color: "#60a5fa" }} />
            <span>Przytrzymaj <b>Ctrl</b> i scrolluj, aby powiększyć / pomniejszyć</span>
          </div>
        )}
      </div>

      {/* MODAL EDYCJI NAZWY I WYMIARU W MM */}
      {editingSegmentIndex !== null && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 99999,
          }}
        >
          <div
            style={{
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              padding: 20,
              width: 340,
              display: "flex",
              flexDirection: "column",
              gap: 14,
              boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)", display: "flex", alignItems: "center", gap: 8 }}>
              <Type size={16} style={{ color: "#60a5fa" }} /> Edycja Wymiaru Segmentu
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600 }}>Etykieta litery (np. A, B, C):</label>
              <input
                type="text"
                value={editingLabelValue}
                onChange={(e) => setEditingLabelValue(e.target.value)}
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveSegmentEdit();
                  if (e.key === "Escape") setEditingSegmentIndex(null);
                }}
                style={{
                  background: "var(--bg-base)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  padding: "8px 12px",
                  color: "var(--text-primary)",
                  fontSize: 14,
                  outline: "none",
                }}
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600 }}>Długość w milimetrach (mm):</label>
              <input
                type="text"
                autoFocus
                value={editingLengthMmValue}
                onChange={(e) => setEditingLengthMmValue(e.target.value)}
                onFocus={(e) => e.target.select()}
                placeholder="np. 70 lub 1.5"
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveSegmentEdit();
                  if (e.key === "Escape") setEditingSegmentIndex(null);
                }}
                style={{
                  background: "var(--bg-base)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  padding: "8px 12px",
                  color: "var(--text-primary)",
                  fontSize: 14,
                  outline: "none",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setEditingSegmentIndex(null)}
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-subtle)",
                  color: "var(--text-secondary)",
                  borderRadius: 6,
                  padding: "6px 14px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={saveSegmentEdit}
                style={{
                  background: "#238636",
                  border: "1px solid rgba(255,255,255,0.1)",
                  color: "#ffffff",
                  borderRadius: 6,
                  padding: "6px 16px",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Zapisz
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDYCJI KĄTA GIĘCIA */}
      {editingAngleIndex !== null && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 99999,
          }}
        >
          <div
            style={{
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              padding: 20,
              width: 320,
              display: "flex",
              flexDirection: "column",
              gap: 14,
              boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)", display: "flex", alignItems: "center", gap: 8 }}>
              <CornerDownRight size={16} style={{ color: "#60a5fa" }} /> Edycja Kąta Gięcia
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600 }}>Wartość kąta (np. 90°, 135°, 45°):</label>
              <input
                type="text"
                autoFocus
                value={editingAngleValue}
                onChange={(e) => setEditingAngleValue(e.target.value)}
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveAngleEdit();
                  if (e.key === "Escape") setEditingAngleIndex(null);
                }}
                style={{
                  background: "var(--bg-base)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  padding: "8px 12px",
                  color: "var(--text-primary)",
                  fontSize: 14,
                  outline: "none",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setEditingAngleIndex(null)}
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-subtle)",
                  color: "var(--text-secondary)",
                  borderRadius: 6,
                  padding: "6px 14px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={saveAngleEdit}
                style={{
                  background: "#238636",
                  border: "1px solid rgba(255,255,255,0.1)",
                  color: "#ffffff",
                  borderRadius: 6,
                  padding: "6px 16px",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Zapisz
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STOPKA I INSTRUKCJA */}
      <div style={{ display: minimal ? "none" : "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
        <div style={{ fontSize: 11, color: "var(--text-muted)", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          {readOnly ? (
            <>
              <span>🔍 <b>Kółko myszy / Ctrl+Scroll</b>: Zoom podglądu.</span>
              <span>✋ <b>Przeciągnij myszą</b>: Przesuwanie rysunku.</span>
            </>
          ) : (
            <>
              <span>💡 <b>Shift</b>: Blokowanie kątów (0°, 45°, 90°).</span>
              <span>🔍 <b>Kółko myszy / Ctrl+Scroll</b>: Zoom widoku.</span>
              <span>✋ <b>Spacja / Śr. przycisk</b>: Przesuwanie widoku (Pan).</span>
              <span>🖱️ <b>Kliknij wymiar lub kąt</b>: Edycja wartości.</span>
            </>
          )}
          {isFullscreen && <span style={{ color: "#38bdf8" }}>🖥️ <b>Tryb Pełnoekranowy (Esc - wyjdź)</b></span>}
        </div>
        {isFullscreen && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              style={{
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-subtle)",
                borderRadius: 6,
                color: "var(--text-secondary)",
                fontSize: 13,
                fontWeight: 600,
                padding: "8px 16px",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Minimize2 size={15} /> Zmniejsz
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
