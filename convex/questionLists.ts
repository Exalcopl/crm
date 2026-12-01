import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query } from "./_generated/server";

type AnswerType = "text" | "boolean" | "number";

const answerTypeValidator = v.union(
  v.literal("text"),
  v.literal("boolean"),
  v.literal("number"),
);

function sanitizeUnits(answerType: AnswerType, units?: string[]) {
  if (answerType !== "number") return undefined;
  if (!units) return [];
  const cleaned = units
    .map((u) => u.trim())
    .filter((u) => u.length > 0)
    .map((u) => u.slice(0, 16));
  const dedup: string[] = [];
  for (const u of cleaned) {
    if (!dedup.includes(u)) dedup.push(u);
  }
  return dedup;
}

// ─── Queries ─────────────────────────────────────────────────────────────────

export const list = query({
  args: {},
  handler: async (ctx) => {
    const lists = await ctx.db.query("questionLists").collect();
    const allItems = await ctx.db.query("questionListItems").collect();

    const itemsByList = new Map<string, typeof allItems>();
    for (const item of allItems) {
      const key = item.listId as unknown as string;
      const arr = itemsByList.get(key) ?? [];
      arr.push(item);
      itemsByList.set(key, arr);
    }

    return lists
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((l) => {
        const items = (itemsByList.get(l._id as unknown as string) ?? []).sort(
          (a, b) => a.order - b.order,
        );
        return {
          ...l,
          questionsCount: items.length,
          activeQuestionsCount: items.filter((i) => i.isActive).length,
          previewItems: items.slice(0, 4).map((i) => ({
            _id: i._id,
            text: i.text,
            answerType: i.answerType,
            isRequired: i.isRequired,
            isActive: i.isActive,
          })),
        };
      });
  },
});

export const listActive = query({
  args: {},
  handler: async (ctx) => {
    const lists = await ctx.db.query("questionLists").collect();
    const allItems = await ctx.db.query("questionListItems").collect();

    const activeCountByList = new Map<string, number>();
    for (const item of allItems) {
      if (!item.isActive) continue;
      const key = item.listId as unknown as string;
      activeCountByList.set(key, (activeCountByList.get(key) ?? 0) + 1);
    }

    return lists
      .filter((l) => l.isActive)
      .sort((a, b) => a.name.localeCompare(b.name, "pl"))
      .map((l) => ({
        _id: l._id,
        name: l.name,
        color: l.color,
        description: l.description,
        activeQuestionsCount:
          activeCountByList.get(l._id as unknown as string) ?? 0,
      }));
  },
});

export const getWithItems = query({
  args: { listId: v.id("questionLists") },
  handler: async (ctx, { listId }) => {
    const listDoc = await ctx.db.get(listId);
    if (!listDoc) return null;
    const items = await ctx.db
      .query("questionListItems")
      .withIndex("by_list", (q) => q.eq("listId", listId))
      .collect();
    items.sort((a, b) => a.order - b.order);
    return { list: listDoc, items };
  },
});

// ─── List CRUD ───────────────────────────────────────────────────────────────

export const createList = mutation({
  args: {
    name: v.string(),
    color: v.string(),
    description: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const name = args.name.trim();
    if (!name) throw new Error("Nazwa listy nie może być pusta");

    const now = Date.now();
    return await ctx.db.insert("questionLists", {
      name,
      color: args.color || "#3b82f6",
      description: args.description?.trim() || undefined,
      isActive: args.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const updateList = mutation({
  args: {
    id: v.id("questionLists"),
    name: v.string(),
    color: v.string(),
    description: v.optional(v.string()),
    isActive: v.boolean(),
  },
  handler: async (ctx, { id, ...fields }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const existing = await ctx.db.get(id);
    if (!existing) throw new Error("Lista pytań nie istnieje");

    const name = fields.name.trim();
    if (!name) throw new Error("Nazwa listy nie może być pusta");

    await ctx.db.patch(id, {
      name,
      color: fields.color || "#3b82f6",
      description: fields.description?.trim() || undefined,
      isActive: fields.isActive,
      updatedAt: Date.now(),
    });
  },
});

export const toggleListActive = mutation({
  args: { id: v.id("questionLists") },
  handler: async (ctx, { id }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const existing = await ctx.db.get(id);
    if (!existing) throw new Error("Lista pytań nie istnieje");

    await ctx.db.patch(id, {
      isActive: !existing.isActive,
      updatedAt: Date.now(),
    });
  },
});

export const removeList = mutation({
  args: { id: v.id("questionLists") },
  handler: async (ctx, { id }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const existing = await ctx.db.get(id);
    if (!existing) throw new Error("Lista pytań nie istnieje");

    const items = await ctx.db
      .query("questionListItems")
      .withIndex("by_list", (q) => q.eq("listId", id))
      .collect();
    for (const item of items) {
      await ctx.db.delete(item._id);
    }

    const answers = await ctx.db
      .query("quoteQuestionAnswers")
      .withIndex("by_list", (q) => q.eq("listId", id))
      .collect();
    for (const a of answers) {
      await ctx.db.delete(a._id);
    }

    // Odepnij usuniętą listę z wycen
    const quotes = await ctx.db.query("quotes").collect();
    for (const quote of quotes) {
      if (quote.questionListIds?.includes(id)) {
        await ctx.db.patch(quote._id, {
          questionListIds: quote.questionListIds.filter((lid) => lid !== id),
        });
      }
    }

    await ctx.db.delete(id);
  },
});

// ─── Question Items CRUD ─────────────────────────────────────────────────────

export const addQuestion = mutation({
  args: {
    listId: v.id("questionLists"),
    text: v.string(),
    answerType: answerTypeValidator,
    units: v.optional(v.array(v.string())),
    isRequired: v.boolean(),
    isActive: v.boolean(),
  },
  handler: async (ctx, args) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const text = args.text.trim();
    if (!text) throw new Error("Treść pytania nie może być pusta");

    const listDoc = await ctx.db.get(args.listId);
    if (!listDoc) throw new Error("Lista pytań nie istnieje");

    const existing = await ctx.db
      .query("questionListItems")
      .withIndex("by_list", (q) => q.eq("listId", args.listId))
      .collect();
    const maxOrder = existing.reduce((m, q) => Math.max(m, q.order), -1);

    await ctx.db.patch(args.listId, { updatedAt: Date.now() });

    return await ctx.db.insert("questionListItems", {
      listId: args.listId,
      text,
      answerType: args.answerType,
      units: sanitizeUnits(args.answerType, args.units),
      isRequired: args.isRequired,
      isActive: args.isActive,
      order: maxOrder + 1,
    });
  },
});

export const updateQuestion = mutation({
  args: {
    id: v.id("questionListItems"),
    text: v.string(),
    answerType: answerTypeValidator,
    units: v.optional(v.array(v.string())),
    isRequired: v.boolean(),
    isActive: v.boolean(),
  },
  handler: async (ctx, { id, ...fields }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const text = fields.text.trim();
    if (!text) throw new Error("Treść pytania nie może być pusta");

    const current = await ctx.db.get(id);
    if (!current) throw new Error("Pytanie nie istnieje");

    const newUnits = sanitizeUnits(fields.answerType, fields.units);

    await ctx.db.patch(id, {
      text,
      answerType: fields.answerType,
      units: newUnits,
      isRequired: fields.isRequired,
      isActive: fields.isActive,
    });

    await ctx.db.patch(current.listId, { updatedAt: Date.now() });

    if (
      current.answerType !== fields.answerType ||
      JSON.stringify(current.units ?? []) !== JSON.stringify(newUnits ?? [])
    ) {
      const answers = await ctx.db
        .query("quoteQuestionAnswers")
        .withIndex("by_question", (q) => q.eq("questionId", id))
        .collect();
      for (const a of answers) {
        const patch: Partial<{
          textValue: string | undefined;
          booleanValue: boolean | undefined;
          numberValue: number | undefined;
          numberUnit: string | undefined;
        }> = {};
        if (current.answerType !== fields.answerType) {
          if (current.answerType === "text") patch.textValue = undefined;
          if (current.answerType === "boolean") patch.booleanValue = undefined;
          if (current.answerType === "number") {
            patch.numberValue = undefined;
            patch.numberUnit = undefined;
          }
        } else if (
          fields.answerType === "number" &&
          a.numberUnit &&
          !(newUnits ?? []).includes(a.numberUnit)
        ) {
          patch.numberUnit = undefined;
        }
        if (Object.keys(patch).length > 0) {
          await ctx.db.patch(a._id, { ...patch, updatedAt: Date.now() });
        }
      }
    }
  },
});

export const toggleQuestionActive = mutation({
  args: { id: v.id("questionListItems") },
  handler: async (ctx, { id }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const q = await ctx.db.get(id);
    if (!q) throw new Error("Pytanie nie istnieje");

    await ctx.db.patch(id, { isActive: !q.isActive });
    await ctx.db.patch(q.listId, { updatedAt: Date.now() });
  },
});

export const moveQuestion = mutation({
  args: {
    id: v.id("questionListItems"),
    direction: v.union(v.literal("up"), v.literal("down")),
  },
  handler: async (ctx, { id, direction }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const current = await ctx.db.get(id);
    if (!current) throw new Error("Pytanie nie istnieje");

    const siblings = await ctx.db
      .query("questionListItems")
      .withIndex("by_list", (q) => q.eq("listId", current.listId))
      .collect();
    siblings.sort((a, b) => a.order - b.order);

    const idx = siblings.findIndex((s) => s._id === id);
    if (idx < 0) return;
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= siblings.length) return;

    const other = siblings[swapIdx];
    await ctx.db.patch(current._id, { order: other.order });
    await ctx.db.patch(other._id, { order: current.order });
  },
});

export const removeQuestion = mutation({
  args: { id: v.id("questionListItems") },
  handler: async (ctx, { id }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const q = await ctx.db.get(id);
    if (!q) throw new Error("Pytanie nie istnieje");

    const answers = await ctx.db
      .query("quoteQuestionAnswers")
      .withIndex("by_question", (qa) => qa.eq("questionId", id))
      .collect();
    for (const a of answers) await ctx.db.delete(a._id);

    await ctx.db.delete(id);
    await ctx.db.patch(q.listId, { updatedAt: Date.now() });
  },
});
