/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as _lib_companyLookup from "../_lib/companyLookup.js";
import type * as _lib_csvPzParser from "../_lib/csvPzParser.js";
import type * as _lib_gusBir from "../_lib/gusBir.js";
import type * as _lib_itemSchema from "../_lib/itemSchema.js";
import type * as _lib_ocrNormalize from "../_lib/ocrNormalize.js";
import type * as _lib_orderChecklistProgress from "../_lib/orderChecklistProgress.js";
import type * as _lib_partnerAcceptance from "../_lib/partnerAcceptance.js";
import type * as _lib_partnerSender from "../_lib/partnerSender.js";
import type * as _lib_phone from "../_lib/phone.js";
import type * as _lib_pzOrderMatcher from "../_lib/pzOrderMatcher.js";
import type * as _lib_wmsCore from "../_lib/wmsCore.js";
import type * as account from "../account.js";
import type * as auth from "../auth.js";
import type * as authPin from "../authPin.js";
import type * as calendarCategories from "../calendarCategories.js";
import type * as calendarEvents from "../calendarEvents.js";
import type * as checklistTemplates from "../checklistTemplates.js";
import type * as clientGantt from "../clientGantt.js";
import type * as clientNotes from "../clientNotes.js";
import type * as clients from "../clients.js";
import type * as configurator from "../configurator.js";
import type * as contacts from "../contacts.js";
import type * as crons from "../crons.js";
import type * as debugOrder from "../debugOrder.js";
import type * as enableBanking from "../enableBanking.js";
import type * as enableBankingDb from "../enableBankingDb.js";
import type * as fakturownia from "../fakturownia.js";
import type * as fakturowniaDocuments from "../fakturowniaDocuments.js";
import type * as finance from "../finance.js";
import type * as financeCore from "../financeCore.js";
import type * as financeJwt from "../financeJwt.js";
import type * as financeMatching from "../financeMatching.js";
import type * as financeOrderProgress from "../financeOrderProgress.js";
import type * as http from "../http.js";
import type * as invoiceItemPresets from "../invoiceItemPresets.js";
import type * as ksef from "../ksef.js";
import type * as machiningOrders from "../machiningOrders.js";
import type * as machiningTemplates from "../machiningTemplates.js";
import type * as materials from "../materials.js";
import type * as notifications from "../notifications.js";
import type * as orderActivity from "../orderActivity.js";
import type * as orderCategories from "../orderCategories.js";
import type * as orderEmails from "../orderEmails.js";
import type * as orderEmailsDb from "../orderEmailsDb.js";
import type * as orderMaterialOrders from "../orderMaterialOrders.js";
import type * as orderNotes from "../orderNotes.js";
import type * as orderOcr from "../orderOcr.js";
import type * as orderPreProdSteps from "../orderPreProdSteps.js";
import type * as orderProductionStages from "../orderProductionStages.js";
import type * as orderRw from "../orderRw.js";
import type * as orderStageAssemblyChecklist from "../orderStageAssemblyChecklist.js";
import type * as orderStageKompletacja from "../orderStageKompletacja.js";
import type * as orders from "../orders.js";
import type * as paintShopOrders from "../paintShopOrders.js";
import type * as partners from "../partners.js";
import type * as permissions from "../permissions.js";
import type * as products from "../products.js";
import type * as projectTypeDefaultTasks from "../projectTypeDefaultTasks.js";
import type * as projectTypeGallery from "../projectTypeGallery.js";
import type * as projectTypeQuestions from "../projectTypeQuestions.js";
import type * as projectTypes from "../projectTypes.js";
import type * as pzEmails from "../pzEmails.js";
import type * as pzEmailsDb from "../pzEmailsDb.js";
import type * as questionLists from "../questionLists.js";
import type * as quoteActivity from "../quoteActivity.js";
import type * as quoteAnswers from "../quoteAnswers.js";
import type * as quoteNotes from "../quoteNotes.js";
import type * as quoteOcr from "../quoteOcr.js";
import type * as quoteQuestionAnswers from "../quoteQuestionAnswers.js";
import type * as quoteVersions from "../quoteVersions.js";
import type * as quotes from "../quotes.js";
import type * as roles from "../roles.js";
import type * as rwOcrAction from "../rwOcrAction.js";
import type * as search from "../search.js";
import type * as seed from "../seed.js";
import type * as seedPortfolioDemo from "../seedPortfolioDemo.js";
import type * as sharepoint from "../sharepoint.js";
import type * as sharepointWebhook from "../sharepointWebhook.js";
import type * as sharepointWebhookDb from "../sharepointWebhookDb.js";
import type * as suppliers from "../suppliers.js";
import type * as systemSettings from "../systemSettings.js";
import type * as tasks from "../tasks.js";
import type * as testing from "../testing.js";
import type * as testing_calendar from "../testing_calendar.js";
import type * as testing_client_gantt from "../testing_client_gantt.js";
import type * as testing_dashboard_paint_shop from "../testing_dashboard_paint_shop.js";
import type * as testing_fakturownia_documents from "../testing_fakturownia_documents.js";
import type * as testing_finance_categories from "../testing_finance_categories.js";
import type * as testing_finance_custom_categories from "../testing_finance_custom_categories.js";
import type * as testing_gantt_calendar from "../testing_gantt_calendar.js";
import type * as testing_invoice_item_presets from "../testing_invoice_item_presets.js";
import type * as testing_ksef_direct from "../testing_ksef_direct.js";
import type * as testing_ksef_finance from "../testing_ksef_finance.js";
import type * as testing_machining_orders from "../testing_machining_orders.js";
import type * as testing_machining_templates from "../testing_machining_templates.js";
import type * as testing_notifications from "../testing_notifications.js";
import type * as testing_ocr_normalize from "../testing_ocr_normalize.js";
import type * as testing_order_categories from "../testing_order_categories.js";
import type * as testing_order_emails from "../testing_order_emails.js";
import type * as testing_order_material_orders from "../testing_order_material_orders.js";
import type * as testing_order_ocr from "../testing_order_ocr.js";
import type * as testing_order_production_stages from "../testing_order_production_stages.js";
import type * as testing_order_stage_assembly_checklist from "../testing_order_stage_assembly_checklist.js";
import type * as testing_order_stage_dates from "../testing_order_stage_dates.js";
import type * as testing_order_stage_kompletacja from "../testing_order_stage_kompletacja.js";
import type * as testing_orders from "../testing_orders.js";
import type * as testing_paint_shop_ocr from "../testing_paint_shop_ocr.js";
import type * as testing_paint_shop_orders from "../testing_paint_shop_orders.js";
import type * as testing_partner_acceptance from "../testing_partner_acceptance.js";
import type * as testing_partner_note_sender from "../testing_partner_note_sender.js";
import type * as testing_partners from "../testing_partners.js";
import type * as testing_perf_projections from "../testing_perf_projections.js";
import type * as testing_pz_emails from "../testing_pz_emails.js";
import type * as testing_pz_order_matching from "../testing_pz_order_matching.js";
import type * as testing_question_lists from "../testing_question_lists.js";
import type * as testing_quote_archive from "../testing_quote_archive.js";
import type * as testing_quote_groups from "../testing_quote_groups.js";
import type * as testing_quote_items from "../testing_quote_items.js";
import type * as testing_quote_search from "../testing_quote_search.js";
import type * as testing_search from "../testing_search.js";
import type * as testing_stage_material_items from "../testing_stage_material_items.js";
import type * as testing_super_admin_order_items from "../testing_super_admin_order_items.js";
import type * as testing_wms from "../testing_wms.js";
import type * as testing_wms_csv_import from "../testing_wms_csv_import.js";
import type * as users from "../users.js";
import type * as webhooks from "../webhooks.js";
import type * as wms from "../wms.js";
import type * as wmsCsvImport from "../wmsCsvImport.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "_lib/companyLookup": typeof _lib_companyLookup;
  "_lib/csvPzParser": typeof _lib_csvPzParser;
  "_lib/gusBir": typeof _lib_gusBir;
  "_lib/itemSchema": typeof _lib_itemSchema;
  "_lib/ocrNormalize": typeof _lib_ocrNormalize;
  "_lib/orderChecklistProgress": typeof _lib_orderChecklistProgress;
  "_lib/partnerAcceptance": typeof _lib_partnerAcceptance;
  "_lib/partnerSender": typeof _lib_partnerSender;
  "_lib/phone": typeof _lib_phone;
  "_lib/pzOrderMatcher": typeof _lib_pzOrderMatcher;
  "_lib/wmsCore": typeof _lib_wmsCore;
  account: typeof account;
  auth: typeof auth;
  authPin: typeof authPin;
  calendarCategories: typeof calendarCategories;
  calendarEvents: typeof calendarEvents;
  checklistTemplates: typeof checklistTemplates;
  clientGantt: typeof clientGantt;
  clientNotes: typeof clientNotes;
  clients: typeof clients;
  configurator: typeof configurator;
  contacts: typeof contacts;
  crons: typeof crons;
  debugOrder: typeof debugOrder;
  enableBanking: typeof enableBanking;
  enableBankingDb: typeof enableBankingDb;
  fakturownia: typeof fakturownia;
  fakturowniaDocuments: typeof fakturowniaDocuments;
  finance: typeof finance;
  financeCore: typeof financeCore;
  financeJwt: typeof financeJwt;
  financeMatching: typeof financeMatching;
  financeOrderProgress: typeof financeOrderProgress;
  http: typeof http;
  invoiceItemPresets: typeof invoiceItemPresets;
  ksef: typeof ksef;
  machiningOrders: typeof machiningOrders;
  machiningTemplates: typeof machiningTemplates;
  materials: typeof materials;
  notifications: typeof notifications;
  orderActivity: typeof orderActivity;
  orderCategories: typeof orderCategories;
  orderEmails: typeof orderEmails;
  orderEmailsDb: typeof orderEmailsDb;
  orderMaterialOrders: typeof orderMaterialOrders;
  orderNotes: typeof orderNotes;
  orderOcr: typeof orderOcr;
  orderPreProdSteps: typeof orderPreProdSteps;
  orderProductionStages: typeof orderProductionStages;
  orderRw: typeof orderRw;
  orderStageAssemblyChecklist: typeof orderStageAssemblyChecklist;
  orderStageKompletacja: typeof orderStageKompletacja;
  orders: typeof orders;
  paintShopOrders: typeof paintShopOrders;
  partners: typeof partners;
  permissions: typeof permissions;
  products: typeof products;
  projectTypeDefaultTasks: typeof projectTypeDefaultTasks;
  projectTypeGallery: typeof projectTypeGallery;
  projectTypeQuestions: typeof projectTypeQuestions;
  projectTypes: typeof projectTypes;
  pzEmails: typeof pzEmails;
  pzEmailsDb: typeof pzEmailsDb;
  questionLists: typeof questionLists;
  quoteActivity: typeof quoteActivity;
  quoteAnswers: typeof quoteAnswers;
  quoteNotes: typeof quoteNotes;
  quoteOcr: typeof quoteOcr;
  quoteQuestionAnswers: typeof quoteQuestionAnswers;
  quoteVersions: typeof quoteVersions;
  quotes: typeof quotes;
  roles: typeof roles;
  rwOcrAction: typeof rwOcrAction;
  search: typeof search;
  seed: typeof seed;
  seedPortfolioDemo: typeof seedPortfolioDemo;
  sharepoint: typeof sharepoint;
  sharepointWebhook: typeof sharepointWebhook;
  sharepointWebhookDb: typeof sharepointWebhookDb;
  suppliers: typeof suppliers;
  systemSettings: typeof systemSettings;
  tasks: typeof tasks;
  testing: typeof testing;
  testing_calendar: typeof testing_calendar;
  testing_client_gantt: typeof testing_client_gantt;
  testing_dashboard_paint_shop: typeof testing_dashboard_paint_shop;
  testing_fakturownia_documents: typeof testing_fakturownia_documents;
  testing_finance_categories: typeof testing_finance_categories;
  testing_finance_custom_categories: typeof testing_finance_custom_categories;
  testing_gantt_calendar: typeof testing_gantt_calendar;
  testing_invoice_item_presets: typeof testing_invoice_item_presets;
  testing_ksef_direct: typeof testing_ksef_direct;
  testing_ksef_finance: typeof testing_ksef_finance;
  testing_machining_orders: typeof testing_machining_orders;
  testing_machining_templates: typeof testing_machining_templates;
  testing_notifications: typeof testing_notifications;
  testing_ocr_normalize: typeof testing_ocr_normalize;
  testing_order_categories: typeof testing_order_categories;
  testing_order_emails: typeof testing_order_emails;
  testing_order_material_orders: typeof testing_order_material_orders;
  testing_order_ocr: typeof testing_order_ocr;
  testing_order_production_stages: typeof testing_order_production_stages;
  testing_order_stage_assembly_checklist: typeof testing_order_stage_assembly_checklist;
  testing_order_stage_dates: typeof testing_order_stage_dates;
  testing_order_stage_kompletacja: typeof testing_order_stage_kompletacja;
  testing_orders: typeof testing_orders;
  testing_paint_shop_ocr: typeof testing_paint_shop_ocr;
  testing_paint_shop_orders: typeof testing_paint_shop_orders;
  testing_partner_acceptance: typeof testing_partner_acceptance;
  testing_partner_note_sender: typeof testing_partner_note_sender;
  testing_partners: typeof testing_partners;
  testing_perf_projections: typeof testing_perf_projections;
  testing_pz_emails: typeof testing_pz_emails;
  testing_pz_order_matching: typeof testing_pz_order_matching;
  testing_question_lists: typeof testing_question_lists;
  testing_quote_archive: typeof testing_quote_archive;
  testing_quote_groups: typeof testing_quote_groups;
  testing_quote_items: typeof testing_quote_items;
  testing_quote_search: typeof testing_quote_search;
  testing_search: typeof testing_search;
  testing_stage_material_items: typeof testing_stage_material_items;
  testing_super_admin_order_items: typeof testing_super_admin_order_items;
  testing_wms: typeof testing_wms;
  testing_wms_csv_import: typeof testing_wms_csv_import;
  users: typeof users;
  webhooks: typeof webhooks;
  wms: typeof wms;
  wmsCsvImport: typeof wmsCsvImport;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
