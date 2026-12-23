import { execFileSync } from "node:child_process";

console.log("=== Test automatyczny: Akceptacja zleceń partnerskich (local Convex dev) ===");

const raw = execFileSync(
  "npx",
  ["convex", "run", "testing_partner_acceptance:runPartnerAcceptanceTests"],
  {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  },
);

const result = JSON.parse(raw);
console.log(JSON.stringify(result, null, 2));

if (result.status !== "PASS" || result.checksPassed !== 9) {
  throw new Error(`Nieoczekiwany wynik testu: ${raw}`);
}

console.log("[PASS] Wszystkie 9 asercji zapisu/odczytu i blokady akceptacji partnera przeszły pomyślnie!");
