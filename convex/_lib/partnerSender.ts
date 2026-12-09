const GENERIC_PARTNER_LABELS = new Set([
  "adk",
  "adk okna",
  "adkcrm",
  "adk crm",
  "partner",
  "partner api",
  "api partner",
]);

function buildBlockedSet(partnerCompanyNames?: Array<string | undefined | null>): Set<string> {
  const set = new Set(GENERIC_PARTNER_LABELS);
  for (const name of partnerCompanyNames ?? []) {
    const norm = name?.trim().toLowerCase();
    if (norm) set.add(norm);
  }
  return set;
}

export function cleanPartnerPersonName(
  raw: string | undefined | null,
  partnerCompanyNames?: Array<string | undefined | null>
): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const blocked = buildBlockedSet(partnerCompanyNames);
  if (blocked.has(trimmed.toLowerCase())) {
    return undefined;
  }

  // Format: "Firma (Imię Nazwisko)" lub "Imię Nazwisko (Firma)"
  const parenMatch = trimmed.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch) {
    const outside = parenMatch[1]!.trim();
    const inside = parenMatch[2]!.trim();
    const outsideBlocked = blocked.has(outside.toLowerCase());
    const insideBlocked = blocked.has(inside.toLowerCase());
    if (outsideBlocked && !insideBlocked && inside) return inside;
    if (insideBlocked && !outsideBlocked && outside) return outside;
  }

  // Format: "ADK Okna - Imię Nazwisko" / "ADK Okna: Imię Nazwisko" / "Imię Nazwisko | ADK Okna"
  const sepParts = trimmed.split(/\s*(?:[-–—:|·])\s*/).map((p) => p.trim()).filter(Boolean);
  if (sepParts.length === 2) {
    const [first, second] = sepParts as [string, string];
    const firstBlocked = blocked.has(first.toLowerCase());
    const secondBlocked = blocked.has(second.toLowerCase());
    if (firstBlocked && !secondBlocked) return second;
    if (secondBlocked && !firstBlocked) return first;
  }

  return trimmed;
}

function extractNameFromObject(obj: unknown): string | undefined {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
  const rec = obj as Record<string, unknown>;

  if (typeof rec.fullName === "string" && rec.fullName.trim()) {
    return rec.fullName.trim();
  }
  const first =
    typeof rec.firstName === "string"
      ? rec.firstName.trim()
      : typeof rec.imie === "string"
        ? rec.imie.trim()
        : "";
  const last =
    typeof rec.lastName === "string"
      ? rec.lastName.trim()
      : typeof rec.nazwisko === "string"
        ? rec.nazwisko.trim()
        : "";
  if (first || last) {
    return `${first} ${last}`.trim();
  }
  if (typeof rec.name === "string" && rec.name.trim()) {
    return rec.name.trim();
  }
  return undefined;
}

function safeDecodeHeader(val: string | null | undefined): string | undefined {
  if (!val || !val.trim()) return undefined;
  const trimmed = val.trim();
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

export function extractPartnerSenderName(
  body: Record<string, unknown>,
  headers?: { get(name: string): string | null } | null,
  partnerCompanyNames?: Array<string | undefined | null>
): string | undefined {
  const stringCandidates: Array<unknown> = [
    body.partnerUserName,
    body.senderName,
    body.userFullName,
    body.fullName,
    body.userName,
    body.createdByName,
    typeof body.createdBy === "string" ? body.createdBy : undefined,
    extractNameFromObject(body.user),
    extractNameFromObject(body.sender),
    extractNameFromObject(body.author),
    extractNameFromObject(body.createdBy),
    body.authorName,
  ];

  for (const candidate of stringCandidates) {
    if (typeof candidate !== "string") continue;
    const cleaned = cleanPartnerPersonName(candidate, partnerCompanyNames);
    if (cleaned) return cleaned;
  }

  if (headers) {
    const headerCandidates = [
      safeDecodeHeader(headers.get("X-Partner-User")),
      safeDecodeHeader(headers.get("X-User-Name")),
      safeDecodeHeader(headers.get("X-Author-Name")),
    ];
    for (const h of headerCandidates) {
      const cleaned = cleanPartnerPersonName(h, partnerCompanyNames);
      if (cleaned) return cleaned;
    }
  }

  return undefined;
}
