import { internalMutation } from "./_generated/server";

/**
 * Automatyczny test weryfikacyjny dla tabel questionLists, questionListItems,
 * quoteQuestionAnswers oraz pola quotes.questionListIds.
 * Uruchamianie: npx convex run testing_question_lists:runVerification
 */
export const runVerification = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();

    // 1. Utwórz dwie listy pytań
    const list1Id = await ctx.db.insert("questionLists", {
      name: "__TEST__ Lista Pergole",
      color: "#3b82f6",
      description: "Testowa lista pytań 1",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const list2Id = await ctx.db.insert("questionLists", {
      name: "__TEST__ Lista Montaż",
      color: "#10b981",
      description: "Testowa lista pytań 2",
      isActive: true,
      createdAt: now + 1,
      updatedAt: now + 1,
    });

    // 2. Dodaj pytania różnych typów (text, boolean, number + units)
    const q1Id = await ctx.db.insert("questionListItems", {
      listId: list1Id,
      text: "Szerokość tarasu",
      answerType: "number",
      units: ["cm", "mm"],
      isRequired: true,
      isActive: true,
      order: 0,
    });

    const q2Id = await ctx.db.insert("questionListItems", {
      listId: list1Id,
      text: "Czy jest zadaszenie?",
      answerType: "boolean",
      isRequired: false,
      isActive: true,
      order: 1,
    });

    const q3Id = await ctx.db.insert("questionListItems", {
      listId: list2Id,
      text: "Uwagi do podłoża",
      answerType: "text",
      isRequired: true,
      isActive: true,
      order: 0,
    });

    // 3. Utwórz tymczasową wycenę i przypnij obie listy
    const quoteId = await ctx.db.insert("quotes", {
      code: `__TEST-QL-${now}`,
      contact: { name: "Klient Testowy QL" },
      value: null,
      status: "Do zrobienia",
      deadline: "2026-12-31",
      projectType: [],
      ownerId: null,
      archived: false,
      questionListIds: [list1Id, list2Id],
    });

    // 4. Zapisz odpowiedzi na pytania
    const a1Id = await ctx.db.insert("quoteQuestionAnswers", {
      quoteId,
      listId: list1Id,
      questionId: q1Id,
      numberValue: 450,
      numberUnit: "cm",
      updatedAt: now,
    });

    const a2Id = await ctx.db.insert("quoteQuestionAnswers", {
      quoteId,
      listId: list1Id,
      questionId: q2Id,
      booleanValue: true,
      updatedAt: now,
    });

    const a3Id = await ctx.db.insert("quoteQuestionAnswers", {
      quoteId,
      listId: list2Id,
      questionId: q3Id,
      textValue: "Kostka brukowa",
      updatedAt: now,
    });

    // 5. Odczytaj i zweryfikuj spójność danych
    const quote = await ctx.db.get(quoteId);
    if (!quote || quote.questionListIds?.length !== 2) {
      throw new Error("Niepoprawna liczba przypiętych list w wycenie");
    }

    const list1Items = await ctx.db
      .query("questionListItems")
      .withIndex("by_list", (q) => q.eq("listId", list1Id))
      .collect();
    if (list1Items.length !== 2) {
      throw new Error(`Oczekiwano 2 pytań w liście 1, otrzymano ${list1Items.length}`);
    }

    const quoteAnswers = await ctx.db
      .query("quoteQuestionAnswers")
      .withIndex("by_quote", (q) => q.eq("quoteId", quoteId))
      .collect();
    if (quoteAnswers.length !== 3) {
      throw new Error(`Oczekiwano 3 odpowiedzi, otrzymano ${quoteAnswers.length}`);
    }

    const byQ1 = await ctx.db
      .query("quoteQuestionAnswers")
      .withIndex("by_quote_question", (q) =>
        q.eq("quoteId", quoteId).eq("questionId", q1Id),
      )
      .first();
    if (!byQ1 || byQ1.numberValue !== 450 || byQ1.numberUnit !== "cm") {
      throw new Error("Odczyt odpowiedzi liczbowej nie zgadza się z zapisem");
    }

    // 6. Test odpięcia listy 2 z wyceny
    await ctx.db.patch(quoteId, {
      questionListIds: quote.questionListIds.filter((id) => id !== list2Id),
    });
    const updatedQuote = await ctx.db.get(quoteId);
    if (!updatedQuote || updatedQuote.questionListIds?.length !== 1) {
      throw new Error("Odpięcie listy pytań nie powiodło się");
    }

    // 7. Sprzątanie danych testowych
    await ctx.db.delete(a1Id);
    await ctx.db.delete(a2Id);
    await ctx.db.delete(a3Id);
    await ctx.db.delete(quoteId);
    await ctx.db.delete(q1Id);
    await ctx.db.delete(q2Id);
    await ctx.db.delete(q3Id);
    await ctx.db.delete(list1Id);
    await ctx.db.delete(list2Id);

    return {
      ok: true,
      verified: {
        listsCreated: 2,
        questionsCreated: 3,
        answersSavedAndRead: 3,
        detachListVerified: true,
        cleanupDone: true,
      },
    };
  },
});
