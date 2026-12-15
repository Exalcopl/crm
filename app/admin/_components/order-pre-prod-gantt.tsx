"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { X, Plus, ChevronLeft, ChevronRight, ExternalLink, Calendar, CheckSquare, Square, Trash2, User, Filter, GitBranch } from "lucide-react";
import { useRouter } from "next/navigation";
import { getUserColor } from "@/app/admin/_lib/users";

// ─── Date helpers ──────────────────────────────────────────────────────────────
function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + days);
  return localDateStr(d);
}
function getDaysDiff(startStr: string, endStr: string): number {
  const s = new Date(startStr + "T00:00:00");
  const e = new Date(endStr + "T00:00:00");
  return Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
}
function fmtDate(dateStr: string): string {
  if (!dateStr) return "—";
  return new Date(dateStr + "T00:00:00").toLocaleDateString("pl-PL", { day: "numeric", month: "short" });
}
function todayStr() { return localDateStr(new Date()); }

// ─── Types ────────────────────────────────────────────────────────────────────
type Step = {
  _id: Id<"orderPreProdSteps">;
  orderId: Id<"orders">;
  title: string;
  startDate?: string;
  endDate?: string;
  assigneeId?: Id<"users">;
  assigneeIds?: Id<"users">[];
  done: boolean;
  order: number;
  parentId?: Id<"orderPreProdSteps">;
  createdAt: number;
};

export function getStepAssigneeIds(step: Step): Id<"users">[] {
  if (step.assigneeIds && step.assigneeIds.length > 0) return step.assigneeIds;
  if (step.assigneeId) return [step.assigneeId];
  return [];
}

type DragState = {
  type: "move" | "resize-start" | "resize-end";
  stepId: Id<"orderPreProdSteps">;
  startX: number;
  currentX: number;
  initialStart: string;
  initialEnd: string;
};

type FlatRow = { step: Step; depth: number; parentStep: Step | null };

function buildFlatRows(steps: Step[], filterUserId: Id<"users"> | null): FlatRow[] {
  const sortByDate = (a: Step, b: Step) => {
    const dateA = a.endDate ?? a.startDate ?? "";
    const dateB = b.endDate ?? b.startDate ?? "";
    if (!dateA && !dateB) return a.order - b.order;
    if (!dateA) return 1;
    if (!dateB) return -1;
    return dateA < dateB ? -1 : dateA > dateB ? 1 : a.order - b.order;
  };

  const childrenOf = (parentId?: Id<"orderPreProdSteps">) =>
    steps.filter(s => s.parentId === parentId).sort(sortByDate);

  const visibleSteps = new Set<string>();
  if (filterUserId) {
    function checkVisibility(kidId: Id<"orderPreProdSteps">): boolean {
      const kid = steps.find(s => s._id === kidId);
      if (!kid) return false;
      let isVisible = getStepAssigneeIds(kid).includes(filterUserId!);
      const kidChildren = childrenOf(kidId);
      for (const c of kidChildren) {
        if (checkVisibility(c._id)) {
          isVisible = true;
        }
      }
      if (isVisible) visibleSteps.add(kidId);
      return isVisible;
    }
    const roots = childrenOf(undefined);
    for (const r of roots) {
      checkVisibility(r._id);
    }
  }

  const result: FlatRow[] = [];
  function traverseAndBuild(parentId: Id<"orderPreProdSteps"> | undefined, depth: number, parentStep: Step | null) {
    const kids = childrenOf(parentId);
    for (const kid of kids) {
      if (!filterUserId || visibleSteps.has(kid._id)) {
        result.push({ step: kid, depth, parentStep });
        traverseAndBuild(kid._id, depth + 1, kid);
      }
    }
  }

  traverseAndBuild(undefined, 0, null);
  return result;
}

// ─── Layout constants ─────────────────────────────────────────────────────────
const DAY_WIDTH_DEFAULT = 52;
const ROW_HEIGHT = 96;
const LEFT_COL = 310;
const HEADER_H = 38;
const BAR_H = 58;
const BAR_H_SUB = 42;
const BAR_TOP = (ROW_HEIGHT - BAR_H) / 2;
const BAR_TOP_SUB = (ROW_HEIGHT - BAR_H_SUB) / 2;
const PRIMARY = "#d41d3c";
const SUB_INDENT = 22;
const ZOOM_MIN = 18;
const ZOOM_MAX = 120;
const ZOOM_STEP = 6;

interface OrderPreProdGanttProps {
  orderId: Id<"orders">;
  orderNumber: string;
  clientName: string;
  onClose: () => void;
}

export function OrderPreProdGantt({ orderId, orderNumber, clientName, onClose }: OrderPreProdGanttProps) {
  const router = useRouter();
  const steps = (useQuery(api.orderPreProdSteps.list, { orderId }) ?? []) as Step[];
  const allUsers = (useQuery(api.users.listAllAssignable) ?? []) as any[];
  const usersMap = useMemo(() => new Map(allUsers.map((u: any) => [u._id, u])), [allUsers]);

  const calendarCategories = (useQuery(api.calendarCategories.listForApp) ?? []) as any[];

  const addStepMut = useMutation(api.orderPreProdSteps.add);
  const updateDates = useMutation(api.orderPreProdSteps.updateDates);
  const updateTitle = useMutation(api.orderPreProdSteps.updateTitle);
  const setDone = useMutation(api.orderPreProdSteps.setDone);
  const setAssigneeIds = useMutation(api.orderPreProdSteps.setAssigneeIds);
  const removeStep = useMutation(api.orderPreProdSteps.remove);
  const saveCalendarMut = useMutation(api.orderPreProdSteps.saveCalendarIntegration);

  // ── Timeline – stały punkt startowy: 180 dni wstecz
  const timelineStart = useMemo(() => {
    const d = new Date(); d.setDate(d.getDate() - 180); return localDateStr(d);
  }, []);
  const today = todayStr();

  // ── Zoom
  const [dayWidth, setDayWidth] = useState(DAY_WIDTH_DEFAULT);
  const timelineRef = useRef<HTMLDivElement>(null);

  // ── Days (stały zakres: 548 dni od timelineStart)
  const days = useMemo(() => {
    const result: { dateStr: string; dayNum: number; label: string; isWeekend: boolean; isToday: boolean }[] = [];
    for (let i = 0; i < 548; i++) {
      const ds = addDays(timelineStart, i);
      const d = new Date(ds + "T00:00:00");
      const dow = d.getDay();
      const names = ["Nd", "Pn", "Wt", "Śr", "Cz", "Pt", "Sb"];
      result.push({ dateStr: ds, dayNum: d.getDate(), label: names[dow], isWeekend: dow === 0 || dow === 6, isToday: ds === today });
    }
    return result;
  }, [timelineStart, today]);

  const scrollToToday = useCallback(() => {
    const el = timelineRef.current;
    if (!el) return;
    const todayIdx = days.findIndex(d => d.dateStr === today);
    if (todayIdx !== -1) {
      el.scrollLeft = todayIdx * dayWidth - 120;
    }
  }, [days, dayWidth, today]);

  const zoomTo = useCallback((next: number) => {
    setDayWidth(Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next))));
  }, []);

  // Scroll to today on mount
  useEffect(() => { scrollToToday(); }, []);

  useEffect(() => {
    const el = timelineRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP;
      setDayWidth(prev => Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, prev + delta))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // ── Filters
  const [filterUserId, setFilterUserId] = useState<Id<"users"> | null>(null);
  const [showUserFilter, setShowUserFilter] = useState(false);

  // ── Drag (bar resize/move)
  const [localDates, setLocalDates] = useState<Record<string, { start: string; end: string }>>({});
  const [drag, setDrag] = useState<DragState | null>(null);
  const [mutatingId, setMutatingId] = useState<Id<"orderPreProdSteps"> | null>(null);

  // ── Pan (timeline horizontal scroll by dragging background)
  const [isPanning, setIsPanning] = useState(false);
  const panStartX = useRef(0);
  const panStartScrollLeft = useRef(0);

  const handleTimelineMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    // Only pan on left-click directly on the background (not on bars/buttons)
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button") || target.closest("[data-bar]") || target.closest("input")) return;
    if (drag) return; // don't pan while a bar is being dragged
    e.preventDefault();
    panStartX.current = e.clientX;
    panStartScrollLeft.current = timelineRef.current?.scrollLeft ?? 0;
    setIsPanning(true);
  }, [drag]);

  useEffect(() => {
    if (!isPanning) return;
    const onMove = (e: MouseEvent) => {
      const dx = e.clientX - panStartX.current;
      if (timelineRef.current) {
        timelineRef.current.scrollLeft = panStartScrollLeft.current - dx;
      }
    };
    const onUp = () => setIsPanning(false);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [isPanning]);

  useEffect(() => {
    if (drag) return;
    setLocalDates(prev => {
      const next: Record<string, { start: string; end: string }> = {};
      for (const s of steps) {
        if (s._id === mutatingId && prev[s._id]) {
          next[s._id] = prev[s._id];
        } else if (s.startDate && s.endDate) {
          next[s._id] = { start: s.startDate, end: s.endDate };
        }
      }
      return next;
    });
  }, [steps, drag, mutatingId]);

  // ── Add task / subtask
  const [newTitle, setNewTitle] = useState("");
  const [isAddRowActive, setIsAddRowActive] = useState(false);
  const [addingParentId, setAddingParentId] = useState<Id<"orderPreProdSteps"> | null>(null);
  const newInputRef = useRef<HTMLInputElement>(null);

  function activateAddRow(parentId?: Id<"orderPreProdSteps">) {
    setAddingParentId(parentId ?? null);
    setIsAddRowActive(true);
    setTimeout(() => newInputRef.current?.focus(), 30);
  }

  // ── Edit inline
  const [editingId, setEditingId] = useState<Id<"orderPreProdSteps"> | null>(null);
  const [editTitle, setEditTitle] = useState("");

  // ── Assignee dropdown
  const [assigneeDropId, setAssigneeDropId] = useState<Id<"orderPreProdSteps"> | null>(null);

  // ── Date picker popover & Calendar integration
  const [datePickerStepId, setDatePickerStepId] = useState<Id<"orderPreProdSteps"> | null>(null);
  const [tempStartDate, setTempStartDate] = useState("");
  const [tempEndDate, setTempEndDate] = useState("");

  // Calendar integration state
  const [addToCalendar, setAddToCalendar] = useState(false);
  const [calType, setCalType] = useState<"company" | "private">("company");
  const [calCategory, setCalCategory] = useState<string>("montaz");
  const [calStartTime, setCalStartTime] = useState<string>("08:00");
  const [calEndTime, setCalEndTime] = useState<string>("16:00");

  const openDatePicker = useCallback((step: Step) => {
    const current = localDates[step._id];
    setTempStartDate(current?.start ?? today);
    setTempEndDate(current?.end ?? addDays(today, 2));
    setDatePickerStepId(step._id);
    setAssigneeDropId(null);

    // Initialize calendar state based on whether task is already linked to a calendar event
    const hasCal = Boolean((step as any).calendarEventId);
    setAddToCalendar(hasCal);
    setCalType("company");
    setCalCategory("montaz");
    setCalStartTime("08:00");
    setCalEndTime("16:00");
  }, [localDates, today]);

  async function handleSaveDatePicker(stepId: Id<"orderPreProdSteps">) {
    if (!tempStartDate || !tempEndDate) {
      toast.error("Wybierz datę początkową i końcową");
      return;
    }
    if (tempStartDate > tempEndDate) {
      toast.error("Data początkowa nie może być późniejsza niż końcowa");
      return;
    }
    try {
      setMutatingId(stepId);
      await updateDates({ id: stepId, startDate: tempStartDate, endDate: tempEndDate });
      setLocalDates(prev => ({ ...prev, [stepId]: { start: tempStartDate, end: tempEndDate } }));

      // Synchronizuj wydarzenie w kalendarzu
      await saveCalendarMut({
        stepId,
        addToCalendar,
        type: calType,
        category: calType === "company" ? calCategory : undefined,
        startTime: calStartTime,
        endTime: calEndTime,
      });

      toast.success(addToCalendar ? "Zapisano daty i zaktualizowano kalendarz" : "Zapisano daty zadania");
      setDatePickerStepId(null);
    } catch (err: any) {
      toast.error("Błąd zapisu: " + (err?.message || "Spróbuj ponownie"));
    } finally {
      setMutatingId(null);
    }
  }

  async function handleClearDates(stepId: Id<"orderPreProdSteps">) {
    try {
      setMutatingId(stepId);
      await updateDates({ id: stepId, startDate: null, endDate: null });

      // Usunięcie wpisu z kalendarza przy usunięciu dat
      await saveCalendarMut({
        stepId,
        addToCalendar: false,
      });

      setLocalDates(prev => {
        const next = { ...prev };
        delete next[stepId];
        return next;
      });
      toast.success("Usunięto daty zadania");
      setDatePickerStepId(null);
    } catch {
      toast.error("Błąd usuwania dat");
    } finally {
      setMutatingId(null);
    }
  }




  const monthGroups = useMemo(() => {
    const groups: { label: string; count: number }[] = [];
    for (const day of days) {
      const d = new Date(day.dateStr + "T00:00:00");
      const label = d.toLocaleDateString("pl-PL", { month: "long", year: "numeric" });
      if (groups.length > 0 && groups[groups.length - 1].label === label) groups[groups.length - 1].count++;
      else groups.push({ label, count: 1 });
    }
    return groups;
  }, [days]);

  const handleBarMouseDown = useCallback((e: React.MouseEvent, type: DragState["type"], step: Step) => {
    const dates = localDates[step._id];
    if (!dates) return;
    setDrag({ type, stepId: step._id, startX: e.clientX, currentX: e.clientX, initialStart: dates.start, initialEnd: dates.end });
  }, [localDates]);

  useEffect(() => {
    if (!drag) return;
    
    const initialDrag = drag;
    const onMove = (e: MouseEvent) => {
      const delta = Math.round((e.clientX - initialDrag.startX) / dayWidth);
      let ns = initialDrag.initialStart, ne = initialDrag.initialEnd;
      if (initialDrag.type === "move") { ns = addDays(initialDrag.initialStart, delta); ne = addDays(initialDrag.initialEnd, delta); }
      else if (initialDrag.type === "resize-start") { ns = addDays(initialDrag.initialStart, delta); if (ns > ne) ns = ne; }
      else { ne = addDays(initialDrag.initialEnd, delta); if (ne < ns) ne = ns; }
      
      setDrag(prev => prev ? { ...prev, currentX: e.clientX } : null);
      setLocalDates(prev => ({ ...prev, [initialDrag.stepId]: { start: ns, end: ne } }));
    };
    
    const onUp = (upEv: MouseEvent) => {
      setDrag(prev => {
        if (!prev) return null;
        const totalMovedPixels = Math.abs(upEv.clientX - prev.startX);

        // Jeśli mysz przesunęła się o mniej niż 5px – to był klik w kafelek
        if (totalMovedPixels < 5) {
          const stepToOpen = steps.find(s => s._id === prev.stepId);
          if (stepToOpen) {
            setTimeout(() => openDatePicker(stepToOpen), 10);
          }
          return null;
        }

        const finalDelta = Math.round((upEv.clientX - prev.startX) / dayWidth);
        let ns = prev.initialStart, ne = prev.initialEnd;
        if (prev.type === "move") { ns = addDays(prev.initialStart, finalDelta); ne = addDays(prev.initialEnd, finalDelta); }
        else if (prev.type === "resize-start") { ns = addDays(prev.initialStart, finalDelta); if (ns > ne) ns = ne; }
        else { ne = addDays(prev.initialEnd, finalDelta); if (ne < ns) ne = ns; }
        
        if (ns !== prev.initialStart || ne !== prev.initialEnd) {
           setMutatingId(prev.stepId);
           updateDates({ id: prev.stepId, startDate: ns, endDate: ne })
             .catch(() => {
               toast.error("Błąd aktualizacji dat");
               setLocalDates(l => ({ ...l, [prev.stepId]: { start: prev.initialStart, end: prev.initialEnd } }));
             })
             .finally(() => setMutatingId(null));
        }
        return null;
      });
    };
    
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.stepId]);

  // ── Handlers
  async function handleAddTask() {
    const t = newTitle.trim();
    if (!t) { setIsAddRowActive(false); setAddingParentId(null); return; }
    try {
      await addStepMut({ orderId, title: t, parentId: addingParentId ?? undefined });
      setNewTitle("");
      setTimeout(() => newInputRef.current?.focus(), 30);
    } catch { toast.error("Błąd dodawania zadania"); }
  }

  async function handleToggleDone(step: Step) {
    try { await setDone({ id: step._id, done: !step.done }); }
    catch { toast.error("Błąd aktualizacji"); }
  }

  async function handleRemove(stepId: Id<"orderPreProdSteps">) {
    try { await removeStep({ id: stepId }); }
    catch { toast.error("Błąd usuwania zadania"); }
  }

  async function commitTitle(step: Step) {
    const t = editTitle.trim();
    if (t && t !== step.title) { try { await updateTitle({ id: step._id, title: t }); } catch { toast.error("Błąd zapisu"); } }
    setEditingId(null);
  }

  async function handleToggleAssignee(step: Step, userId: Id<"users">) {
    const currentIds = getStepAssigneeIds(step);
    const newIds = currentIds.includes(userId)
      ? currentIds.filter(id => id !== userId)
      : [...currentIds, userId];
    try {
      await setAssigneeIds({ id: step._id, assigneeIds: newIds });
    } catch {
      toast.error("Błąd przypisania osoby");
    }
  }

  async function handleQuickDate(step: Step) {
    const start = today;
    const end = addDays(start, 2);
    try { await updateDates({ id: step._id, startDate: start, endDate: end }); toast.success("Ustawiono daty — przesuń na osi czasu"); }
    catch { toast.error("Błąd ustawiania dat"); }
  }

  // ── Flat rows (tree → flat with depth info)
  const flatRows = useMemo(() => buildFlatRows(steps, filterUserId), [steps, filterUserId]);

  // ── Bar position calculator (for SVG dependency lines)
  function getBarRect(stepId: Id<"orderPreProdSteps">, rowIdx: number) {
    const dates = localDates[stepId];
    if (!dates) return null;
    const startIdx = days.findIndex(d => d.dateStr === dates.start);
    const endIdx = days.findIndex(d => d.dateStr === dates.end);
    if (startIdx === -1) return null;
    const ei = endIdx === -1 ? startIdx : endIdx;

    let left = startIdx * dayWidth + 3;
    let right = (ei + 1) * dayWidth - 3;

    if (drag && drag.stepId === stepId) {
       const pixelDelta = drag.currentX - drag.startX;
       const deltaDays = Math.round(pixelDelta / dayWidth);
       const smoothOffset = pixelDelta - (deltaDays * dayWidth);

       if (drag.type === "move") {
         left += smoothOffset;
         right += smoothOffset;
       } else if (drag.type === "resize-start") {
         left += smoothOffset;
       } else if (drag.type === "resize-end") {
         right += smoothOffset;
       }
    }

    return {
      left,
      right,
      centerY: rowIdx * ROW_HEIGHT + ROW_HEIGHT / 2,
    };
  }

  // ── SVG dependency lines data
  const depLines = useMemo(() => {
    const lines: { x1: number; y1: number; x2: number; y2: number; reverse: boolean }[] = [];
    for (let i = 0; i < flatRows.length; i++) {
      const { step, parentStep } = flatRows[i];
      if (!parentStep) continue;
      const parentIdx = flatRows.findIndex(r => r.step._id === parentStep._id);
      if (parentIdx === -1) continue;
      const parentRect = getBarRect(parentStep._id, parentIdx);
      const childRect = getBarRect(step._id, i);
      if (!parentRect || !childRect) continue;

      // If child is to the left of parent's right edge → connect right-to-right
      const reverse = childRect.left < parentRect.right - 8;
      lines.push({
        x1: parentRect.right,
        y1: parentRect.centerY,
        x2: reverse ? childRect.right : childRect.left,
        y2: childRect.centerY,
        reverse,
      });
    }
    return lines;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flatRows, localDates, days]);

  const filterUser = filterUserId ? usersMap.get(filterUserId) : null;
  const totalTimelineHeight = (flatRows.length + (isAddRowActive ? 1 : 0)) * ROW_HEIGHT;

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 1100, background: "rgba(0,0,0,0.75)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center" }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ width: "calc(100vw - 48px)", height: "calc(100vh - 48px)", background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderRadius: 12, overflow: "hidden", display: "flex", flexDirection: "column", boxShadow: "0 24px 80px rgba(0,0,0,0.7)" }}>

        {/* ── Header ── */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 18px", background: "var(--bg-surface)", borderBottom: "1px solid var(--bg-elevated)", flexShrink: 0, zIndex: 50, position: "relative" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Calendar size={16} style={{ color: PRIMARY }} />
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)" }}>Zadania</span>
            <span style={{ fontSize: 11, color: "var(--border-subtle)" }}>·</span>
            <span style={{ fontSize: 13, color: PRIMARY, fontWeight: 700 }}>#{orderNumber}</span>
            <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{clientName}</span>
            <span style={{ fontSize: 10, color: "var(--text-muted)", background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 10, padding: "1px 7px", fontWeight: 600 }}>
              {flatRows.length} {flatRows.length === 1 ? "zadanie" : "zadań"}
            </span>
          </div>

          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
            {/* Timeline nav */}
            <button type="button" onClick={() => { if (timelineRef.current) timelineRef.current.scrollLeft -= 14 * dayWidth; }} style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "5px 8px", cursor: "pointer", color: "var(--text-secondary)" }}><ChevronLeft size={14} /></button>
            <button type="button" onClick={scrollToToday} style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "5px 10px", cursor: "pointer", color: "var(--text-secondary)", fontSize: 11, fontWeight: 600 }}>Dziś</button>
            <button type="button" onClick={() => { if (timelineRef.current) timelineRef.current.scrollLeft += 14 * dayWidth; }} style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "5px 8px", cursor: "pointer", color: "var(--text-secondary)" }}><ChevronRight size={14} /></button>

            <div style={{ width: 1, height: 20, background: "var(--border-subtle)" }} />

            {/* Zoom controls */}
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <button type="button" onClick={() => zoomTo(dayWidth - ZOOM_STEP)}
                disabled={dayWidth <= ZOOM_MIN}
                style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "5px 9px", cursor: dayWidth <= ZOOM_MIN ? "not-allowed" : "pointer", color: dayWidth <= ZOOM_MIN ? "#374151" : "var(--text-secondary)", fontSize: 15, lineHeight: 1, fontWeight: 700 }}
                title="Oddal (Ctrl+Scroll)">−</button>
              <button type="button" onClick={() => zoomTo(DAY_WIDTH_DEFAULT)}
                style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "5px 8px", cursor: "pointer", color: dayWidth === DAY_WIDTH_DEFAULT ? PRIMARY : "var(--text-muted)", fontSize: 10, fontWeight: 700, minWidth: 38, textAlign: "center" }}
                title="Resetuj zoom">{Math.round((dayWidth / DAY_WIDTH_DEFAULT) * 100)}%</button>
              <button type="button" onClick={() => zoomTo(dayWidth + ZOOM_STEP)}
                disabled={dayWidth >= ZOOM_MAX}
                style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "5px 9px", cursor: dayWidth >= ZOOM_MAX ? "not-allowed" : "pointer", color: dayWidth >= ZOOM_MAX ? "#374151" : "var(--text-secondary)", fontSize: 15, lineHeight: 1, fontWeight: 700 }}
                title="Przybliż (Ctrl+Scroll)">+</button>
            </div>

            <div style={{ width: 1, height: 20, background: "var(--border-subtle)" }} />

            {/* User filter */}
            <div style={{ position: "relative" }}>
              <button type="button" onClick={() => setShowUserFilter(p => !p)}
                style={{ display: "flex", alignItems: "center", gap: 6, background: filterUserId ? `${PRIMARY}22` : "var(--bg-elevated)", color: filterUserId ? PRIMARY : "var(--text-muted)", border: `1px solid ${filterUserId ? PRIMARY + "55" : "var(--border-subtle)"}`, borderRadius: 6, padding: "5px 10px", cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
                <Filter size={12} />
                {filterUser ? filterUser.name : "Filtruj osobę"}
              </button>
              {showUserFilter && (
                <div style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 9999, background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: 8, padding: "6px 0", minWidth: 200, boxShadow: "0 8px 24px rgba(0,0,0,0.6)" }} onClick={e => e.stopPropagation()}>
                  <div style={{ padding: "4px 10px 6px", fontSize: 10, color: "var(--text-muted)", fontWeight: 600, borderBottom: "1px solid var(--border-default)" }}>Filtruj po osobie</div>
                  <button type="button" onClick={() => { setFilterUserId(null); setShowUserFilter(false); }}
                    style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "7px 10px", background: !filterUserId ? `${PRIMARY}11` : "none", border: "none", cursor: "pointer", color: !filterUserId ? PRIMARY : "var(--text-muted)", fontSize: 11, fontWeight: !filterUserId ? 700 : 400, textAlign: "left" }}>
                    Wszystkie osoby
                  </button>
                  {allUsers.map((u: any) => {
                    const color = getUserColor(u._id);
                    const isActive = filterUserId === u._id;
                    return (
                      <button key={u._id} type="button" onClick={() => { setFilterUserId(u._id); setShowUserFilter(false); }}
                        style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "7px 10px", background: isActive ? `${PRIMARY}11` : "none", border: "none", cursor: "pointer", color: isActive ? PRIMARY : "var(--text-secondary)", fontSize: 11, fontWeight: isActive ? 700 : 400, textAlign: "left" }}>
                        <span style={{ width: 22, height: 22, borderRadius: "50%", background: `${color}22`, color, fontSize: 8, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                          {u.name?.split(" ").map((w: string) => w[0]).join("").slice(0, 2).toUpperCase()}
                        </span>
                        {u.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={{ width: 1, height: 20, background: "var(--border-subtle)" }} />

            <button type="button" onClick={() => activateAddRow()}
              style={{ display: "flex", alignItems: "center", gap: 6, background: `rgba(212,29,60,0.1)`, color: PRIMARY, border: `1px solid rgba(212,29,60,0.3)`, borderRadius: 6, padding: "5px 12px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}
              onMouseEnter={e => { e.currentTarget.style.background = PRIMARY; e.currentTarget.style.color = "#fff"; }}
              onMouseLeave={e => { e.currentTarget.style.background = "rgba(212,29,60,0.1)"; e.currentTarget.style.color = PRIMARY; }}>
              <Plus size={13} /> Dodaj zadanie
            </button>

            <button type="button" onClick={() => { onClose(); router.push(`/admin/zlecenia/${orderId}`); }}
              style={{ display: "flex", alignItems: "center", gap: 6, background: "var(--bg-elevated)", color: "var(--text-muted)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "5px 12px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}
              onMouseEnter={e => { e.currentTarget.style.color = "var(--text-secondary)"; }}
              onMouseLeave={e => { e.currentTarget.style.color = "var(--text-muted)"; }}>
              <ExternalLink size={13} /> Otwórz zlecenie
            </button>

            <button type="button" onClick={onClose}
              style={{ background: "transparent", border: "none", cursor: "pointer", color: "var(--text-muted)", padding: 4 }}
              onMouseEnter={e => { e.currentTarget.style.color = "#f85149"; }}
              onMouseLeave={e => { e.currentTarget.style.color = "var(--text-muted)"; }}>
              <X size={18} />
            </button>
          </div>
        </div>

        {/* ── Body ── */}
        <div style={{ flex: 1, overflow: "hidden", display: "flex" }} onClick={() => { setAssigneeDropId(null); setShowUserFilter(false); setDatePickerStepId(null); }}>

          {/* ── Left column ── */}
          <div style={{ width: LEFT_COL, flexShrink: 0, borderRight: "1px solid var(--bg-elevated)", display: "flex", flexDirection: "column", overflow: "hidden", background: "var(--bg-base)" }}>
            <div style={{ height: HEADER_H * 2, borderBottom: "1px solid var(--bg-elevated)", background: "var(--bg-base)", display: "flex", alignItems: "flex-end", padding: "0 16px 8px" }}>
              <span style={{ fontSize: 10, color: "var(--text-muted)", fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase" }}>Zadanie</span>
            </div>

            <div style={{ flex: 1, overflowY: "auto" }}>
              {flatRows.map((row, index) => {
                const { step, depth, parentStep } = row;
                const dates = localDates[step._id];
                const assignee = step.assigneeId ? usersMap.get(step.assigneeId) : null;
                const color = step.assigneeId ? getUserColor(step.assigneeId) : "#475569";
                const isEditing = editingId === step._id;
                const isOpen = assigneeDropId === step._id;
                const isSubtask = depth > 0;

                return (
                  <div
                    key={step._id}
                    style={{
                      height: ROW_HEIGHT, display: "flex", alignItems: "center", gap: 8,
                      padding: `0 12px 0 ${14 + depth * 18}px`,
                      borderBottom: "1px solid var(--bg-surface)",
                      borderLeft: isSubtask ? "2px solid rgba(255,255,255,0.2)" : "2px solid transparent",
                      background: step.done ? "rgba(63,185,80,0.03)" : index % 2 === 0 ? "var(--bg-base)" : "#0f1318",
                      transition: "background 0.15s",
                      position: "relative",
                    }}
                    onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = "var(--bg-elevated)"; (e.currentTarget as HTMLElement).querySelector(".row-actions")?.setAttribute("style", "display:flex"); }}
                    onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = step.done ? "rgba(63,185,80,0.03)" : index % 2 === 0 ? "var(--bg-base)" : "#0f1318"; }}
                  >
                    {/* Done stripe */}
                    {step.done && <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: isSubtask ? 0 : 3, background: "#3fb950" }} />}

                    {/* Subtask tree connector */}
                    {isSubtask && (
                      <div style={{ position: "absolute", left: 14 + (depth - 1) * 18, top: 0, bottom: "50%", width: 10, borderLeft: "1px dashed rgba(255,255,255,0.4)", borderBottom: "1px dashed rgba(255,255,255,0.4)", borderBottomLeftRadius: 4 }} />
                    )}

                    {/* Checkbox */}
                    <button type="button" onClick={() => handleToggleDone(step)}
                      style={{ background: "none", border: "none", cursor: "pointer", padding: 0, color: step.done ? "#3fb950" : "#475569", flexShrink: 0, display: "flex" }}>
                      {step.done ? <CheckSquare size={isSubtask ? 14 : 16} /> : <Square size={isSubtask ? 14 : 16} />}
                    </button>

                    {/* Title + sub-info */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {isEditing ? (
                        <input autoFocus value={editTitle} onChange={e => setEditTitle(e.target.value)}
                          onBlur={() => commitTitle(step)}
                          onKeyDown={e => { if (e.key === "Enter") commitTitle(step); if (e.key === "Escape") setEditingId(null); }}
                          style={{ width: "100%", background: "var(--bg-surface)", border: `1px solid ${PRIMARY}`, borderRadius: 4, padding: "4px 7px", color: "var(--text-primary)", fontSize: isSubtask ? 12 : 13, outline: "none" }} />
                      ) : (
                        <span onClick={() => { setEditingId(step._id); setEditTitle(step.title); }}
                          style={{ display: "block", fontSize: isSubtask ? 12 : 13, fontWeight: isSubtask ? 400 : 600, color: step.done ? "var(--text-dim)" : isSubtask ? "var(--text-secondary)" : "var(--text-primary)", textDecoration: step.done ? "line-through" : "none", cursor: "text", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                          title={step.title}>
                          {step.title}
                        </span>
                      )}
                      {!isEditing && (
                        <div style={{ marginTop: 2, display: "flex", alignItems: "center" }}>
                          {dates ? (
                            <button
                              type="button"
                              onClick={e => { e.stopPropagation(); openDatePicker(step); }}
                              style={{ background: "none", border: "none", cursor: "pointer", padding: 0, textAlign: "left" }}
                              title="Kliknij, aby zmienić datę zadania"
                            >
                              <span style={{ fontSize: 10, color: PRIMARY, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 3 }}>
                                <Calendar size={10} /> {fmtDate(dates.start)} – {fmtDate(dates.end)} · {getDaysDiff(dates.start, dates.end) + 1}d
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={e => { e.stopPropagation(); openDatePicker(step); }}
                              style={{ background: "rgba(212,29,60,0.08)", border: `1px dashed ${PRIMARY}88`, borderRadius: 4, color: PRIMARY, fontSize: 10, fontWeight: 600, padding: "2px 7px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4 }}
                              title="Dodaj daty realizacji dla tego zadania / podzadania"
                            >
                              <Calendar size={10} /> + Dodaj daty
                            </button>
                          )}
                        </div>
                      )}



                    </div>

                    {/* Assignees */}
                    {(() => {
                      const assigneeIds = getStepAssigneeIds(step);
                      const assignees = assigneeIds.map(id => usersMap.get(id)).filter(Boolean);
                      return (
                        <div style={{ position: "relative", flexShrink: 0, zIndex: isOpen ? 210 : 1 }}>
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); setAssigneeDropId(prev => prev === step._id ? null : step._id); }}
                            title={assignees.map(a => a?.name).join(", ") || "Przypisz osoby"}
                            style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", alignItems: "center" }}
                          >
                            {assignees.length === 0 ? (
                              <span style={{ width: 24, height: 24, borderRadius: "50%", border: "2px dashed var(--border-subtle)", background: "var(--bg-surface)", color: "#475569", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                <User size={10} />
                              </span>
                            ) : (
                              <div style={{ display: "flex", alignItems: "center", marginLeft: -4 }}>
                                {assignees.slice(0, 3).map((u, i) => {
                                  const c = getUserColor(u!._id);
                                  return (
                                    <span
                                      key={u!._id}
                                      style={{
                                        width: 24,
                                        height: 24,
                                        borderRadius: "50%",
                                        border: `2px solid ${c}88`,
                                        background: `${c}22`,
                                        color: c,
                                        fontSize: 8,
                                        fontWeight: 800,
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        marginLeft: i > 0 ? -8 : 0,
                                        boxShadow: "0 0 0 2px var(--bg-base)",
                                      }}
                                    >
                                      {u!.name?.split(" ").map((w: string) => w[0]).join("").slice(0, 2).toUpperCase()}
                                    </span>
                                  );
                                })}
                                {assignees.length > 3 && (
                                  <span style={{ fontSize: 9, color: "var(--text-muted)", fontWeight: 700, marginLeft: 4 }}>
                                    +{assignees.length - 3}
                                  </span>
                                )}
                              </div>
                            )}
                          </button>

                          {isOpen && (
                            <div style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 9999, background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: 8, padding: "6px 0", minWidth: 210, boxShadow: "0 12px 32px rgba(0,0,0,0.7)" }} onClick={e => e.stopPropagation()}>
                              <div style={{ padding: "4px 10px 6px", fontSize: 10, color: "var(--text-muted)", fontWeight: 600, borderBottom: "1px solid var(--border-default)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                <span>Przypisz osoby</span>
                                <span style={{ fontSize: 9, color: PRIMARY, fontWeight: 700 }}>{assigneeIds.length} wybrano</span>
                              </div>
                              {allUsers.map((u: any) => {
                                const isAssigned = assigneeIds.includes(u._id);
                                const color = getUserColor(u._id);
                                return (
                                  <button
                                    key={u._id}
                                    type="button"
                                    onClick={() => handleToggleAssignee(step, u._id)}
                                    style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "7px 10px", background: isAssigned ? `${PRIMARY}15` : "none", border: "none", cursor: "pointer", color: isAssigned ? PRIMARY : "var(--text-secondary)", fontSize: 11, textAlign: "left" }}
                                  >
                                    <span style={{ width: 14, height: 14, borderRadius: 3, border: `1px solid ${isAssigned ? PRIMARY : "#475569"}`, background: isAssigned ? PRIMARY : "transparent", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 10, fontWeight: 800 }}>
                                      {isAssigned ? "✓" : ""}
                                    </span>
                                    <span style={{ width: 22, height: 22, borderRadius: "50%", background: `${color}22`, color, fontSize: 8, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                                      {u.name?.split(" ").map((w: string) => w[0]).join("").slice(0, 2).toUpperCase()}
                                    </span>
                                    <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Add subtask button (available for all tasks) */}
                    <button type="button"
                      onClick={e => { e.stopPropagation(); activateAddRow(step._id); }}
                      title="Dodaj podzadanie"
                      style={{ background: "none", border: "none", cursor: "pointer", color: "#374151", padding: 0, flexShrink: 0 }}
                      onMouseEnter={e => { e.currentTarget.style.color = PRIMARY; }}
                      onMouseLeave={e => { e.currentTarget.style.color = "#374151"; }}>
                      <GitBranch size={12} />
                    </button>

                    {/* Delete */}
                    <button type="button" onClick={() => handleRemove(step._id)}
                      style={{ background: "none", border: "none", cursor: "pointer", color: "#374151", padding: 0, flexShrink: 0 }}
                      onMouseEnter={e => { e.currentTarget.style.color = "#f85149"; }}
                      onMouseLeave={e => { e.currentTarget.style.color = "#374151"; }}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}

              {/* Always-visible add row */}
              <div
                style={{ height: ROW_HEIGHT, display: "flex", alignItems: "center", gap: 10, padding: "0 14px", borderBottom: "1px solid var(--bg-surface)", background: isAddRowActive ? `rgba(212,29,60,0.04)` : "transparent", cursor: isAddRowActive ? "default" : "pointer", transition: "background 0.15s" }}
                onClick={() => { if (!isAddRowActive) activateAddRow(); }}
                onMouseEnter={e => { if (!isAddRowActive) (e.currentTarget as HTMLElement).style.background = "rgba(212,29,60,0.02)"; }}
                onMouseLeave={e => { if (!isAddRowActive) (e.currentTarget as HTMLElement).style.background = "transparent"; }}
              >
                <span style={{ color: isAddRowActive ? PRIMARY : "#374151", flexShrink: 0, display: "flex" }}><Plus size={14} /></span>
                {isAddRowActive ? (
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 3 }}>
                    {addingParentId && (
                      <span style={{ fontSize: 9, color: PRIMARY, fontWeight: 600 }}>
                        Podzadanie: {steps.find(s => s._id === addingParentId)?.title ?? ""}
                      </span>
                    )}
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <input ref={newInputRef} value={newTitle} onChange={e => setNewTitle(e.target.value)}
                        placeholder={addingParentId ? "Nazwa podzadania…" : "Nazwa zadania… (Enter)"}
                        onBlur={() => { if (!newTitle.trim()) { setIsAddRowActive(false); setAddingParentId(null); } }}
                        onKeyDown={e => { if (e.key === "Enter") void handleAddTask(); if (e.key === "Escape") { setIsAddRowActive(false); setNewTitle(""); setAddingParentId(null); } }}
                        style={{ flex: 1, background: "transparent", border: "none", borderBottom: `1px solid ${PRIMARY}`, color: "var(--text-primary)", fontSize: 13, padding: "2px 0", outline: "none" }} />
                      <button type="button" onMouseDown={e => { e.preventDefault(); void handleAddTask(); }}
                        style={{ background: PRIMARY, border: "none", borderRadius: 4, color: "#fff", fontSize: 10, fontWeight: 700, padding: "3px 9px", cursor: "pointer", flexShrink: 0 }}>Dodaj</button>
                      <button type="button" onMouseDown={e => { e.preventDefault(); setIsAddRowActive(false); setNewTitle(""); setAddingParentId(null); }}
                        style={{ background: "none", border: "none", cursor: "pointer", color: "#475569", flexShrink: 0, padding: 2 }}><X size={12} /></button>
                    </div>
                  </div>
                ) : (
                  <span style={{ fontSize: 13, color: "#374151", userSelect: "none" }}>Dodaj zadanie…</span>
                )}
              </div>
            </div>
          </div>

          {/* ── Timeline ── */}
          <div
            ref={timelineRef}
            onMouseDown={handleTimelineMouseDown}
            style={{
              flex: 1,
              overflow: "auto",
              position: "relative",
              cursor: isPanning ? "grabbing" : drag ? "default" : "grab",
              userSelect: isPanning ? "none" : "auto",
            }}
          >
            <div style={{ minWidth: days.length * dayWidth, position: "relative" }}>

              {/* Month row */}
              <div style={{ display: "flex", height: HEADER_H, background: "var(--bg-base)", borderBottom: "1px solid var(--bg-elevated)", position: "sticky", top: 0, zIndex: 20 }}>
                {monthGroups.map((g, i) => (
                  <div key={i} style={{ width: g.count * dayWidth, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 10px", borderRight: "1px solid var(--border-default)" }}>
                    <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 700, textTransform: "capitalize" }}>{g.label}</span>
                  </div>
                ))}
              </div>

              {/* Day row */}
              <div style={{ display: "flex", height: HEADER_H, background: "var(--bg-base)", borderBottom: "1px solid var(--bg-elevated)", position: "sticky", top: HEADER_H, zIndex: 20 }}>
                {days.map(day => (
                  <div key={day.dateStr} style={{ width: dayWidth, flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", borderRight: "1px solid var(--bg-elevated)", background: day.isToday ? `${PRIMARY}12` : day.isWeekend ? "rgba(255,255,255,0.01)" : "transparent" }}>
                    <span style={{ fontSize: 9, color: day.isToday ? PRIMARY : day.isWeekend ? "#374151" : "var(--text-muted)", fontWeight: 700 }}>{day.label}</span>
                    <span style={{ fontSize: 12, color: day.isToday ? PRIMARY : day.isWeekend ? "#475569" : "var(--text-secondary)", fontWeight: day.isToday ? 800 : 400 }}>{day.dayNum}</span>
                  </div>
                ))}
              </div>

              {/* Rows + SVG overlay wrapper */}
              <div style={{ position: "relative" }}>

                {/* Task rows */}
                {flatRows.map((row, index) => {
                  const { step, depth } = row;
                  const dates = localDates[step._id];
                  const isSubtask = depth > 0;

                  let barLeft = 0, barWidth = 0;
                  if (dates) {
                    const si = days.findIndex(d => d.dateStr === dates.start);
                    const ei = days.findIndex(d => d.dateStr === dates.end);
                    if (si !== -1) {
                      barLeft = si * dayWidth + 3;
                      let right = ((ei !== -1 ? ei : si) + 1) * dayWidth - 3;

                      if (drag && drag.stepId === step._id) {
                         const pixelDelta = drag.currentX - drag.startX;
                         const deltaDays = Math.round(pixelDelta / dayWidth);
                         const smoothOffset = pixelDelta - (deltaDays * dayWidth);

                         if (drag.type === "move") {
                           barLeft += smoothOffset;
                           right += smoothOffset;
                         } else if (drag.type === "resize-start") {
                           barLeft += smoothOffset;
                         } else if (drag.type === "resize-end") {
                           right += smoothOffset;
                         }
                      }
                      barWidth = right - barLeft;
                    }
                  }

                  const barH = isSubtask ? BAR_H_SUB : BAR_H;
                  const barTop = isSubtask ? BAR_TOP_SUB : BAR_TOP;
                  const isMutating = mutatingId === step._id;

                  return (
                    <div key={step._id} style={{ display: "flex", position: "relative", height: ROW_HEIGHT, borderBottom: "1px solid var(--bg-surface)", background: step.done ? "rgba(63,185,80,0.02)" : index % 2 === 0 ? "var(--bg-base)" : "#0f1318" }}>
                      {days.map(day => (
                        <div key={day.dateStr} style={{ width: dayWidth, flexShrink: 0, height: ROW_HEIGHT, borderRight: day.isWeekend ? "1px solid var(--bg-elevated)" : "1px solid var(--bg-surface)", background: day.isToday ? `${PRIMARY}05` : day.isWeekend ? "rgba(255,255,255,0.015)" : "transparent" }} />
                      ))}

                      {/* Bar */}
                      {dates && barWidth > 0 && (
                        <div
                          data-bar="true"
                          style={{ position: "absolute", left: barLeft, top: barTop, width: barWidth, height: barH, background: step.done ? "linear-gradient(135deg,rgba(63,185,80,0.22),rgba(63,185,80,0.12))" : isSubtask ? `linear-gradient(135deg,rgba(212,29,60,0.22),rgba(212,29,60,0.12))` : `linear-gradient(135deg,rgba(212,29,60,0.32),rgba(212,29,60,0.18))`, border: `1px solid ${step.done ? "#3fb95066" : PRIMARY + (isSubtask ? "44" : "77")}`, borderRadius: isSubtask ? 5 : 7, cursor: "grab", opacity: isMutating ? 0.5 : 1, transition: "opacity 0.15s", display: "flex", flexDirection: "column", justifyContent: "center", userSelect: "none", overflow: "hidden", boxShadow: step.done ? "0 2px 8px rgba(63,185,80,0.14)" : `0 2px 8px rgba(212,29,60,${isSubtask ? "0.12" : "0.22"})` }}
                          onMouseDown={e => handleBarMouseDown(e, "move", step)}
                          onClick={e => {
                            e.stopPropagation();
                            openDatePicker(step);
                          }}
                        >
                          {/* Resize left */}
                          <div style={{ position: "absolute", left: 0, top: 0, width: 8, height: "100%", cursor: "ew-resize" }} onMouseDown={e => { e.stopPropagation(); handleBarMouseDown(e, "resize-start", step); }} />

                          {/* Bar content */}
                          <div style={{ padding: "0 10px 0 12px", display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                            {/* Title row */}
                            <span style={{ fontSize: isSubtask ? 11 : 13, color: step.done ? "#3fb950" : "var(--text-primary)", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {step.done ? "✓ " : ""}{step.title}
                            </span>
                            {/* Date + duration row */}
                            <span style={{ fontSize: 10, color: step.done ? "#3fb95099" : `${PRIMARY}cc`, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                              {fmtDate(dates.start)} → {fmtDate(dates.end)} · {getDaysDiff(dates.start, dates.end) + 1}d
                            </span>
                            {/* Assignee row (only on parent bars with enough space) */}
                            {!isSubtask && (() => {
                              const aIds = getStepAssigneeIds(step);
                              const aNames = aIds.map(id => usersMap.get(id)?.name).filter(Boolean);
                              if (aNames.length === 0) return null;
                              return (
                                <span style={{ fontSize: 10, color: `${PRIMARY}ee`, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                  👤 {aNames.join(", ")}
                                </span>
                              );
                            })()}
                          </div>

                          {/* Resize right */}
                          <div style={{ position: "absolute", right: 0, top: 0, width: 8, height: "100%", cursor: "ew-resize" }} onMouseDown={e => { e.stopPropagation(); handleBarMouseDown(e, "resize-end", step); }} />
                        </div>
                      )}

                      {/* No-date button positioned at TODAY'S COLUMN */}
                      {!dates && (() => {
                        const todayIdx = days.findIndex(d => d.dateStr === today);
                        const noDateLeft = todayIdx !== -1 ? todayIdx * dayWidth + 4 : 10;
                        return (
                          <div style={{ position: "absolute", left: noDateLeft, top: barTop, height: barH, display: "flex", alignItems: "center", zIndex: 10 }}>
                            <button
                              type="button"
                              onClick={e => { e.stopPropagation(); openDatePicker(step); }}
                              style={{ background: "var(--bg-surface)", border: `1px dashed ${PRIMARY}`, borderRadius: 6, color: PRIMARY, fontSize: 11, fontWeight: 600, padding: "5px 12px", cursor: "pointer", boxShadow: "0 4px 12px rgba(0,0,0,0.6)", display: "flex", alignItems: "center", gap: 6, transition: "all 0.15s" }}
                              onMouseEnter={e => { e.currentTarget.style.background = PRIMARY; e.currentTarget.style.color = "#fff"; }}
                              onMouseLeave={e => { e.currentTarget.style.background = "var(--bg-surface)"; e.currentTarget.style.color = PRIMARY; }}
                              title="Kliknij, aby przypisać datę realizacji"
                            >
                              <Calendar size={12} /> + Ustaw datę
                            </button>
                          </div>
                        );
                      })()}

                    </div>
                  );
                })}

                {/* Add row placeholder */}
                {isAddRowActive && (
                  <div style={{ height: ROW_HEIGHT, display: "flex", alignItems: "center", borderBottom: "1px solid var(--bg-surface)", background: `rgba(212,29,60,0.02)` }}>
                    {days.map(day => <div key={day.dateStr} style={{ width: dayWidth, flexShrink: 0, height: ROW_HEIGHT, borderRight: day.isWeekend ? "1px solid var(--bg-elevated)" : "1px solid var(--bg-surface)", background: day.isWeekend ? "rgba(255,255,255,0.015)" : "transparent" }} />)}
                  </div>
                )}

                {/* ── SVG dependency lines ── */}
                {depLines.length > 0 && (
                  <svg
                    style={{ position: "absolute", top: 0, left: 0, width: days.length * dayWidth, height: totalTimelineHeight, pointerEvents: "none", zIndex: 15, overflow: "visible" }}
                  >
                    <defs>
                      <marker id="arrowhead" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
                        <path d="M0,0 L0,6 L6,3 z" fill="rgba(255,255,255,0.75)" />
                      </marker>
                      <marker id="arrowhead-left" markerWidth="6" markerHeight="6" refX="1" refY="3" orient="auto">
                        <path d="M6,0 L6,6 L0,3 z" fill="rgba(255,255,255,0.75)" />
                      </marker>
                    </defs>
                    {depLines.map((line, i) => {
                      // For normal (left-to-right) lines: curve right then sweep left to target
                      // For reversed (right-to-right) lines: both anchors bow outward to the right
                      let d: string;
                      const span = Math.abs(line.x2 - line.x1);
                      const bow = Math.max(32, span * 0.35);
                      if (line.reverse) {
                        // Both endpoints point right → control points go further right
                        const cx1 = line.x1 + bow;
                        const cx2 = line.x2 + bow;
                        d = `M${line.x1},${line.y1} C${cx1},${line.y1} ${cx2},${line.y2} ${line.x2},${line.y2}`;
                      } else {
                        const cx1 = line.x1 + bow;
                        const cx2 = line.x2 - bow;
                        d = `M${line.x1},${line.y1} C${cx1},${line.y1} ${cx2},${line.y2} ${line.x2},${line.y2}`;
                      }
                      return (
                        <path
                          key={i}
                          d={d}
                          stroke="rgba(255,255,255,0.75)"
                          strokeWidth={2}
                          strokeDasharray="7,4"
                          fill="none"
                          markerEnd={line.reverse ? "url(#arrowhead-left)" : "url(#arrowhead)"}
                        />
                      );
                    })}
                  </svg>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Small Date Edit Modal ── */}
      {datePickerStepId && (() => {
        const stepToEdit = steps.find(s => s._id === datePickerStepId);
        if (!stepToEdit) return null;
        const currentDates = localDates[stepToEdit._id];
        const parentStep = stepToEdit.parentId ? steps.find(s => s._id === stepToEdit.parentId) : null;
        const daysDiff = tempStartDate && tempEndDate ? getDaysDiff(tempStartDate, tempEndDate) + 1 : 0;

        return (
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: "rgba(0, 0, 0, 0.75)",
              backdropFilter: "blur(4px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 99999,
            }}
            onClick={() => setDatePickerStepId(null)}
          >
            <div
              style={{
                background: "var(--bg-surface)",
                border: `1px solid ${PRIMARY}bb`,
                borderRadius: 12,
                padding: 20,
                width: 380,
                boxShadow: "0 20px 50px rgba(0,0,0,0.85)",
                display: "flex",
                flexDirection: "column",
                gap: 16,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.5px", color: PRIMARY, display: "flex", alignItems: "center", gap: 6 }}>
                    <Calendar size={14} /> Edycja terminu realizacji
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "#ffffff", marginTop: 4 }}>
                    {stepToEdit.title}
                  </div>
                  {parentStep && (
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
                      W ramach: <strong style={{ color: "var(--text-secondary)" }}>{parentStep.title}</strong>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setDatePickerStepId(null)}
                  style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: 4, borderRadius: 4 }}
                >
                  <X size={18} />
                </button>
              </div>

              {/* Form inputs */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                  Początek:
                  <input
                    type="date"
                    value={tempStartDate}
                    onChange={(e) => setTempStartDate(e.target.value)}
                    onClick={(e) => { try { (e.currentTarget as any).showPicker?.(); } catch {} }}
                    style={{
                      background: "var(--bg-base)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: 6,
                      padding: "8px 10px",
                      color: "var(--text-primary)",
                      colorScheme: "dark",
                      fontSize: 12,
                      fontWeight: 600,
                      outline: "none",
                      cursor: "pointer",
                    }}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
                  Koniec:
                  <input
                    type="date"
                    value={tempEndDate}
                    onChange={(e) => setTempEndDate(e.target.value)}
                    onClick={(e) => { try { (e.currentTarget as any).showPicker?.(); } catch {} }}
                    style={{
                      background: "var(--bg-base)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: 6,
                      padding: "8px 10px",
                      color: "var(--text-primary)",
                      colorScheme: "dark",
                      fontSize: 12,
                      fontWeight: 600,
                      outline: "none",
                      cursor: "pointer",
                    }}
                  />
                </label>
              </div>

              {/* Duration badge */}
              {daysDiff > 0 && (
                <div style={{ fontSize: 11, color: "var(--text-muted)", background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 6, padding: "6px 10px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span>Czas trwania:</span>
                  <strong style={{ color: PRIMARY, fontWeight: 700 }}>{daysDiff} {daysDiff === 1 ? "dzień" : "dni"}</strong>
                </div>
              )}

              {/* Quick Presets */}
              <div>
                <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 6 }}>
                  Szybki wybór okresu:
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button type="button" onClick={() => { setTempStartDate(today); setTempEndDate(today); }} style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "4px 8px", fontSize: 11, color: "var(--text-secondary)", cursor: "pointer" }}>1 dzień</button>
                  <button type="button" onClick={() => { setTempStartDate(today); setTempEndDate(addDays(today, 2)); }} style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "4px 8px", fontSize: 11, color: "var(--text-secondary)", cursor: "pointer" }}>3 dni</button>
                  <button type="button" onClick={() => { setTempStartDate(today); setTempEndDate(addDays(today, 6)); }} style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "4px 8px", fontSize: 11, color: "var(--text-secondary)", cursor: "pointer" }}>7 dni</button>
                  <button type="button" onClick={() => { setTempStartDate(addDays(today, 1)); setTempEndDate(addDays(today, 14)); }} style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "4px 8px", fontSize: 11, color: "var(--text-secondary)", cursor: "pointer" }}>2 tyg.</button>
                  <button type="button" onClick={() => { setTempStartDate(today); setTempEndDate(addDays(today, 29)); }} style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, padding: "4px 8px", fontSize: 11, color: "var(--text-secondary)", cursor: "pointer" }}>30 dni</button>
                </div>
              </div>

              {/* ── Sekcja: Dodaj do Kalendarza ── */}
              <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 12, fontWeight: 700, color: "var(--text-primary)", userSelect: "none" }}>
                  <input
                    type="checkbox"
                    checked={addToCalendar}
                    onChange={(e) => setAddToCalendar(e.target.checked)}
                    style={{ accentColor: PRIMARY, width: 16, height: 16, cursor: "pointer" }}
                  />
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Calendar size={14} style={{ color: "#3b82f6" }} />
                    <span>Dodaj wydarzenie do kalendarza</span>
                  </span>
                </label>

                {addToCalendar && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 4, paddingLeft: 4 }}>
                    {/* Typ kalendarza: Firmowy vs Prywatny */}
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <span style={{ fontSize: 10, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>Typ kalendarza:</span>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => setCalType("company")}
                          style={{
                            flex: 1,
                            background: calType === "company" ? "rgba(59, 130, 246, 0.2)" : "var(--bg-base)",
                            border: `1px solid ${calType === "company" ? "#3b82f6" : "var(--border-subtle)"}`,
                            borderRadius: 6,
                            color: calType === "company" ? "#60a5fa" : "var(--text-muted)",
                            fontSize: 11,
                            fontWeight: 700,
                            padding: "6px 8px",
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                          }}
                        >
                          🏢 Firmowy
                        </button>
                        <button
                          type="button"
                          onClick={() => setCalType("private")}
                          style={{
                            flex: 1,
                            background: calType === "private" ? "rgba(139, 92, 246, 0.2)" : "var(--bg-base)",
                            border: `1px solid ${calType === "private" ? "#8b5cf6" : "var(--border-subtle)"}`,
                            borderRadius: 6,
                            color: calType === "private" ? "#c084fc" : "var(--text-muted)",
                            fontSize: 11,
                            fontWeight: 700,
                            padding: "6px 8px",
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                          }}
                        >
                          🔒 Prywatny
                        </button>
                      </div>
                    </div>

                    {/* Kategoria dla kalendarza firmowego */}
                    {calType === "company" && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <span style={{ fontSize: 10, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>Kategoria:</span>
                        <select
                          value={calCategory}
                          onChange={(e) => setCalCategory(e.target.value)}
                          style={{
                            background: "var(--bg-base)",
                            border: "1px solid var(--border-subtle)",
                            borderRadius: 6,
                            padding: "6px 10px",
                            color: "var(--text-primary)",
                            fontSize: 12,
                            fontWeight: 600,
                            outline: "none",
                          }}
                        >
                          {calendarCategories.length > 0 ? (
                            calendarCategories.map((cat: any) => (
                              <option key={cat.code || cat._id} value={cat.code || cat._id}>
                                {cat.name}
                              </option>
                            ))
                          ) : (
                            <>
                              <option value="montaz">Montaż</option>
                              <option value="pomiary">Pomiary</option>
                              <option value="spotkanie">Spotkanie</option>
                              <option value="inne">Inne</option>
                            </>
                          )}
                        </select>
                      </div>
                    )}

                    {/* Godziny od - do */}
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10, color: "var(--text-muted)", fontWeight: 600 }}>
                        Godzina od:
                        <input
                          type="time"
                          value={calStartTime}
                          onChange={(e) => setCalStartTime(e.target.value)}
                          style={{
                            background: "var(--bg-base)",
                            border: "1px solid var(--border-subtle)",
                            borderRadius: 6,
                            padding: "5px 8px",
                            color: "var(--text-primary)",
                            fontSize: 11,
                            fontWeight: 600,
                            colorScheme: "dark",
                            outline: "none",
                          }}
                        />
                      </label>

                      <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10, color: "var(--text-muted)", fontWeight: 600 }}>
                        Godzina do:
                        <input
                          type="time"
                          value={calEndTime}
                          onChange={(e) => setCalEndTime(e.target.value)}
                          style={{
                            background: "var(--bg-base)",
                            border: "1px solid var(--border-subtle)",
                            borderRadius: 6,
                            padding: "5px 8px",
                            color: "var(--text-primary)",
                            fontSize: 11,
                            fontWeight: 600,
                            colorScheme: "dark",
                            outline: "none",
                          }}
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Actions */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid var(--border-default)", paddingTop: 14, marginTop: 4 }}>
                {currentDates ? (
                  <button
                    type="button"
                    onClick={() => handleClearDates(stepToEdit._id)}
                    style={{ background: "none", border: "1px solid rgba(248, 81, 73, 0.4)", borderRadius: 6, color: "#f85149", fontSize: 11, fontWeight: 600, padding: "6px 12px", cursor: "pointer" }}
                  >
                    Usuń daty
                  </button>
                ) : <div />}

                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setDatePickerStepId(null)}
                    style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)", borderRadius: 6, color: "var(--text-muted)", fontSize: 12, fontWeight: 600, padding: "6px 12px", cursor: "pointer" }}
                  >
                    Anuluj
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveDatePicker(stepToEdit._id)}
                    style={{ background: PRIMARY, border: "none", borderRadius: 6, color: "#fff", fontSize: 12, fontWeight: 700, padding: "6px 16px", cursor: "pointer" }}
                  >
                    Zapisz daty
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
