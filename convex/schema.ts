import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";
import { OFFER_ITEM_VALIDATOR } from "./_lib/itemSchema";

const { users: _authUsers, ...otherAuthTables } = authTables;

export default defineSchema({
  ...otherAuthTables,

  users: defineTable({
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    image: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),

    roleId: v.optional(v.id("roles")),
    isActive: v.optional(v.boolean()),
    mustChangePassword: v.optional(v.boolean()),
    isAssignable: v.optional(v.boolean()),
    pinHash: v.optional(v.string()),
    pinSetAt: v.optional(v.number()),
  })
    .index("email", ["email"])
    .index("phone", ["phone"])
    .index("by_role", ["roleId"])
    .index("by_pinHash", ["pinHash"]),

  roles: defineTable({
    name: v.string(),
    displayName: v.string(),
    isSystem: v.boolean(),
  }).index("by_name", ["name"]),

  permissions: defineTable({
    resource: v.string(),
    action: v.string(),
    scope: v.union(v.literal("own"), v.literal("team"), v.literal("all")),
  })
    .index("by_resource_action_scope", ["resource", "action", "scope"])
    .index("by_resource", ["resource"]),

  rolePermissions: defineTable({
    roleId: v.id("roles"),
    permissionId: v.id("permissions"),
    grantedAt: v.number(),
    grantedBy: v.optional(v.id("users")),
  })
    .index("by_role", ["roleId"])
    .index("by_role_permission", ["roleId", "permissionId"]),

  contacts: defineTable({
    name: v.string(),
    email: v.string(),
    company: v.optional(v.string()),
    phone: v.optional(v.string()),
    status: v.union(
      v.literal("lead"),
      v.literal("active"),
      v.literal("archived"),
    ),
    createdAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_status", ["status"]),

  clients: defineTable({
    name: v.string(),
    nameNormalized: v.string(),
    phoneRaw: v.optional(v.string()),
    phoneNormalized: v.optional(v.string()),
    email: v.optional(v.string()),
    street: v.optional(v.string()),
    postalCity: v.optional(v.string()),
    createdAt: v.number(),
    type: v.optional(v.union(v.literal("individual"), v.literal("business"))),
    nip: v.optional(v.string()),
    nipNormalized: v.optional(v.string()),
    contactPerson: v.optional(v.string()),
    sharepointFolder: v.optional(
      v.object({
        itemId: v.string(),
        driveId: v.string(),
        webUrl: v.string(),
        status: v.union(
          v.literal("pending"),
          v.literal("created"),
          v.literal("failed"),
        ),
        error: v.optional(v.string()),
        attempts: v.number(),
        lastTriedAt: v.number(),
      }),
    ),
    ganttShare: v.optional(
      v.object({
        enabled: v.boolean(),
        token: v.string(),
        passwordHash: v.optional(v.string()),
        passwordUpdatedAt: v.optional(v.number()),
        visibleStages: v.optional(
          v.array(
            v.union(
              v.literal("kompletacja"),
              v.literal("production"),
              v.literal("readyForRelease"),
              v.literal("assembly"),
              v.literal("delivery"),
            ),
          ),
        ),
        updatedAt: v.number(),
      }),
    ),
  })
    .index("by_phone_normalized", ["phoneNormalized"])
    .index("by_name_normalized", ["nameNormalized"])
    .index("by_nip_normalized", ["nipNormalized"])
    .index("by_gantt_token", ["ganttShare.token"]),

  projectTypes: defineTable({
    name: v.string(),
    color: v.string(),
    description: v.optional(v.string()),
    categoryName: v.string(),
    categoryCode: v.string(),
    isActive: v.boolean(),
  }).index("by_name", ["name"]),

  projectTypeQuestions: defineTable({
    projectTypeId: v.id("projectTypes"),
    text: v.string(),
    answerType: v.union(
      v.literal("text"),
      v.literal("boolean"),
      v.literal("number"),
    ),
    units: v.optional(v.array(v.string())),
    isRequired: v.boolean(),
    isActive: v.boolean(),
    order: v.number(),
  })
    .index("by_projectType", ["projectTypeId"])
    .index("by_projectType_order", ["projectTypeId", "order"]),

  quoteAnswers: defineTable({
    quoteId: v.id("quotes"),
    questionId: v.id("projectTypeQuestions"),
    projectTypeId: v.id("projectTypes"),
    textValue: v.optional(v.string()),
    booleanValue: v.optional(v.boolean()),
    numberValue: v.optional(v.number()),
    numberUnit: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_quote", ["quoteId"])
    .index("by_quote_question", ["quoteId", "questionId"])
    .index("by_quote_projectType", ["quoteId", "projectTypeId"])
    .index("by_question", ["questionId"]),

  questionLists: defineTable({
    name: v.string(),
    color: v.string(),
    description: v.optional(v.string()),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_name", ["name"]),

  questionListItems: defineTable({
    listId: v.id("questionLists"),
    text: v.string(),
    answerType: v.union(
      v.literal("text"),
      v.literal("boolean"),
      v.literal("number"),
    ),
    units: v.optional(v.array(v.string())),
    isRequired: v.boolean(),
    isActive: v.boolean(),
    order: v.number(),
  })
    .index("by_list", ["listId"])
    .index("by_list_order", ["listId", "order"]),

  quoteQuestionAnswers: defineTable({
    quoteId: v.id("quotes"),
    listId: v.id("questionLists"),
    questionId: v.id("questionListItems"),
    textValue: v.optional(v.string()),
    booleanValue: v.optional(v.boolean()),
    numberValue: v.optional(v.number()),
    numberUnit: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_quote", ["quoteId"])
    .index("by_quote_question", ["quoteId", "questionId"])
    .index("by_quote_list", ["quoteId", "listId"])
    .index("by_question", ["questionId"])
    .index("by_list", ["listId"]),

  quotes: defineTable({
    code: v.string(),
    customLabel: v.optional(v.string()),
    clientId: v.optional(v.id("clients")),
    contact: v.object({
      name: v.string(),
      street: v.optional(v.string()),
      postalCity: v.optional(v.string()),
      phone: v.optional(v.string()),
      email: v.optional(v.string()),
      nip: v.optional(v.string()),
      clientType: v.optional(v.union(v.literal("individual"), v.literal("business"))),
      contactPerson: v.optional(v.string()),
    }),
    investment: v.optional(
      v.object({
        name: v.optional(v.string()),
        address: v.optional(v.string()),
        placeId: v.optional(v.string()),
        lat: v.optional(v.number()),
        lng: v.optional(v.number()),
        notes: v.optional(v.string()),
      }),
    ),
    value: v.union(v.number(), v.null()),
    status: v.union(
      v.literal("Do zrobienia"),
      v.literal("Kontakt z klientem"),
      v.literal("Pomiary i uzgodnienia"),
      v.literal("Zrobione"),
    ),
    deadline: v.optional(v.string()),
    projectType: v.array(v.string()),
    ownerId: v.union(v.id("users"), v.null()),
    ownerLegacy: v.optional(v.string()),
    groupId: v.optional(v.string()),
    groupName: v.optional(v.string()),
    archived: v.optional(v.boolean()),
    source: v.optional(v.union(v.literal("admin"), v.literal("public"))),
    configuration: v.optional(v.any()),
    // Stan kalkulatora konfiguratora (override cen grup, własne pozycje, stawka VAT)
    calculator: v.optional(v.any()),
    notes: v.optional(v.string()),
    checklists: v.optional(v.any()),
    questionListIds: v.optional(v.array(v.id("questionLists"))),
    items: v.optional(v.array(OFFER_ITEM_VALIDATOR)),
    vatRate: v.optional(v.number()),
    requiresPaintShop: v.optional(v.boolean()),
    paintShopDetails: v.optional(v.string()),
    // legacy (unused)
    requiresInfills: v.optional(v.boolean()),
    infillsDetails: v.optional(v.string()),
    infillsItems: v.optional(
      v.array(
        v.object({
          id: v.string(),
          description: v.string(),
          itemLps: v.optional(v.array(v.number())),
        })
      )
    ),
    publicUploadToken: v.optional(v.string()),
    publicUploadTokenExpiresAt: v.optional(v.number()),
    sharepoint: v.optional(
      v.object({
        webUrl: v.string(),
        parentFolderItemId: v.optional(v.string()),
        subfolderItemId: v.optional(v.string()),
        // legacy fields from old schema
        folderId: v.optional(v.string()),
        itemId: v.optional(v.string()),
        driveId: v.string(),
        status: v.union(
          v.literal("pending"),
          v.literal("created"),
          v.literal("failed"),
        ),
        error: v.optional(v.string()),
        attempts: v.number(),
        lastTriedAt: v.number(),
      }),
    ),
  })
    .index("by_code", ["code"])
    .index("by_status", ["status"])
    .index("by_archived", ["archived"])
    .index("by_client", ["clientId"])
    .index("by_group", ["groupId"]),

  quoteCounters: defineTable({
    year: v.number(),
    seq: v.number(),
  }).index("by_year", ["year"]),

  quoteNotes: defineTable({
    quoteId: v.id("quotes"),
    text: v.string(),
    authorId: v.union(v.id("users"), v.null()),
    authorName: v.string(),
    createdAt: v.number(),
  }).index("by_quote", ["quoteId"]),

  orderNotes: defineTable({
    orderId: v.id("orders"),
    text: v.string(),
    authorId: v.union(v.id("users"), v.null()),
    authorName: v.string(),
    partnerUserName: v.optional(v.string()),
    createdAt: v.number(),
    isPartner: v.optional(v.boolean()),
    sentToPartner: v.optional(v.boolean()),
    /** @deprecated Pozostawione dla kompatybilności wstecznej ze starymi wpisami wątkowymi. */
    threadId: v.optional(v.id("orderNotes")),
    /** @deprecated Pozostawione dla kompatybilności wstecznej ze starymi wpisami wątkowymi. */
    parentNoteId: v.optional(v.id("orderNotes")),
    /** @deprecated Pozostawione dla kompatybilności wstecznej ze starymi wpisami wątkowymi. */
    isPartnerThreadRoot: v.optional(v.boolean()),
    /** @deprecated Pozostawione dla kompatybilności wstecznej ze starymi wpisami wątkowymi. */
    threadStatus: v.optional(
      v.union(v.literal("pending_response"), v.literal("replied"), v.literal("closed")),
    ),
  })
    .index("by_order", ["orderId"])
    .index("by_thread", ["threadId"]),

  tasks: defineTable({
    quoteId: v.optional(v.id("quotes")),
    title: v.string(),
    description: v.optional(v.string()),
    status: v.union(
      v.literal("todo"),
      v.literal("in_progress"),
      v.literal("done"),
    ),
    assigneeId: v.optional(v.union(v.id("users"), v.null())),
    assigneeIds: v.optional(v.array(v.id("users"))),
    dueDate: v.optional(v.string()),
    createdAt: v.number(),
    createdBy: v.union(v.id("users"), v.null()),
    completedAt: v.optional(v.number()),
    order: v.number(),
    archived: v.optional(v.boolean()),
    isItTicket: v.optional(v.boolean()),
  })
    .index("by_quote", ["quoteId"])
    .index("by_quote_status", ["quoteId", "status"])
    .index("by_archived", ["archived"])
    .index("by_it_ticket", ["isItTicket"]),

  // Etapy przedprodukcyjne per zlecenie (Gantt przedprodukcyjny)
  orderPreProdSteps: defineTable({
    orderId: v.id("orders"),
    title: v.string(),
    startDate: v.optional(v.string()),    // YYYY-MM-DD
    endDate: v.optional(v.string()),      // YYYY-MM-DD
    assigneeId: v.optional(v.id("users")), // backward compatibility
    assigneeIds: v.optional(v.array(v.id("users"))),
    done: v.boolean(),
    status: v.optional(v.union(v.literal("todo"), v.literal("in_progress"), v.literal("done"))),
    completedAt: v.optional(v.number()),
    completedBy: v.optional(v.id("users")),  // kto zaznaczył jako ukończone
    archived: v.optional(v.boolean()),
    order: v.number(),                    // kolejność na liście
    parentId: v.optional(v.id("orderPreProdSteps")), // podzadanie — ID rodzica
    calendarEventId: v.optional(v.id("calendarEvents")), // powiązane wydarzenie w kalendarzu
    createdAt: v.number(),
  })
    .index("by_order", ["orderId"])
    .index("by_parent", ["parentId"])
    .index("by_archived", ["archived"])
    .index("by_calendarEvent", ["calendarEventId"]),

  publicSubmissionAttempts: defineTable({
    ip: v.string(),
    createdAt: v.number(),
  })
    .index("by_ip_createdAt", ["ip", "createdAt"])
    .index("by_createdAt", ["createdAt"]),

  clientNotes: defineTable({
    clientId: v.id("clients"),
    text: v.string(),
    authorId: v.union(v.id("users"), v.null()),
    authorName: v.string(),
    createdAt: v.number(),
  }).index("by_client", ["clientId"]),

  quoteOcrResults: defineTable({
    quoteId: v.id("quotes"),
    fileItemId: v.string(),
    fileName: v.string(),
    ocrJson: v.any(),
    processedAt: v.number(),
  })
    .index("by_quote", ["quoteId"])
    .index("by_quote_file", ["quoteId", "fileItemId"]),

  orderOcrResults: defineTable({
    orderId: v.id("orders"),
    fileItemId: v.string(),
    fileName: v.string(),
    items: v.array(OFFER_ITEM_VALIDATOR),
    ocrJson: v.any(),
    processedAt: v.number(),
  })
    .index("by_order", ["orderId"])
    .index("by_order_file", ["orderId", "fileItemId"]),

  quoteActivity: defineTable({
    quoteId: v.id("quotes"),
    type: v.string(),
    title: v.string(),
    detail: v.optional(v.string()),
    authorId: v.union(v.id("users"), v.null()),
    authorName: v.string(),
    createdAt: v.number(),
  })
    .index("by_quote", ["quoteId"])
    .index("by_quote_created", ["quoteId", "createdAt"]),

  orderActivity: defineTable({
    orderId: v.id("orders"),
    type: v.string(),
    title: v.string(),
    detail: v.optional(v.string()),
    authorId: v.union(v.id("users"), v.null()),
    authorName: v.string(),
    createdAt: v.number(),
  })
    .index("by_order", ["orderId"])
    .index("by_order_created", ["orderId", "createdAt"]),

  projectTypeGalleryImages: defineTable({
    projectTypeId: v.id("projectTypes"),
    storageId: v.id("_storage"),
    fileName: v.string(),
    contentType: v.string(),
    order: v.number(),
    uploadedAt: v.number(),
  })
    .index("by_projectType", ["projectTypeId"])
    .index("by_projectType_order", ["projectTypeId", "order"]),

  calendarEvents: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    date: v.string(),
    startTime: v.string(),
    endTime: v.string(),
    isAllDay: v.optional(v.boolean()),
    endDate: v.optional(v.string()),
    color: v.optional(v.string()),
    isPrivate: v.optional(v.boolean()),
    recurrence: v.optional(
      v.union(
        v.literal("none"),
        v.literal("daily"),
        v.literal("weekly"),
        v.literal("monthly"),
        v.literal("yearly"),
      ),
    ),
    recurrenceInterval: v.optional(v.number()),
    recurrenceEndDate: v.optional(v.string()),
    parentEventId: v.optional(v.id("calendarEvents")),
    type: v.optional(v.union(v.literal("private"), v.literal("company"))),
    category: v.optional(v.string()),
    // Powiązanie ze zleceniem (terminy zlecenia = wydarzenia kalendarza)
    orderId: v.optional(v.id("orders")),
    quoteId: v.optional(v.id("quotes")),
    createdBy: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_date", ["date"])
    .index("by_createdBy", ["createdBy"])
    .index("by_createdBy_date", ["createdBy", "date"])
    .index("by_order", ["orderId"]),

  calendarCategories: defineTable({
    name: v.string(),
    color: v.string(),
    code: v.string(),
  }).index("by_code", ["code"]),

  projectTypeDefaultTasks: defineTable({
    projectTypeId: v.id("projectTypes"),
    title: v.string(),
    description: v.optional(v.string()),
    order: v.number(),
  })
    .index("by_projectType", ["projectTypeId"])
    .index("by_projectType_order", ["projectTypeId", "order"]),

  quoteVersions: defineTable({
    quoteId: v.id("quotes"),
    versionNumber: v.number(),
    // source: "ocr" = from SharePoint PDF, "manual" = manual calculator
    source: v.union(v.literal("ocr"), v.literal("manual")),
    // true = wersja generowana z konfiguratora (kalkulator); upsertowana
    isConfigurator: v.optional(v.boolean()),
    // For OCR versions
    fileItemId: v.optional(v.string()),
    fileName: v.optional(v.string()),
    fileSize: v.optional(v.number()),
    fileCreatedAt: v.optional(v.union(v.number(), v.string())),
    // Display title, e.g. "Wersja z pliku: Oferta_V2.pdf"

    title: v.string(),
    // Financials
    valueNetto: v.number(),
    valueVat: v.number(),
    valueBrutto: v.number(),
    vatRate: v.number(), // e.g. 23 for 23%
    // Line items
    items: v.array(OFFER_ITEM_VALIDATOR),
    // Additional structured data from OCR (supplier, scope, etc.)
    additionalData: v.optional(v.any()),
    // Version notes
    notes: v.optional(v.string()),
    // Status
    status: v.union(
      v.literal("draft"),
      v.literal("accepted"),
      v.literal("rejected"),
    ),
    createdAt: v.number(),
    createdBy: v.optional(v.id("users")),
  })
    .index("by_quote", ["quoteId"])
    .index("by_quote_status", ["quoteId", "status"])
    .index("by_quote_file", ["quoteId", "fileItemId"]),

  // ─── Configurator structure (source of truth for CRM + website) ──────────────
  // Produkty konfiguratora (Pergola, Zadaszenia). Na razie bez dodawania nowych z UI.
  configuratorProducts: defineTable({
    slug: v.string(), // "pergola" | "zadaszenia"
    name: v.string(), // "Pergola"
    order: v.number(),
    isActive: v.boolean(),
  }).index("by_slug", ["slug"]),

  // Generyczne pola produktu (rodzaj, wymiary, kolory, oświetlenie, dodatki…)
  configuratorFields: defineTable({
    productId: v.id("configuratorProducts"),
    key: v.string(), // stabilny klucz zgodny z JSON konfiguracji, np. "rodzajPergoli"
    label: v.string(),
    type: v.union(
      v.literal("select"), // pojedynczy wybór
      v.literal("multiselect"), // wielokrotny wybór (np. dodatki, zabudowy zadaszeń)
      v.literal("number"),
      v.literal("dimensions"), // złożenie kilku liczb (szer × wysięg × wys)
      v.literal("color"), // wybór koloru (opcje ze swatchem)
    ),
    section: v.string(), // grupa wyświetlania, np. "Podstawowe", "Oświetlenie"
    order: v.number(),
    isRequired: v.boolean(),
    isActive: v.boolean(),
    // Konfiguracja zależna od typu (np. subFields dla dimensions, unit, group dla oświetlenia)
    config: v.optional(v.any()),
    // Zależność: pokaż pole tylko gdy inne pole = wartość (Faza 2)
    visibleWhen: v.optional(v.object({ fieldKey: v.string(), equals: v.string() })),
  })
    .index("by_product", ["productId"])
    .index("by_product_order", ["productId", "order"]),

  // Opcje pól wyboru; parentOptionId pozwala na pod-opcje / warianty (np. wariant zależny od typu)
  configuratorOptions: defineTable({
    fieldId: v.id("configuratorFields"),
    parentOptionId: v.optional(v.id("configuratorOptions")),
    key: v.string(),
    label: v.string(),
    order: v.number(),
    isActive: v.boolean(),
    price: v.optional(v.number()), // Faza 2
    swatch: v.optional(v.string()), // kolor (oklch/hex) dla pól color
    group: v.optional(v.string()), // grupa koloru: standard/nonstandard/decor
    imageId: v.optional(v.id("_storage")), // Faza 3 (zdjęcia/ikony)
  })
    .index("by_field", ["fieldId"])
    .index("by_field_order", ["fieldId", "order"])
    .index("by_parent", ["parentOptionId"]),

  // Tracks SharePoint webhook subscriptions per drive/folder
  sharepointWebhookSubscriptions: defineTable({
    subscriptionId: v.string(),
    driveId: v.string(),
    // itemId of the folder being watched (quote's subfolderItemId)
    itemId: v.string(),
    quoteId: v.id("quotes"),
    expirationDateTime: v.string(), // ISO string
    createdAt: v.number(),
  })
    .index("by_subscription", ["subscriptionId"])
    .index("by_quote", ["quoteId"]),

  orders: defineTable({
    quoteId: v.optional(v.id("quotes")),
    quoteVersionId: v.optional(v.id("quoteVersions")),
    orderNumber: v.string(), // np. ZL/2026/0001
    projectType: v.optional(v.array(v.string())),
    status: v.union(
      v.literal("nowe"),
      v.literal("akceptacja"),
      v.literal("kompletacja"),
      v.literal("produkcja"),
      v.literal("montaz"),
      v.literal("gotowe"),
      v.literal("wstrzymane")
    ),
    clientId: v.optional(v.id("clients")),
    investment: v.optional(
      v.object({
        address: v.optional(v.string()),
        placeId: v.optional(v.string()),
        lat: v.optional(v.number()),
        lng: v.optional(v.number()),
        notes: v.optional(v.string()),
      })
    ),
    valueNetto: v.number(),
    valueVat: v.number(),
    valueBrutto: v.number(),
    vatRate: v.number(),
    items: v.array(OFFER_ITEM_VALIDATOR),
    clientName: v.string(),
    clientEmail: v.optional(v.string()),
    clientPhone: v.optional(v.string()),
    deadline: v.optional(v.string()), // Termin realizacji w formacie YYYY-MM-DD
    kompletacjaStartDate: v.optional(v.string()), // Data rozpoczęcia kompletacji YYYY-MM-DD
    kompletacjaEndDate: v.optional(v.string()),   // Data zakończenia kompletacji YYYY-MM-DD
    productionStartDate: v.optional(v.string()), // Data rozpoczęcia produkcji YYYY-MM-DD
    productionEndDate: v.optional(v.string()),   // Data zakończenia produkcji YYYY-MM-DD
    readyForReleaseStartDate: v.optional(v.string()), // Data rozpoczęcia „Gotowe do wydania” YYYY-MM-DD
    readyForReleaseEndDate: v.optional(v.string()),   // Data zakończenia „Gotowe do wydania” YYYY-MM-DD
    assemblyStartDate: v.optional(v.string()),   // Data rozpoczęcia montażu YYYY-MM-DD
    assemblyEndDate: v.optional(v.string()),     // Data zakończenia montażu YYYY-MM-DD
    deliveryDate: v.optional(v.string()), // Data dostawy YYYY-MM-DD
    acceptanceDate: v.optional(v.string()), // Data akceptacji YYYY-MM-DD
    customLabel: v.optional(v.string()), // Tekst własny / wyróżnik B2B
    requiresPaintShop: v.optional(v.boolean()),
    paintShopDetails: v.optional(v.string()),
    paintShopStartDate: v.optional(v.string()),     // YYYY-MM-DD (termin lakierni)
    paintShopPickupDate: v.optional(v.string()),    // YYYY-MM-DD (termin odbioru z lakierni)
    paintShopPickedUp: v.optional(v.boolean()),     // czy potwierdzono odbiór z lakierni
    paintShopPickedUpAt: v.optional(v.number()),    // timestamp potwierdzenia odbioru
    // legacy (unused)
    requiresInfills: v.optional(v.boolean()),
    infillsDetails: v.optional(v.string()),
    infillsItems: v.optional(
      v.array(
        v.object({
          id: v.string(),
          description: v.string(),
          itemLps: v.optional(v.array(v.number())),
          orderDate: v.optional(v.string()),
          pickupDate: v.optional(v.string()),
          pickedUp: v.optional(v.boolean()),
          pickedUpAt: v.optional(v.number()),
        })
      )
    ),
    infillsOrderDate: v.optional(v.string()),
    infillsPickupDate: v.optional(v.string()),
    infillsPickedUp: v.optional(v.boolean()),
    infillsPickedUpAt: v.optional(v.number()),
    groupId: v.optional(v.string()),
    groupName: v.optional(v.string()),
    ownerId: v.optional(v.id("users")),
    notes: v.optional(v.string()),
    sharepoint: v.optional(
      v.object({
        parentFolderItemId: v.optional(v.string()),
        subfolderItemId: v.optional(v.string()),
        driveId: v.optional(v.string()),
        webUrl: v.optional(v.string()),
        status: v.union(v.literal("pending"), v.literal("created"), v.literal("failed")),
        error: v.optional(v.string()),
        attempts: v.number(),
        lastTriedAt: v.number(),
      })
    ),
    checklists: v.optional(v.any()),
    archived: v.optional(v.boolean()),
    hideInGantt: v.optional(v.boolean()),
    partnerId: v.optional(v.id("partners")),
    partnerAcceptedAt: v.optional(v.number()),
    partnerAcceptedBy: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_quote", ["quoteId"])
    .index("by_client", ["clientId"])
    .index("by_orderNumber", ["orderNumber"])
    .index("by_archived", ["archived"])
    .index("by_partner", ["partnerId"])
    .index("by_group", ["groupId"])
    .index("by_requires_paint_shop", ["requiresPaintShop"]),

  checklistTemplates: defineTable({
    name: v.string(),
    scope: v.optional(v.union(v.literal("single"), v.literal("full_set"))),
    lists: v.array(
      v.object({
        id: v.string(),
        title: v.string(),
        color: v.string(),
        items: v.array(
          v.object({
            id: v.string(),
            label: v.string(),
            checked: v.boolean(),
            level: v.optional(v.number()),
          })
        ),
      })
    ),
    singleList: v.optional(
      v.object({
        id: v.string(),
        title: v.string(),
        color: v.string(),
        items: v.array(
          v.object({
            id: v.string(),
            label: v.string(),
            checked: v.boolean(),
            level: v.optional(v.number()),
          })
        ),
      })
    ),
    isDefaultQuote: v.optional(v.boolean()),
    isDefaultOrder: v.optional(v.boolean()),
    defaultSlotQuote: v.optional(v.union(v.literal("slot1"), v.literal("slot2"), v.literal("slot3"), v.null())),
    defaultSlotOrder: v.optional(v.union(v.literal("slot1"), v.literal("slot2"), v.literal("slot3"), v.null())),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  }),

  orderCounters: defineTable({
    year: v.number(),
    seq: v.number(),
  }).index("by_year", ["year"]),

  systemSettings: defineTable({
    key: v.string(),
    value: v.any(),
  }).index("by_key", ["key"]),

  // Baza materiałów / indeksów magazynowych
  materials: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    unit: v.string(),             // mb., szt., kpl., m², kg
    priceUnit: v.number(),        // cena jednostkowa netto
    category: v.string(),         // PROFILE | PROFILE_DODATKOWE | AKCESORIA | OKUCIA | WYPELNIENIA | INNE
    sku: v.optional(v.string()),  // symbol / kod indeksu materiału (QR)
    supplier: v.optional(v.string()),
    wmsCategoryId: v.optional(v.id("wms_categories")),
    wmsObjectId: v.optional(v.id("wms_objects")),
    // Domyślne wymiary fizyczne i atrybuty dla danego indeksu (wynikające z obiektu):
    lengthMm: v.optional(v.number()),
    widthMm: v.optional(v.number()),
    heightMm: v.optional(v.number()),
    thicknessMm: v.optional(v.number()),
    weightKg: v.optional(v.number()),
    customAttributes: v.optional(v.any()),
    isActive: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_category", ["category"])
    .index("by_name", ["name"])
    .index("by_sku", ["sku"])
    .searchIndex("search_name", { searchField: "name", filterFields: ["category"] }),

  // RW (Rozchód Wewnętrzny) dla zlecenia
  orderRw: defineTable({
    orderId: v.id("orders"),
    // Oryginalne pozycje (z pliku RW / OCR) — tylko do odczytu
    originalSections: v.array(
      v.object({
        id: v.string(),
        name: v.string(),  // "PROFILE", "OKUCIA" itp.
        items: v.array(
          v.object({
            lp: v.number(),
            element: v.string(),
            quantity: v.number(),
            unit: v.string(),
            priceUnit: v.number(),
            priceTotal: v.number(),
            description: v.optional(v.string()),
          })
        ),
        sectionTotal: v.number(),
      })
    ),
    // Produkcyjne pozycje (edytowalne przez pracownika)
    productionSections: v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        isCustom: v.optional(v.boolean()),
        items: v.array(
          v.object({
            lp: v.number(),
            element: v.string(),
            quantity: v.number(),
            unit: v.string(),
            priceUnit: v.number(),
            priceTotal: v.number(),
            description: v.optional(v.string()),
            materialId: v.optional(v.string()),  // id z bazy materiałów (jeśli wybrano)
            originalLp: v.optional(v.number()),  // powiązanie z oryginałem
            changeType: v.string(),  // "unchanged" | "modified" | "replaced" | "added" | "removed"
          })
        ),
        sectionTotal: v.number(),
      })
    ),
    totalOriginal: v.number(),
    totalProduction: v.number(),
    totalSavings: v.number(),
    importedAt: v.optional(v.number()),
    updatedAt: v.number(),
    sourceFileName: v.optional(v.string()),
    sourceFileId: v.optional(v.string()),
    parsedAt: v.optional(v.number()),
    isMock: v.optional(v.boolean()),
  }).index("by_order", ["orderId"]),

  partners: defineTable({
    name: v.string(),                   // Nazwa partnera
    apiKeyHash: v.string(),             // SHA-256 hash pełnego klucza
    apiKeyPrefix: v.string(),           // Pierwsze 8 znaków (tylko do wyświetlania)
    clientId: v.id("clients"),          // Powiązany klient CRM
    clientName: v.string(),             // Denormalizacja – do wyświetlania
    projectType: v.array(v.string()),   // Typ projektu, np. ["Standard"]
    margin: v.number(),                 // Marża dla partnera w % (np. 10 dla 10%)
    webhookUrl: v.optional(v.string()), // Adres URL webhooka partnera do wysyłania powiadomień
    webhookSecret: v.optional(v.string()), // Klucz HMAC do weryfikacji powiadomień
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
    lastUsedAt: v.optional(v.number()), // Ostatnie użycie API
    ordersCount: v.optional(v.number()),// Liczba stworzonych zleceń
  })
    .index("by_apiKeyHash", ["apiKeyHash"])
    .index("by_client", ["clientId"])
    .index("by_active", ["isActive"]),

  orderCategories: defineTable({
    name: v.string(),             // np. "Szkło", "Profile aluminiowe", "Okucia", "Transport"
    nameNormalized: v.string(),   // trim().toLowerCase() do sprawdzania unikalności
    color: v.optional(v.string()),
    description: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_name", ["name"])
    .index("by_name_normalized", ["nameNormalized"]),

  suppliers: defineTable({
    nip: v.string(),              // NIP (wymagany, unikalny)
    nipNormalized: v.string(),    // Cyfry tylko, do wyszukiwania
    name: v.string(),             // Nazwa firmy
    street: v.optional(v.string()),
    city: v.optional(v.string()),
    postalCode: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    orderEmail: v.optional(v.string()),  // Adres e-mail do wysyłki zamówień towaru
    iban: v.optional(v.string()),        // Numer konta IBAN
    paymentDays: v.optional(v.number()), // Termin płatności w dniach
    category: v.optional(v.string()),    // Kategoria / branża (legacy tekst)
    orderCategoryIds: v.optional(v.array(v.id("orderCategories"))), // Powiązane kategorie zamówień
    notes: v.optional(v.string()),
    isActive: v.boolean(),
    clientId: v.optional(v.id("clients")), // Powiązany klient CRM
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_nip", ["nipNormalized"])
    .index("by_name", ["name"])
    .index("by_active", ["isActive"])
    .index("by_client", ["clientId"]),

  products: defineTable({
    name: v.string(),                         // Nazwa produktu / usługi / obróbki
    code: v.optional(v.string()),             // Kod wewnętrzny / SKU
    type: v.union(
      v.literal("product"),
      v.literal("service"),
      v.literal("outsourcing")
    ),                                        // Typ: produkt, usługa, obróbka zewnętrzna
    description: v.optional(v.string()),      // Opis
    unit: v.string(),                         // Jednostka miary (szt., mb., m², kg, kpl., godz.)
    supplierId: v.optional(v.id("suppliers")),// Przypisany dostawca
    supplierCode: v.optional(v.string()),     // Kod u dostawcy
    priceNetto: v.optional(v.number()),       // Cena zakupu / obróbki netto
    priceBrutto: v.optional(v.number()),      // Cena brutto
    vatRate: v.optional(v.number()),          // Stawka VAT w % (np. 23)
    currency: v.optional(v.string()),         // PLN / EUR / USD
    leadTimeDays: v.optional(v.number()),     // Czas realizacji w dniach
    category: v.optional(v.string()),        // Kategoria (np. Cięcie, Lakierowanie, Spawanie, CNC)
    parameters: v.optional(
      v.array(
        v.object({
          key: v.string(),
          value: v.string(),
          unit: v.optional(v.string()),
        })
      )
    ),                                        // Parametry techniczne / specyfikacja
    notes: v.optional(v.string()),            // Notatki wewnętrzne
    imageId: v.optional(v.id("_storage")),     // Identyfikator obrazu w Convex storage
    imageUrl: v.optional(v.string()),         // URL obrazu
    isActive: v.boolean(),                    // Czy aktywny
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_supplier", ["supplierId"])
    .index("by_type", ["type"])
    .index("by_category", ["category"])
    .index("by_name", ["name"])
    .index("by_active", ["isActive"])
    .searchIndex("search_name", {
      searchField: "name",
      filterFields: ["type", "supplierId", "isActive"],
    }),

  notifications: defineTable({
    type: v.string(), // "new_quote" | "new_order" | string
    title: v.string(),
    message: v.string(),
    link: v.string(),
    targetUserId: v.optional(v.id("users")),
    readBy: v.array(v.id("users")),
    dismissedBy: v.optional(v.array(v.id("users"))),
    entityId: v.optional(v.string()),
    createdAt: v.number(),
    metadata: v.optional(v.any()),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_type", ["type"]),

  notificationSettings: defineTable({
    key: v.string(), // "global_settings"
    enabledTypes: v.array(v.string()), // e.g. ["new_quote", "new_order"]
    soundEnabled: v.boolean(),
    updatedAt: v.number(),
    updatedBy: v.optional(v.id("users")),
  }).index("by_key", ["key"]),

  // ═══════════════════════════════════════════════════════════════════════
  // WMS (moduł magazynowy) — kategorie obiektów, stany i dokumenty
  // ═══════════════════════════════════════════════════════════════════════

  // Nadrzędne kategorie magazynowe (np. Profile, Szyby, Okucia, Uszczelki)
  wms_categories: defineTable({
    name: v.string(), // np. "Profile aluminiowe", "Szyby zespolone", "Okucia i zamki", "Uszczelki"
    code: v.string(), // unikalny kod, np. "PROFILE", "GLASS", "HARDWARE", "SEALS"
    description: v.optional(v.string()),
    // Opcjonalne pola zachowane dla kompatybilności wstecznej
    objectName: v.optional(v.string()),
    defaultUnit: v.optional(v.string()),
    fieldsConfig: v.optional(v.any()),
    customFields: v.optional(v.any()),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_active", ["isActive"]),

  // Podrzędne obiekty magazynowe przypisane do kategorii (np. Kategoria "Szyby" -> Obiekt "Pakiet szybowy")
  wms_objects: defineTable({
    categoryId: v.id("wms_categories"), // Przypisanie do kategorii nadrzędnej
    name: v.string(), // np. "Pakiet szybowy", "Sztanga", "Wiązka", "Rolka", "Komplet okuć", "Formatka"
    code: v.optional(v.string()),
    defaultUnit: v.optional(v.string()), // opcjonalna jednostka obiektu (domyślnie szt. lub z indeksu)
    description: v.optional(v.string()),
    fieldsConfig: v.object({
      lengthMm: v.object({ enabled: v.boolean(), required: v.boolean(), label: v.optional(v.string()) }),
      widthMm: v.object({ enabled: v.boolean(), required: v.boolean(), label: v.optional(v.string()) }),
      heightMm: v.object({ enabled: v.boolean(), required: v.boolean(), label: v.optional(v.string()) }),
      thicknessMm: v.object({ enabled: v.boolean(), required: v.boolean(), label: v.optional(v.string()) }),
      weightKg: v.object({ enabled: v.boolean(), required: v.boolean(), label: v.optional(v.string()) }),
    }),
    customFields: v.optional(
      v.array(
        v.object({
          key: v.string(),
          label: v.string(),
          type: v.union(v.literal("text"), v.literal("number"), v.literal("select")),
          options: v.optional(v.array(v.string())),
          required: v.boolean(),
        })
      )
    ),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_category", ["categoryId"])
    .index("by_active", ["isActive"]),

  // Cechy magazynowe indeksu z tabeli `materials`
  wms_material_profiles: defineTable({
    materialId: v.id("materials"),
    isTracked: v.boolean(),
    systemSeries: v.optional(v.string()),
    kgPerMb: v.optional(v.number()),
    standardLengthMm: v.optional(v.number()),
    trackingMode: v.union(
      v.literal("STRICT"),
      v.literal("QUANTITY"),
      v.literal("NONE"),
    ),
    requiresCertificate: v.boolean(),
    requiresColor: v.boolean(),
    notes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_material", ["materialId"]),

  // Konfigurowalna ziarnistość ewidencji (reguła bardziej szczegółowa wygrywa)
  wms_tracking_rules: defineTable({
    name: v.string(),
    category: v.optional(v.string()),
    materialId: v.optional(v.id("materials")),
    zone: v.optional(v.string()),
    trackingMode: v.union(
      v.literal("STRICT"),
      v.literal("QUANTITY"),
      v.literal("NONE"),
    ),
    // length | color | lot | certificate
    requiredAttributes: v.array(v.string()),
    enforceCycleCount: v.boolean(),
    priority: v.number(),
    isActive: v.boolean(),
    createdAt: v.number(),
  }).index("by_active", ["isActive"]),

  wms_locations: defineTable({
    code: v.string(),
    name: v.string(),
    zone: v.union(
      v.literal("MAGAZYN_GLOWNY"),
      v.literal("BUFOR_PRODUKCYJNY"),
      v.literal("KWARANTANNA"),
      v.literal("STREFA_SPADOW"),
    ),
    type: v.union(
      v.literal("CANTILEVER"),
      v.literal("SHELF"),
      v.literal("FLOOR"),
    ),
    maxWeightKg: v.optional(v.number()),
    maxLengthMm: v.optional(v.number()),
    isActive: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_zone", ["zone"]),

  wms_lots: defineTable({
    materialId: v.id("materials"),
    categoryId: v.optional(v.id("wms_categories")),
    objectId: v.optional(v.id("wms_objects")),
    kind: v.optional(
      v.union(
        v.literal("BAR_BUNDLE"),
        v.literal("BAR"),
        v.literal("REMNANT"),
      ),
    ),
    lengthMm: v.optional(v.number()),
    widthMm: v.optional(v.number()),
    heightMm: v.optional(v.number()),
    thicknessMm: v.optional(v.number()),
    weightKg: v.optional(v.number()),
    colorCode: v.optional(v.string()),
    surfaceType: v.optional(
      v.union(
        v.literal("MILL"),
        v.literal("RAL"),
        v.literal("ANODA"),
        v.literal("BICOLOR"),
      ),
    ),
    heatNumber: v.optional(v.string()),
    certificateStorageId: v.optional(v.id("_storage")),
    certificateName: v.optional(v.string()),
    ssccCode: v.optional(v.string()),
    customAttributes: v.optional(v.any()),
    quantityPieces: v.number(),
    locationId: v.optional(v.id("wms_locations")),
    status: v.union(
      v.literal("AVAILABLE"),
      v.literal("QUALITY_HOLD"),
      v.literal("IN_PROGRESS"), // w buforze produkcyjnym ("w toku")
      v.literal("DEPLETED"),
    ),
    holdReason: v.optional(v.string()),
    parentLotId: v.optional(v.id("wms_lots")),
    receivedByDocumentId: v.optional(v.id("wms_documents")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_material", ["materialId"])
    .index("by_category", ["categoryId"])
    .index("by_object", ["objectId"])
    .index("by_location", ["locationId"])
    .index("by_status", ["status"])
    .index("by_sscc", ["ssccCode"]),

  wms_documents: defineTable({
    type: v.union(
      v.literal("PZ"),
      v.literal("RW"),
      v.literal("MM"),
      v.literal("KOREKTA"),
    ),
    number: v.string(),
    status: v.union(
      v.literal("DRAFT"),
      v.literal("ZATWIERDZONY"),
      v.literal("ANULOWANY"),
    ),
    supplier: v.optional(v.string()),
    externalDocNumber: v.optional(v.string()),
    expectedBundles: v.optional(v.number()), // PZ etap 1 — kontrola ilościowa
    orderId: v.optional(v.id("orders")), // RW: powiązane zlecenie produkcyjne z CRM
    orderNumber: v.optional(v.string()), // RW: numer zlecenia (np. ZL/2026/0001)
    targetNote: v.optional(v.string()), // RW: cel / odbiorca (wolny tekst)
    notes: v.optional(v.string()),
    createdBy: v.id("users"),
    approvedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    approvedAt: v.optional(v.number()),
  })
    .index("by_type", ["type"])
    .index("by_number", ["number"])
    .index("by_status", ["status"])
    .index("by_order", ["orderId"]),

  wms_document_lines: defineTable({
    documentId: v.id("wms_documents"),
    lotId: v.optional(v.id("wms_lots")),
    materialId: v.optional(v.id("materials")),
    objectId: v.optional(v.id("wms_objects")),
    kind: v.optional(
      v.union(
        v.literal("BAR_BUNDLE"),
        v.literal("BAR"),
        v.literal("REMNANT"),
      ),
    ),
    // PZ/RW/MM: ilość ruchu; KOREKTA: różnica ze znakiem (+/−)
    quantityPieces: v.number(),
    lengthMm: v.optional(v.number()),
    widthMm: v.optional(v.number()),
    heightMm: v.optional(v.number()),
    thicknessMm: v.optional(v.number()),
    weightKg: v.optional(v.number()),
    colorCode: v.optional(v.string()),
    surfaceType: v.optional(
      v.union(
        v.literal("MILL"),
        v.literal("RAL"),
        v.literal("ANODA"),
        v.literal("BICOLOR"),
      ),
    ),
    heatNumber: v.optional(v.string()),
    ssccCode: v.optional(v.string()),
    certificateStorageId: v.optional(v.id("_storage")),
    certificateName: v.optional(v.string()),
    customAttributes: v.optional(v.any()),
    fromLocationId: v.optional(v.id("wms_locations")),
    toLocationId: v.optional(v.id("wms_locations")),
    damage: v.optional(
      v.object({
        description: v.string(),
        positionMm: v.optional(v.number()),
        disposition: v.union(
          v.literal("ACCEPT"),
          v.literal("QUALITY_HOLD"),
          v.literal("REJECT"),
        ),
      }),
    ),
    note: v.optional(v.string()),
    // Powiązanie linii PZ z pozycją zamówienia materiałowego w zleceniu
    matchedOrderId: v.optional(v.id("orders")),
    matchedMaterialOrderId: v.optional(v.id("orderMaterialOrders")),
    matchedItemLp: v.optional(v.number()),
    matchConfidence: v.optional(
      v.union(
        v.literal("EXACT"),
        v.literal("DIMENSION_EXACT"),
        v.literal("DIMENSION_TOLERANCE"),
        v.literal("AI_HIGH"),
        v.literal("AI_SUGGESTION"),
        v.literal("MANUAL"),
        v.literal("UNMATCHED"),
      ),
    ),
    matchReason: v.optional(v.string()),
  })
    .index("by_document", ["documentId"])
    .index("by_matched_material_order", ["matchedMaterialOrderId"]),

  // Dziennik ruchów (append-only). quantityDelta = zmiana ilości w danej partii.
  wms_movements: defineTable({
    documentId: v.optional(v.id("wms_documents")),
    lineId: v.optional(v.id("wms_document_lines")),
    lotId: v.id("wms_lots"),
    objectId: v.optional(v.id("wms_objects")),
    type: v.union(
      v.literal("PZ"),
      v.literal("RW"),
      v.literal("MM"),
      v.literal("KOREKTA"),
      v.literal("HOLD"),
      v.literal("RELEASE"),
    ),
    quantityDelta: v.number(),
    quantityPieces: v.number(),
    lengthMm: v.optional(v.number()),
    fromLocationId: v.optional(v.id("wms_locations")),
    toLocationId: v.optional(v.id("wms_locations")),
    note: v.optional(v.string()),
    operatorId: v.id("users"),
    idempotencyKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_lot", ["lotId"])
    .index("by_document", ["documentId"])
    .index("by_idempotency", ["idempotencyKey"])
    .index("by_createdAt", ["createdAt"]),

  wms_inventory_sessions: defineTable({
    name: v.string(),
    locationId: v.optional(v.id("wms_locations")), // brak = cały magazyn
    status: v.union(v.literal("OPEN"), v.literal("CLOSED")),
    createdBy: v.id("users"),
    createdAt: v.number(),
    closedAt: v.optional(v.number()),
    correctionDocumentId: v.optional(v.id("wms_documents")),
  }).index("by_status", ["status"]),

  wms_inventory_counts: defineTable({
    sessionId: v.id("wms_inventory_sessions"),
    lotId: v.id("wms_lots"),
    expectedPieces: v.number(),
    countedPieces: v.optional(v.number()),
    countedBy: v.optional(v.id("users")),
    countedAt: v.optional(v.number()),
  })
    .index("by_session", ["sessionId"])
    .index("by_session_lot", ["sessionId", "lotId"]),

  // Liczniki numeracji dokumentów (np. "PZ/2026")
  wms_counters: defineTable({
    key: v.string(),
    value: v.number(),
  }).index("by_key", ["key"]),

  // Zapamiętane schematy mapowania plików CSV dla importu PZ
  wms_csv_import_profiles: defineTable({
    name: v.string(),
    headerSignature: v.string(),
    supplierName: v.optional(v.string()),
    delimiter: v.string(),
    decimalSeparator: v.union(v.literal(","), v.literal(".")),
    mapping: v.any(),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_signature", ["headerSignature"]),

  // Sesje dostępu klientów do udostępnionego harmonogramu
  clientGanttSessions: defineTable({
    clientId: v.id("clients"),
    tokenHash: v.string(),
    ganttToken: v.string(),
    passwordVersion: v.number(),
    expiresAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_client", ["clientId"]),

  // Etapy produkcji powiązane z pozycjami zlecenia (do planowania w /admin/harmonogram-etapow)
  orderProductionStages: defineTable({
    orderId: v.id("orders"),
    name: v.string(),
    color: v.optional(v.string()),
    order: v.number(),
    itemLps: v.array(v.number()),
    // Pozycje etapu oznaczone jako wyprodukowane (podzbiór itemLps)
    producedItemLps: v.optional(v.array(v.number())),
    // Pozycje z zamówień materiałów (orderMaterialOrders) potrzebne w tym etapie
    materialOrderItems: v.optional(
      v.array(
        v.object({
          materialOrderId: v.id("orderMaterialOrders"),
          lp: v.number(),
        })
      )
    ),
    // 5 faz etapu pozycji (1:1 jak na zleceniu)
    kompletacjaStartDate: v.optional(v.string()),
    kompletacjaEndDate: v.optional(v.string()),
    productionStartDate: v.optional(v.string()),
    productionEndDate: v.optional(v.string()),
    readyForReleaseStartDate: v.optional(v.string()),
    readyForReleaseEndDate: v.optional(v.string()),
    deliveryDate: v.optional(v.string()),
    assemblyStartDate: v.optional(v.string()),
    assemblyEndDate: v.optional(v.string()),
    // Wsteczna kompatybilność
    startDate: v.optional(v.string()), // YYYY-MM-DD
    endDate: v.optional(v.string()),   // YYYY-MM-DD
    createdAt: v.number(),
  })
    .index("by_order", ["orderId"])
    .index("by_order_sort", ["orderId", "order"]),

  // Elementy kompletacji per pozycja dla danego etapu produkcji
  orderStageKompletacjaItems: defineTable({
    orderId: v.id("orders"),
    stageId: v.id("orderProductionStages"),
    itemLp: v.number(),
    name: v.string(),
    quantity: v.optional(v.number()),
    unit: v.optional(v.string()),
    status: v.union(
      v.literal("todo"),
      v.literal("ordered"),
      v.literal("ready")
    ),
    notes: v.optional(v.string()),
    order: v.number(),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_stage", ["stageId"])
    .index("by_stage_item", ["stageId", "itemLp"])
    .index("by_order", ["orderId"]),

  // Checklista rzeczy do przygotowania na montaż dla danego etapu produkcji
  orderStageAssemblyChecklistItems: defineTable({
    orderId: v.id("orders"),
    stageId: v.id("orderProductionStages"),
    label: v.string(),
    quantity: v.optional(v.number()),
    unit: v.optional(v.string()),
    checked: v.boolean(),
    notes: v.optional(v.string()),
    order: v.number(),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_stage", ["stageId"])
    .index("by_order", ["orderId"]),

  // Zestawienia zamówień materiałów (np. ZM_GLASS) odczytane z plików PDF ze SharePointa przez OCR
  orderMaterialOrders: defineTable({
    orderId: v.id("orders"),
    sourceType: v.optional(v.union(v.literal("ocr"), v.literal("manual"))),
    fileItemId: v.optional(v.string()),
    fileName: v.optional(v.string()),
    orderNumber: v.string(),
    documentDate: v.optional(v.string()),
    supplierId: v.optional(v.id("suppliers")),
    supplierName: v.string(),
    supplierPhone: v.optional(v.string()),
    supplierEmail: v.optional(v.string()),
    recipientName: v.optional(v.string()),
    recipientAddress: v.optional(v.string()),
    materialName: v.string(),
    materialVariant: v.optional(v.string()),
    thicknessLabel: v.optional(v.string()),
    expectedPickupDate: v.optional(v.string()), // YYYY-MM-DD — przewidywana data odbioru
    expectedPickupDateSource: v.optional(
      v.union(v.literal("manual"), v.literal("supplier_email"))
    ),
    expectedPickupDateNote: v.optional(v.string()),
    orderStatus: v.optional(
      v.union(
        v.literal("oczekuje"),
        v.literal("zamowione"),
        v.literal("potwierdzone")
      )
    ),
    pickedUp: v.boolean(),
    pickedUpAt: v.optional(v.number()),
    emailThreadToken: v.optional(v.string()),
    lastEmailAt: v.optional(v.number()),
    emailsCount: v.optional(v.number()),
    unreadRepliesCount: v.optional(v.number()),
    items: v.array(
      v.object({
        lp: v.number(),
        materialId: v.optional(v.id("materials")),
        materialSku: v.optional(v.string()),
        description: v.optional(v.string()),
        unit: v.optional(v.string()),
        widthMm: v.optional(v.number()),
        heightMm: v.optional(v.number()),
        quantity: v.number(),
        areaUnitM2: v.optional(v.number()),
        areaTotalM2: v.optional(v.number()),
        weightTotalKg: v.optional(v.number()),
        pricePerM2: v.optional(v.number()),
        pricePerUnit: v.optional(v.number()),
        priceTotal: v.number(),
        glassPosition: v.optional(v.string()),
        pickedUp: v.boolean(),
        pickedUpAt: v.optional(v.number()),
        pickedUpQuantity: v.optional(v.number()),
        pzReceipts: v.optional(
          v.array(
            v.object({
              documentId: v.id("wms_documents"),
              documentNumber: v.string(),
              quantity: v.number(),
              ssccCodes: v.optional(v.array(v.string())),
              receivedAt: v.number(),
            })
          )
        ),
      })
    ),
    totals: v.object({
      quantity: v.number(),
      areaTotalM2: v.number(),
      weightTotalKg: v.number(),
      priceTotal: v.number(),
      positionsCount: v.number(),
    }),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_order", ["orderId"])
    .index("by_order_file", ["orderId", "fileItemId"])
    .index("by_emailThreadToken", ["emailThreadToken"]),

  // Wątki korespondencji e-mail z dostawcami dla zamówień materiałów (zamowienia@exalco.pl)
  materialOrderEmails: defineTable({
    materialOrderId: v.id("orderMaterialOrders"),
    orderId: v.id("orders"),
    direction: v.union(v.literal("outbound"), v.literal("inbound")),
    from: v.string(),
    to: v.array(v.string()),
    cc: v.optional(v.array(v.string())),
    subject: v.string(),
    textBody: v.string(),
    htmlBody: v.optional(v.string()),
    messageId: v.string(),
    inReplyTo: v.optional(v.string()),
    references: v.optional(v.array(v.string())),
    imapUid: v.optional(v.number()),
    status: v.union(
      v.literal("queued"),
      v.literal("sent"),
      v.literal("failed"),
      v.literal("received")
    ),
    errorMessage: v.optional(v.string()),
    sentByUserId: v.optional(v.id("users")),
    sentByName: v.optional(v.string()),
    attachments: v.optional(
      v.array(
        v.object({
          fileName: v.string(),
          contentType: v.optional(v.string()),
          sizeBytes: v.optional(v.number()),
          storageId: v.optional(v.id("_storage")),
        })
      )
    ),
    aiExtraction: v.optional(
      v.object({
        confirmed: v.boolean(),
        pickupDate: v.optional(v.string()),
        confidence: v.optional(v.string()),
        summary: v.optional(v.string()),
        provider: v.optional(v.string()),
        analyzedAt: v.number(),
      })
    ),
    sentAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_materialOrder", ["materialOrderId", "sentAt"])
    .index("by_order", ["orderId", "sentAt"])
    .index("by_messageId", ["messageId"])
    .index("by_imapUid", ["imapUid"]),

  // Przychodzące wiadomości e-mail ze skrzynki wz@exalco.pl (automatyczne szkice PZ)
  pzInboxEmails: defineTable({
    messageId: v.string(),
    imapUid: v.optional(v.number()),
    from: v.string(),
    to: v.array(v.string()),
    subject: v.string(),
    textBody: v.string(),
    sentAt: v.number(),
    status: v.union(
      v.literal("draft_created"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    pzDocumentId: v.optional(v.id("wms_documents")),
    attachments: v.optional(
      v.array(
        v.object({
          fileName: v.string(),
          contentType: v.optional(v.string()),
          sizeBytes: v.optional(v.number()),
          storageId: v.optional(v.id("_storage")),
        }),
      ),
    ),
    aiAnalysis: v.optional(
      v.object({
        isPz: v.boolean(),
        confidence: v.optional(v.string()),
        documentType: v.optional(v.string()),
        reason: v.optional(v.string()),
        supplier: v.optional(v.string()),
        externalDocNumber: v.optional(v.string()),
        deliveryDate: v.optional(v.string()),
        provider: v.optional(v.string()),
        analyzedAt: v.number(),
      }),
    ),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_messageId", ["messageId"])
    .index("by_imapUid", ["imapUid"])
    .index("by_pzDocumentId", ["pzDocumentId"])
    .index("by_sentAt", ["sentAt"]),

  // Zamówienia na obróbkę (np. gięcie / cięcie blach u podwykonawców) z rysunkami CAD
  machiningOrders: defineTable({
    orderNumber: v.string(), // np. OBR/2026/001
    orderId: v.optional(v.id("orders")),
    supplierId: v.optional(v.id("suppliers")),
    supplierName: v.optional(v.string()),
    externalOrderNumber: v.optional(v.string()),
    status: v.union(
      v.literal("utworzono"),
      v.literal("do_zamowienia"),
      v.literal("zamowiono"),
      v.literal("do_odbioru"),
      v.literal("odebrane")
    ),
    orderDate: v.optional(v.string()), // YYYY-MM-DD (termin zamówienia)
    pickupDate: v.optional(v.string()), // YYYY-MM-DD (termin odbioru)
    notes: v.optional(v.string()),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_order", ["orderId"])
    .index("by_supplier", ["supplierId"])
    .index("by_createdAt", ["createdAt"]),

  // Pozycje w zamówieniach na obróbkę (z parametrami i rysunkiem CAD)
  machiningOrderItems: defineTable({
    machiningOrderId: v.id("machiningOrders"),
    order: v.number(),
    name: v.string(),
    quantity: v.number(),
    receivedQuantity: v.optional(v.number()),
    lengthMm: v.optional(v.number()),
    materialThickness: v.optional(v.string()),
    colorCode: v.optional(v.string()),
    notes: v.optional(v.string()),
    drawingStorageId: v.optional(v.id("_storage")),
    cadDataJson: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_machiningOrder", ["machiningOrderId"]),

  // Niezależna biblioteka szablonów obróbek blacharskich w Konfiguracjach
  machiningTemplates: defineTable({
    name: v.string(),
    materialThickness: v.optional(v.string()),
    colorCode: v.optional(v.string()),
    notes: v.optional(v.string()),
    drawingStorageId: v.optional(v.id("_storage")),
    cadDataJson: v.optional(v.string()),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_updatedAt", ["updatedAt"]),

  // Dedykowane zamówienia do lakierni (wzorowane na zamówieniach na obróbkę, bez maili i CAD)
  paintShopOrders: defineTable({
    orderNumber: v.string(), // np. LAK/2026/001
    orderId: v.optional(v.id("orders")),
    supplierId: v.optional(v.id("suppliers")),
    supplierName: v.optional(v.string()),
    status: v.union(
      v.literal("utworzono"),
      v.literal("do_zamowienia"),
      v.literal("zamowiono"),
      v.literal("do_odbioru"),
      v.literal("odebrane")
    ),
    orderDate: v.optional(v.string()), // YYYY-MM-DD
    pickupDate: v.optional(v.string()), // YYYY-MM-DD
    notes: v.optional(v.string()),
    sourceType: v.optional(v.union(v.literal("machining"), v.literal("blachy"))),
    sourceOrderNumber: v.optional(v.string()),
    sourceMachiningOrderId: v.optional(v.id("machiningOrders")),
    sourceMachiningItemIds: v.optional(v.array(v.id("machiningOrderItems"))),
    sourceMaterialOrderId: v.optional(v.id("orderMaterialOrders")),
    sourceMaterialLps: v.optional(v.array(v.number())),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_order", ["orderId"])
    .index("by_createdAt", ["createdAt"]),

  // Pozycje w zamówieniach do lakierni
  paintShopOrderItems: defineTable({
    paintShopOrderId: v.id("paintShopOrders"),
    order: v.number(),
    name: v.string(),
    colorCode: v.optional(v.string()),
    quantity: v.number(),
    receivedQuantity: v.optional(v.number()),
    lengthMm: v.optional(v.number()),
    notes: v.optional(v.string()),
    drawingStorageId: v.optional(v.id("_storage")),
    cadDataJson: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_paintShopOrder", ["paintShopOrderId"]),

  // Słownik nazw pozycji na fakturze z powiązaną stawką VAT (integracja z Fakturownią)
  invoiceItemPresets: defineTable({
    name: v.string(),
    nameNormalized: v.string(),
    vatRate: v.string(), // np. "23", "8", "5", "0", "zw", "np"
    unit: v.optional(v.string()), // np. "szt.", "m²", "kpl.", "usł."
    isActive: v.boolean(),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_name", ["name"])
    .index("by_name_normalized", ["nameNormalized"]),

  // Dokumenty (zamówienia / faktury / zaliczki / końcowe) utworzone w Fakturowni ze zleceń CRM
  fakturowniaDocuments: defineTable({
    orderId: v.id("orders"),
    fakturowniaId: v.number(),
    number: v.string(),
    kind: v.string(), // np. "estimate", "vat", "advance", "final"
    viewUrl: v.optional(v.string()),
    sharepointWebUrl: v.optional(v.string()),
    sharepointItemId: v.optional(v.string()),
    sharepointFileName: v.optional(v.string()),
    parentFakturowniaId: v.optional(v.number()),
    relatedAdvanceIds: v.optional(v.array(v.number())),
    paymentType: v.optional(v.string()),
    paymentToLabel: v.optional(v.string()),
    vatRate: v.string(),
    totalNetto: v.number(),
    totalBrutto: v.number(),
    positions: v.array(
      v.object({
        name: v.string(),
        vatRate: v.string(),
        unit: v.optional(v.string()),
        quantity: v.number(),
        priceNetto: v.number(),
        totalBrutto: v.number(),
      })
    ),
    status: v.optional(v.string()),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
  }).index("by_order", ["orderId", "createdAt"]),

  // Stany autoryzacji Enable Banking (ochrona CSRF state przed utworzeniem sesji)
  enableBankingAuthStates: defineTable({
    state: v.string(),
    aspspName: v.string(),
    aspspCountry: v.string(),
    redirectUrl: v.string(),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
    expiresAt: v.number(),
  }).index("by_state", ["state"]),

  // Aktywne połączenia bankowe Enable Banking (sesje + konta)
  enableBankingConnections: defineTable({
    sessionId: v.string(),
    aspspName: v.string(),
    aspspCountry: v.string(),
    validUntil: v.string(),
    status: v.string(), // "active" | "expired" | "revoked"
    accounts: v.array(
      v.object({
        uid: v.string(),
        iban: v.optional(v.string()),
        currency: v.optional(v.string()),
        name: v.optional(v.string()),
      })
    ),
    lastSyncedAt: v.optional(v.number()),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
  }).index("by_session", ["sessionId"]),

  // Zsynchronizowane transakcje bankowe z Enable Banking
  bankTransactions: defineTable({
    connectionId: v.id("enableBankingConnections"),
    accountUid: v.string(),
    externalId: v.string(),
    bookingDate: v.string(),
    valueDate: v.optional(v.string()),
    amount: v.number(),
    currency: v.string(),
    creditDebitIndicator: v.string(), // "CRDT" | "DBIT"
    status: v.string(), // "BOOK" | "PDNG"
    debtorName: v.optional(v.string()),
    debtorIban: v.optional(v.string()),
    remittanceInformation: v.string(),
    createdAt: v.number(),
  })
    .index("by_external_id", ["externalId"])
    .index("by_connection", ["connectionId", "bookingDate"])
    .index("by_credit_debit", ["creditDebitIndicator", "bookingDate"]),

  // Własne kategorie faktur tworzone w procesie powiązania faktury w /admin/finanse
  financeInvoiceCategories: defineTable({
    name: v.string(),
    color: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_name", ["name"]),

  // Zsynchronizowane faktury z Fakturowni lub bezpośrednio z KSeF
  financeInvoices: defineTable({
    fakturowniaId: v.optional(v.number()),
    source: v.optional(v.string()), // "fakturownia" | "ksef"
    number: v.string(),
    kind: v.string(), // "vat", "advance", "final", itp. (bez "estimate")
    direction: v.optional(v.string()), // "income" | "expense" (domyślnie "income")
    invoiceCategory: v.optional(v.string()), // "sales" | "purchase" | "cost"
    customCategoryId: v.optional(v.id("financeInvoiceCategories")),
    fakturowniaCategoryId: v.optional(v.number()),
    orderId: v.optional(v.id("orders")),
    fakturowniaDocumentId: v.optional(v.id("fakturowniaDocuments")),
    buyerName: v.string(),
    buyerTaxNo: v.optional(v.string()),
    issueDate: v.string(),
    paymentTo: v.optional(v.string()),
    currency: v.string(),
    totalBrutto: v.number(),
    paidAmount: v.number(),
    priceNetto: v.optional(v.number()),
    priceTax: v.optional(v.number()),
    sellDate: v.optional(v.string()),
    paymentType: v.optional(v.string()),
    description: v.optional(v.string()),
    // Dane KSeF (z Fakturowni)
    ksefId: v.optional(v.string()),
    ksefKind: v.optional(v.string()),
    ksefStatus: v.optional(v.string()),
    ksefLink: v.optional(v.string()),
    ksefVerificationLink: v.optional(v.string()),
    ksefSyncedAt: v.optional(v.number()),
    fakturowniaStatus: v.string(), // "issued" | "sent" | "partial" | "paid"
    viewUrl: v.optional(v.string()),
    syncedAt: v.number(),
  })
    .index("by_fakturownia_id", ["fakturowniaId"])
    .index("by_issue_date", ["issueDate"])
    .index("by_category", ["invoiceCategory", "issueDate"])
    .index("by_ksef_id", ["ksefId"])
    .index("by_ksef_status", ["ksefStatus", "issueDate"]),

  // Wyniki weryfikacji płatności faktur na podstawie wpływów bankowych
  invoicePaymentVerifications: defineTable({
    financeInvoiceId: v.id("financeInvoices"),
    bankTransactionId: v.optional(v.id("bankTransactions")),
    verificationStatus: v.string(), // "verified" | "suggested" | "unpaid" | "discrepancy"
    matchMethod: v.string(), // "auto_number_and_amount" | "auto_amount_and_debtor" | "manual" | "fakturownia_only"
    matchedAmount: v.number(),
    note: v.optional(v.string()),
    verifiedBy: v.optional(v.id("users")),
    verifiedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_invoice", ["financeInvoiceId"])
    .index("by_transaction", ["bankTransactionId"]),
});


