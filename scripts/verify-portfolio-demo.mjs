import { execFileSync } from "node:child_process";

function runConvexQuery(fnName) {
  const raw = execFileSync("npx", ["convex", "run", fnName], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(raw);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

console.log("=== Weryfikacja danych demo portfolio (local Convex dev) ===");
const report = runConvexQuery("seedPortfolioDemo:verifyPortfolioDemo");
console.log(JSON.stringify(report, null, 2));

const requiredStatuses = [
  "nowe",
  "akceptacja",
  "kompletacja",
  "produkcja",
  "montaz",
  "gotowe",
];
for (const status of requiredStatuses) {
  assert(
    (report.byStatus[status] ?? 0) >= 2,
    `Status "${status}" powinien mieć co najmniej 2 zlecenia (jest: ${report.byStatus[status] ?? 0})`,
  );
}

const byProjectTypeMap = new Map(
  report.byProjectType.map((entry) => [entry.name, entry.count]),
);

const requiredTypes = [
  "Zadaszenia",
  "Pergola",
  "Stolarka aluminiowa",
  "Fasady szklane",
  "Osłony okienne",
];
for (const pt of requiredTypes) {
  assert(
    (byProjectTypeMap.get(pt) ?? 0) >= 2,
    `Kategoria "${pt}" powinna mieć co najmniej 2 zlecenia (jest: ${byProjectTypeMap.get(pt) ?? 0})`,
  );
}

assert(report.totalActiveOrders === 18, `Oczekiwano 18 aktywnych zleceń, jest ${report.totalActiveOrders}`);
assert(report.ganttDefaultOrders === 10, `Oczekiwano 10 zleceń w domyślnym Gancie, jest ${report.ganttDefaultOrders}`);
assert(report.totalStages >= 7, `Oczekiwano min. 7 etapów produkcji, jest ${report.totalStages}`);
assert(report.totalKompletacjaItems >= 20, `Oczekiwano min. 20 pozycji kompletacji, jest ${report.totalKompletacjaItems}`);
assert(report.totalAssemblyChecklistItems >= 20, `Oczekiwano min. 20 pozycji checklisty montażowej, jest ${report.totalAssemblyChecklistItems}`);

const v = report.variants;
assert(v.withCustomLabel >= 15, "Brak zleceń z etykietą własną (customLabel)");
assert(v.withoutCustomLabel >= 1, "Brak wariantu karty z samym numerem zlecenia (bez customLabel)");
assert(v.withGroup >= 6, "Brak zleceń powiązanych w grupach (groupId)");
assert(v.partialProgressCount >= 4, "Brak wariantu częściowego postępu zadań na karcie Kanban");
assert(v.completeProgressCount >= 4, "Brak wariantu ukończonego (100%) postępu zadań na karcie Kanban");
assert(v.zeroProgressCount >= 1, "Brak wariantu 0% postępu zadań na karcie Kanban");
assert(v.stagesWithKompletacja >= 5, "Brak pasków fazy Kompletacja na etapach");
assert(v.stagesWithProduction >= 5, "Brak pasków fazy Produkcja na etapach");
assert(v.stagesWithReadyForRelease >= 5, "Brak pasków fazy Gotowe do wydania na etapach");
assert(v.stagesWithDelivery >= 3, "Brak znaczników fazy Odbiór na etapach");
assert(v.stagesWithAssembly >= 5, "Brak pasków fazy Montaż na etapach");
assert(v.stagesWithPartialProdProgress >= 2, "Brak częściowego postępu produkcji na paskach Gantta");
assert(v.stagesWithCompleteProdProgress >= 1, "Brak ukończonego (100%) postępu produkcji na paskach Gantta");

assert(report.orphans.stages === 0, `Wykryto osierocone etapy: ${report.orphans.stages}`);
assert(report.orphans.kompletacjaItems === 0, `Wykryto osierocone pozycje kompletacji: ${report.orphans.kompletacjaItems}`);
assert(report.orphans.assemblyChecklistItems === 0, `Wykryto osierocone pozycje checklisty montażowej: ${report.orphans.assemblyChecklistItems}`);
assert(report.adminProfileName === "Jan Kowalski", `Oczekiwano nazwy profilu "Jan Kowalski", jest: ${report.adminProfileName}`);
assert(report.usersWithZapora === 0, `Wykryto użytkowników z nazwiskiem Zapora: ${report.usersWithZapora}`);

console.log("[PASS] Wszystkie warianty Kanbanu i Harmonogramu etapów zweryfikowane pomyślnie!");
