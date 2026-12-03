export interface ExportableClient {
  name: string;
  type?: "individual" | "business";
  nip?: string;
  contactPerson?: string;
  street?: string;
  postalCity?: string;
  phoneRaw?: string;
  email?: string;
  createdAt: number;
}

function escapeCsvCell(raw: string | undefined | null): string {
  const str = (raw ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (str.includes(";") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatIsoDate(timestampMs: number): string {
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildClientsCsv(clients: ExportableClient[]): string {
  const headers = [
    "Nazwa / firma",
    "Typ",
    "NIP",
    "Osoba kontaktowa",
    "Ulica",
    "Kod, miasto",
    "Telefon",
    "E-mail",
    "Data dodania",
  ];

  const rows = clients.map((c) => [
    escapeCsvCell(c.name),
    escapeCsvCell(c.type === "business" ? "Firma" : "Osoba prywatna"),
    escapeCsvCell(c.nip),
    escapeCsvCell(c.contactPerson),
    escapeCsvCell(c.street),
    escapeCsvCell(c.postalCity),
    escapeCsvCell(c.phoneRaw),
    escapeCsvCell(c.email),
    escapeCsvCell(formatIsoDate(c.createdAt)),
  ]);

  return [headers.join(";"), ...rows.map((r) => r.join(";"))].join("\r\n");
}

export function downloadClientsCsv(clients: ExportableClient[]): void {
  const csv = buildClientsCsv(clients);
  const bom = "\uFEFF";
  const blob = new Blob([bom, csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const today = formatIsoDate(Date.now());
  const link = document.createElement("a");
  link.href = url;
  link.download = `klienci_${today}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
