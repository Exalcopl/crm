"use client";

import type { PaintEditorCadData } from "./PaintEditor";

function parseNodes(cadDataJson?: string): {
  points: Array<{ x: number; y: number }>;
  color: string;
} | null {
  if (!cadDataJson) return null;
  try {
    const parsed = JSON.parse(cadDataJson) as Partial<PaintEditorCadData>;
    if (!Array.isArray(parsed.nodes) || parsed.nodes.length < 2) return null;
    const points = parsed.nodes.filter(
      (n): n is { id: string; x: number; y: number } =>
        typeof n?.x === "number" &&
        Number.isFinite(n.x) &&
        typeof n?.y === "number" &&
        Number.isFinite(n.y)
    );
    if (points.length < 2) return null;
    return {
      points,
      color: typeof parsed.profileColor === "string" && parsed.profileColor ? parsed.profileColor : "#dc2626",
    };
  } catch {
    return null;
  }
}

export function CadMiniPreview({ cadDataJson }: { cadDataJson?: string }) {
  const data = parseNodes(cadDataJson);
  if (!data) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of data.points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const rawW = maxX - minX;
  const rawH = maxY - minY;
  const span = Math.max(rawW, rawH, 20);
  const pad = span * 0.16;
  const vx = minX - (rawW < span ? (span - rawW) / 2 : 0) - pad;
  const vy = minY - (rawH < span ? (span - rawH) / 2 : 0) - pad;
  const vw = span + pad * 2;
  const vh = span + pad * 2;

  const pointsAttr = data.points.map((p) => `${p.x},${p.y}`).join(" ");

  return (
    <svg
      viewBox={`${vx} ${vy} ${vw} ${vh}`}
      style={{ width: "100%", height: "100%", display: "block" }}
      aria-hidden="true"
    >
      <polyline
        points={pointsAttr}
        fill="none"
        stroke={data.color}
        strokeWidth={Math.max(vw * 0.045, 2)}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
