#!/usr/bin/env node
/**
 * Test automatyczny — Import CSV -> PZ w WMS (parser + zapis/odczyt w bazie Convex).
 * Uruchamianie: npx tsx scripts/test-wms-csv-import.ts
 */

import assert from "node:assert/strict";
import {
  applyMappingToCsv,
  computeGlassThicknessMm,
  matchPresetSchema,
  parseCsvRaw,
} from "../app/admin/wms/_lib/csvPzParser";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ConvexHttpClient } = require("convex/browser");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require("../convex/_generated/api");
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("dotenv").config({ path: ".env.local" });

const SAMPLE_CSV = `Nr stojaka;Nr zam. wg odb.;Nr zam. wg dost.;Pozycja;Szer;Wys;M2;Kg;Szt;Zlecenie;Opis;M2/stojak;Szt/stojak;Kod;S;KOD SZYBY;
X52064AA1Z;ST-260806624;5340269;2;1917;1875;3,59;161,75;1;ST-260806624 PRODUKCJA;PLTHXN6/RCCZ16GASAR/PLC6/RCCZ16GASAR/PLTHXN6;15,31;4;;2026.09.09 20:02:00;05340269002001;
X52064AA1Z;ST-260806624;5340269;1;1912;1875;3,59;161,32;1;ST-260806624 PRODUKCJA;PLTHXN6/RCCZ16GASAR/PLC6/RCCZ16GASAR/PLTHXN6;15,31;4;;2026.09.09 20:02:00;05340269001001;
X52064AA1Z;ST-260806624;5340269;3;1984;2046;4,06;182,67;1;ST-260806624 PRODUKCJA;PLTHXN6/RCCZ16GASAR/PLC6/RCCZ16GASAR/PLTHXN6;15,31;4;;2026.09.09 20:02:00;05340269003001;
X52064AA1Z;ST-260806624;5340269;4;1989;2046;4,07;183,13;1;ST-260806624 PRODUKCJA;PLTHXN6/RCCZ16GASAR/PLC6/RCCZ16GASAR/PLTHXN6;15,31;4;;2026.09.09 20:02:00;05340269004001;
X04089AL1Z;ST-260806624;5340269;9;1134;230;0,15;4,36;1;ST-260806624 PRODUKCJA;PLTHXN4/RCCZ18GASAR/PLC4/RCCZ18GASAR/PLTHXN4;17,94;9;;2026.09.09 20:02:00;05340269009001;
X04089AL1Z;ST-260806624;5340269;6;1134;230;0,15;4,36;1;ST-260806624 PRODUKCJA;PLTHXN4/RCCZ18GASAR/PLC4/RCCZ18GASAR/PLTHXN4;17,94;9;;2026.09.09 20:02:00;05340269006001;
X04089AL1Z;ST-260806624;5340269;5;1042;1884;1,96;58,89;1;ST-260806624 PRODUKCJA;PLTHXN4/RCCZ18GASAR/PLC4/RCCZ18GASAR/PLTHXN4;17,94;9;;2026.09.09 20:02:00;05340269005001;
X04089AL1Z;ST-260908402 ;5340521;2;1152;1927;2,22;77,70;1;ST-260908402;L331PLTHXN/RCCZ18GASAR/PLC4/RCCZ16GASAR/PLTHXN4;17,94;9;;2026.09.09 20:02:00;05340521002001;
X04089AL1Z;ST-260908402 ;5340521;1;1152;1927;2,22;77,70;1;ST-260908402;L331PLTHXN/RCCZ18GASAR/PLC4/RCCZ16GASAR/PLTHXN4;17,94;9;;2026.09.09 20:02:00;05340521001001;
X04089AL1Z;ST-260806624;5340269;8;1134;2689;2,93;131,99;1;ST-260806624 PRODUKCJA;PLTHXN6/RCCZ16GASAR/PLC6/RCCZ14GASAR/PLTHXN6;17,94;9;;2026.09.09 20:02:00;05340269008001;
X04089AL1Z;ST-260806624;5340269;11;1134;2689;2,93;131,99;1;ST-260806624 PRODUKCJA;PLTHXN6/RCCZ16GASAR/PLC6/RCCZ14GASAR/PLTHXN6;17,94;9;;2026.09.09 20:02:00;05340269011001;
X04089AL1Z;ST-260806624;5340269;7;1134;2475;2,69;80,71;1;ST-260806624 PRODUKCJA;PLTHXN4/RCCZ18GASAR/PLC4/RCCZ18GASAR/PLTHXN4;17,94;9;;2026.09.09 20:02:00;05340269007001;
X04089AL1Z;ST-260806624;5340269;10;1134;2474;2,69;80,69;1;ST-260806624 PRODUKCJA;PLTHXN4/RCCZ18GASAR/PLC4/RCCZ18GASAR/PLTHXN4;17,94;9;;2026.09.09 20:02:00;05340269010001;
X49817AL1Z;ST-260909104;5340830;1;2280;573;1,31;19,60;1;ST-260909104;;8,92;6;;2026.09.09 20:02:00;05340830001001;
X49817AL1Z;ST-260909104;5340830;2;2280;573;1,31;19,60;1;ST-260909104;;8,92;6;;2026.09.09 20:02:00;05340830002001;
X49817AL1Z;ST-260806724;5340778;2;855;1802;1,54;46,22;1;ST-260806724;L331/RCCZ14GASAR/L331PLTHXN;8,92;6;;2026.09.09 20:02:00;05340778002001;
X49817AL1Z;ST-260806724;5340778;2;855;1802;1,54;46,22;1;ST-260806724;L331/RCCZ14GASAR/L331PLTHXN;8,92;6;;2026.09.09 20:02:00;05340778002002;
X49817AL1Z;ST-260806724;5340778;3;952;1802;1,72;51,47;1;ST-260806724;L331/RCCZ14GASAR/L331PLTHXN;8,92;6;;2026.09.09 20:02:00;05340778003001;
X49817AL1Z;ST-260806724;5340778;1;804;1876;1,51;45,25;1;ST-260806724;L331/RCCZ14GASAR/L331PLTHXN;8,92;6;;2026.09.09 20:02:00;05340778001001;`;

function testParser() {
  console.log("🧪 Test 1: Parser CSV (próbka 19-wierszowa)");
  const raw = parseCsvRaw(SAMPLE_CSV);
  assert.equal(raw.delimiter, ";");
  assert.equal(raw.headers.length, 16, "Końcowy średnik nie tworzy pustej 17. kolumny");
  assert.equal(raw.rows.length, 19);

  const preset = matchPresetSchema(raw.headers);
  assert.ok(preset, "Rozpoznano preset Pilkington");

  const parsed = applyMappingToCsv(raw.headers, raw.rows, preset);
  assert.equal(parsed.totals.totalLines, 19);
  assert.equal(parsed.totals.totalPieces, 19);
  assert.equal(parsed.totals.rackCount, 3);
  assert.equal(parsed.supplierOrders.length, 4);
  assert.equal(parsed.recipientOrders.length, 4);
  assert.ok(parsed.recipientOrders.includes("ST-260908402"), "Usunięto końcową spację z numeru zamówienia");

  assert.equal(parsed.lines[0].widthMm, 1917);
  assert.equal(parsed.lines[0].heightMm, 1875);
  assert.equal(parsed.lines[0].thicknessMm, 50);
  assert.equal(parsed.lines[0].weightKg, 161.75);
  assert.equal(parsed.lines[0].areaM2, 3.59);
  assert.equal(parsed.lines[0].ssccCode, "05340269002001");

  assert.equal(computeGlassThicknessMm("PLTHXN4/RCCZ18GASAR/PLC4/RCCZ18GASAR/PLTHXN4"), 48);
  assert.equal(computeGlassThicknessMm("L331PLTHXN/RCCZ18GASAR/PLC4/RCCZ16GASAR/PLTHXN4"), 48);
  assert.equal(computeGlassThicknessMm("L331/RCCZ14GASAR/L331PLTHXN"), 26);
  assert.ok(
    parsed.warnings.some((w) => w.includes("2 poz. nie ma uzupełnionej kolumny")),
    "Wykryto ostrzeżenie o pustym polu Opis w 2 wierszach",
  );
  console.log("  ✅ Wszystkie asercje parsera CSV przeszły!\n");
}

async function testConvexDb() {
  const CONVEX_URL = process.env.NEXT_PUBLIC_CONVEX_URL ?? "http://127.0.0.1:3212";
  console.log(`🧪 Test 2: Zapis i odczyt w bazie Convex (${CONVEX_URL})`);
  const client = new ConvexHttpClient(CONVEX_URL);
  const results: string[] = await client.mutation(api.testing_wms_csv_import.runCsvImportTest, {});
  for (const r of results) console.log(`  ${r}`);
  console.log("\n✅ Wszystkie testy (Parser + Convex DB) przeszły!\n");
}

async function main() {
  testParser();
  await testConvexDb();
}

main().catch((err) => {
  console.error("\n💥 Test NIE przeszedł:", err);
  process.exit(1);
});
