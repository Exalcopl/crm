import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

const answerTypeValidator = v.union(
  v.literal("text"),
  v.literal("boolean"),
  v.literal("number"),
);

type AnswerType = "text" | "boolean" | "number";

export const listByQuote = query({
  args: { quoteId: v.id("quotes") },
  handler: async (ctx, { quoteId }) => {
    const quote = await ctx.db.get(quoteId);
    if (!quote) {
      return {
        groups: [],
        answers: {} as Record<string, unknown>,
        attachedListIds: [] as Id<"questionLists">[],
      };
    }

    const attachedListIds = quote.questionListIds ?? [];
    const groups: Array<{
      list: {
        _id: Id<"questionLists">;
        name: string;
        color: string;
        description?: string;
      };
      questions: Array<{
        _id: Id<"questionListItems">;
        text: string;
        answerType: AnswerType;
        units?: string[];
        isRequired: boolean;
        order: number;
      }>;
    }> = [];

    for (const listId of attachedListIds) {
      const listDoc = await ctx.db.get(listId);
      if (!listDoc) continue;
      const items = await ctx.db
        .query("questionListItems")
        .withIndex("by_list", (q) => q.eq("listId", listId))
        .collect();
      const active = items
        .filter((q) => q.isActive)
        .sort((a, b) => a.order - b.order)
        .map((q) => ({
          _id: q._id,
          text: q.text,
          answerType: q.answerType as AnswerType,
          units: q.units,
          isRequired: q.isRequired,
          order: q.order,
        }));
      groups.push({
        list: {
          _id: listDoc._id,
          name: listDoc.name,
          color: listDoc.color,
          description: listDoc.description,
        },
        questions: active,
      });
    }

    const allAnswers = await ctx.db
      .query("quoteQuestionAnswers")
      .withIndex("by_quote", (q) => q.eq("quoteId", quoteId))
      .collect();

    const answers: Record<
      string,
      {
        _id: Id<"quoteQuestionAnswers">;
        textValue?: string;
        booleanValue?: boolean;
        numberValue?: number;
        numberUnit?: string;
      }
    > = {};

    for (const a of allAnswers) {
      answers[a.questionId as unknown as string] = {
        _id: a._id,
        textValue: a.textValue,
        booleanValue: a.booleanValue,
        numberValue: a.numberValue,
        numberUnit: a.numberUnit,
      };
    }

    return { groups, answers, attachedListIds };
  },
});

export const attachList = mutation({
  args: {
    quoteId: v.id("quotes"),
    listId: v.id("questionLists"),
  },
  handler: async (ctx, { quoteId, listId }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const quote = await ctx.db.get(quoteId);
    if (!quote) throw new Error("Wycena nie istnieje");

    const listDoc = await ctx.db.get(listId);
    if (!listDoc) throw new Error("Lista pytań nie istnieje");

    const current = quote.questionListIds ?? [];
    if (current.includes(listId)) return current;

    const next = [...current, listId];
    await ctx.db.patch(quoteId, { questionListIds: next });
    return next;
  },
});

export const detachList = mutation({
  args: {
    quoteId: v.id("quotes"),
    listId: v.id("questionLists"),
  },
  handler: async (ctx, { quoteId, listId }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const quote = await ctx.db.get(quoteId);
    if (!quote) throw new Error("Wycena nie istnieje");

    const current = quote.questionListIds ?? [];
    const next = current.filter((id) => id !== listId);
    await ctx.db.patch(quoteId, { questionListIds: next });
    return next;
  },
});

export const upsert = mutation({
  args: {
    quoteId: v.id("quotes"),
    questionId: v.id("questionListItems"),
    answerType: answerTypeValidator,
    textValue: v.optional(v.string()),
    booleanValue: v.optional(v.boolean()),
    numberValue: v.optional(v.number()),
    numberUnit: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const question = await ctx.db.get(args.questionId);
    if (!question) throw new Error("Pytanie nie istnieje");
    if (question.answerType !== args.answerType) {
      throw new Error("Typ odpowiedzi nie pasuje do pytania");
    }

    const quote = await ctx.db.get(args.quoteId);
    if (!quote) throw new Error("Wycena nie istnieje");

    const existing = await ctx.db
      .query("quoteQuestionAnswers")
      .withIndex("by_quote_question", (q) =>
        q.eq("quoteId", args.quoteId).eq("questionId", args.questionId),
      )
      .first();

    const payload = {
      textValue: args.answerType === "text" ? args.textValue : undefined,
      booleanValue:
        args.answerType === "boolean" ? args.booleanValue : undefined,
      numberValue: args.answerType === "number" ? args.numberValue : undefined,
      numberUnit: args.answerType === "number" ? args.numberUnit : undefined,
      updatedAt: Date.now(),
    };

    const isEmpty =
      payload.textValue === undefined &&
      payload.booleanValue === undefined &&
      payload.numberValue === undefined &&
      payload.numberUnit === undefined;

    if (existing) {
      if (isEmpty) {
        await ctx.db.delete(existing._id);
        return null;
      }
      await ctx.db.patch(existing._id, payload);
      return existing._id;
    }

    if (isEmpty) return null;

    return await ctx.db.insert("quoteQuestionAnswers", {
      quoteId: args.quoteId,
      listId: question.listId,
      questionId: args.questionId,
      ...payload,
    });
  },
});
