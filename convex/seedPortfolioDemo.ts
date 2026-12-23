import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { computeOrderChecklistProgress } from "./_lib/orderChecklistProgress";

type OrderStatus =
  | "nowe"
  | "akceptacja"
  | "kompletacja"
  | "produkcja"
  | "montaz"
  | "gotowe";

function getWarsawTodayIso(): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Warsaw",
  }).format(new Date());
}

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

interface DemoChecklistSpec {
  done: number;
  titles: string[];
}

interface DemoKompletacjaItemSpec {
  itemLp: number;
  name: string;
  quantity: number;
  unit: string;
  status: "todo" | "ordered" | "ready";
}

interface DemoAssemblyChecklistSpec {
  label: string;
  quantity?: number;
  unit?: string;
  checked: boolean;
}

interface DemoStageSpec {
  name: string;
  color: string;
  itemLps: number[];
  producedItemLps: number[];
  kompOffset?: [number, number];
  prodOffset?: [number, number];
  readyOffset?: [number, number];
  deliveryOffset?: number;
  asmOffset?: [number, number];
  kompletacjaItems?: DemoKompletacjaItemSpec[];
  assemblyChecklist?: DemoAssemblyChecklistSpec[];
}

interface DemoOrderSpec {
  orderNumber: string;
  customLabel?: string;
  status: OrderStatus;
  projectType: string[];
  client: {
    name: string;
    email: string;
    phone: string;
    street: string;
    postalCity: string;
    type: "business" | "individual";
    nip?: string;
    contactPerson?: string;
  };
  investmentAddress?: string;
  ownerIndex: number;
  groupId?: string;
  groupName?: string;
  deadlineOffset: number;
  kompOffset?: [number, number];
  prodOffset?: [number, number];
  readyOffset?: [number, number];
  deliveryOffset?: number;
  asmOffset?: [number, number];
  items: Array<{
    lp: number;
    description: string;
    quantity: number;
    unit: string;
    priceNetto: number;
  }>;
  checklist?: DemoChecklistSpec;
  stages?: DemoStageSpec[];
}

const DEMO_PROJECT_TYPES = [
  {
    name: "Zadaszenia",
    color: "#79c0ff",
    categoryName: "Zadaszenia",
    categoryCode: "ZA",
    description: "Zadaszenia tarasowe aluminiowo-szklane",
  },
  {
    name: "Pergola",
    color: "#56d364",
    categoryName: "Pergola",
    categoryCode: "PE",
    description: "Pergole bioklimatyczne i lamelowe",
  },
  {
    name: "Stolarka aluminiowa",
    color: "#db61a2",
    categoryName: "Stolarka aluminiowa",
    categoryCode: "ST",
    description: "Okna, drzwi, witryny i systemy HS",
  },
  {
    name: "Fasady szklane",
    color: "#f59e0b",
    categoryName: "Fasady szklane",
    categoryCode: "FA",
    description: "Ściany słupowo-ryglowe i konstrukcje EI30",
  },
  {
    name: "Osłony okienne",
    color: "#a78bfa",
    categoryName: "Osłony okienne",
    categoryCode: "OS",
    description: "Żaluzje fasadowe oraz rolety screen ZIP",
  },
];

const DEMO_OWNERS = [
  { name: "Anna Nowak", email: "anna.nowak@exalco-demo.pl" },
  { name: "Piotr Kowalczyk", email: "piotr.kowalczyk@exalco-demo.pl" },
  { name: "Katarzyna Zielińska", email: "katarzyna.zielinska@exalco-demo.pl" },
  { name: "Marek Kamiński", email: "marek.kaminski@exalco-demo.pl" },
];

const DEMO_ORDERS: DemoOrderSpec[] = [
  // ═══ NOWE (3) ═══
  {
    orderNumber: "ST-2612-041",
    customLabel: "Rezydencja Konstancin — witryny",
    status: "nowe",
    projectType: ["Stolarka aluminiowa"],
    client: {
      name: "Studio Architektury Kwadrat",
      email: "biuro@studiokwadrat-demo.pl",
      phone: "+48 502 410 820",
      street: "ul. Mokotowska 48/6",
      postalCity: "00-543 Warszawa",
      type: "business",
      nip: "5213904412",
      contactPerson: "arch. Tomasz Wróbel",
    },
    investmentAddress: "ul. Piłsudskiego 18, Konstancin-Jeziorna",
    ownerIndex: 0,
    groupId: "grp-osiedle-konstancin",
    groupName: "Osiedle Konstancin",
    deadlineOffset: 28,
    items: [
      {
        lp: 1,
        description: "MB-86 SI — Witryny narożne 3600×2850, RAL 7016 MAT, pakiet 44.2/18/4/18/44.2",
        quantity: 3,
        unit: "szt.",
        priceNetto: 14200,
      },
      {
        lp: 2,
        description: "MB-77HS — Drzwi podnoszono-przesuwne 4800×2750, próg niski, RAL 7016 MAT",
        quantity: 1,
        unit: "szt.",
        priceNetto: 24800,
      },
    ],
    checklist: {
      done: 1,
      titles: [
        "Weryfikacja dokumentacji projektowej",
        "Umówienie pomiaru laserowego na budowie",
        "Dobór okuć i pochwytów ze stali szczotkowanej",
        "Akceptacja rysunków warsztatowych przez inwestora",
        "Zlecenie wyceny szkła wielkogabarytowego",
        "Zatwierdzenie harmonogramu dostaw",
      ],
    },
  },
  {
    orderNumber: "PE-2612-042",
    customLabel: "Pergola bioklimatyczna taras VIP",
    status: "nowe",
    projectType: ["Pergola"],
    client: {
      name: "Hotel Zatoka Sopot",
      email: "inwestycje@hotelzatoka-demo.pl",
      phone: "+48 58 712 34 90",
      street: "al. Wojska Polskiego 12",
      postalCity: "81-769 Sopot",
      type: "business",
      nip: "5851428801",
      contactPerson: "Karolina Dąbrowska",
    },
    investmentAddress: "al. Wojska Polskiego 12, Sopot",
    ownerIndex: 1,
    deadlineOffset: 32,
    items: [
      {
        lp: 1,
        description: "Pergola bioklimatyczna 7000×4200, lamele obrotowe 135°, LED RGBW + czujnik wiatru",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 54900,
      },
      {
        lp: 2,
        description: "Zabudowa przesuwna bezramowa — szkło hartowane 10 mm ESG",
        quantity: 2,
        unit: "kpl.",
        priceNetto: 12400,
      },
    ],
    checklist: {
      done: 0,
      titles: [
        "Audyt nośności płyty tarasowej",
        "Uzgodnienie wyprowadzeń zasilania 230V",
        "Potwierdzenie koloru konstrukcji i lameli",
        "Wysłanie specyfikacji do działu technicznego",
      ],
    },
  },
  {
    orderNumber: "ZA-2612-043",
    // Brak customLabel — celowo prezentuje wariant karty z samym numerem zlecenia
    status: "nowe",
    projectType: ["Zadaszenia"],
    client: {
      name: "Kamil Nowicki",
      email: "kamil.nowicki@demo-klient.pl",
      phone: "+48 601 884 210",
      street: "ul. Sosnowa 14",
      postalCity: "05-500 Piaseczno",
      type: "individual",
    },
    investmentAddress: "ul. Sosnowa 14, Piaseczno",
    ownerIndex: 2,
    deadlineOffset: 25,
    items: [
      {
        lp: 1,
        description: "Zadaszenie tarasowe aluminiowe 5200×3500, szkło klejone 44.2 mleczne, RAL 9005",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 26800,
      },
    ],
  },

  // ═══ AKCEPTACJA (2) ═══
  {
    orderNumber: "FA-2612-038",
    customLabel: "Fasada wejściowa — Biuro Park",
    status: "akceptacja",
    projectType: ["Fasady szklane"],
    client: {
      name: "Vistula Development Sp. z o.o.",
      email: "realizacje@vistuladev-demo.pl",
      phone: "+48 22 618 44 10",
      street: "ul. Klimczaka 15",
      postalCity: "02-797 Warszawa",
      type: "business",
      nip: "9512480019",
      contactPerson: "Michał Kowalewski",
    },
    investmentAddress: "ul. Klimczaka 15, Warszawa Wilanów",
    ownerIndex: 0,
    groupId: "grp-biuro-park",
    groupName: "Biuro Park Wilanów",
    deadlineOffset: 24,
    items: [
      {
        lp: 1,
        description: "MC-Wall — Fasada słupowo-ryglowa 8400×4600, szkło selektywne 66.2/18/44.2",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 68500,
      },
      {
        lp: 2,
        description: "Drzwi automatyczne przesuwne dwuskrzydłowe z napędem GEZE Slimdrive",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 27900,
      },
    ],
    checklist: {
      done: 3,
      titles: [
        "Weryfikacja obliczeń statycznych słupów fasadowych",
        "Zatwierdzenie detali obróbek blacharskich",
        "Podpisanie protokołu pomiarowego",
        "Akceptacja kosztorysu zamiennego przez inwestora",
        "Zaksięgowanie zaliczki 40%",
      ],
    },
  },
  {
    orderNumber: "OS-2612-039",
    customLabel: "Żaluzje fasadowe C80 — 18 szt.",
    status: "akceptacja",
    projectType: ["Osłony okienne"],
    client: {
      name: "Nordic Bau Sp. z o.o.",
      email: "zamowienia@nordicbau-demo.pl",
      phone: "+48 58 621 90 15",
      street: "al. Grunwaldzka 212",
      postalCity: "80-266 Gdańsk",
      type: "business",
      nip: "5842765120",
      contactPerson: "Paweł Jankowski",
    },
    investmentAddress: "ul. Słoneczna 9, Gdynia Orłowo",
    ownerIndex: 3,
    deadlineOffset: 21,
    items: [
      {
        lp: 1,
        description: "Żaluzje fasadowe C80 podtynkowe z napędem Somfy IO, RAL 7016",
        quantity: 18,
        unit: "szt.",
        priceNetto: 2150,
      },
      {
        lp: 2,
        description: "Centrala pogodowa + konfiguracja scen słonecznych",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 3200,
      },
    ],
    checklist: {
      done: 4,
      titles: [
        "Zestawienie wymiarów skrzynek podtynkowych",
        "Sprawdzenie prowadnic z projektem elewacji",
        "Dobór silników i centralki Somfy",
        "Gotowe do uruchomienia kompletacji",
      ],
    },
  },

  // ═══ W KOMPLETACJI (3 — widoczne również w Harmonogramie etapów) ═══
  {
    orderNumber: "ST-2612-031",
    customLabel: "Apartamenty Brzozowa — Bud. A",
    status: "kompletacja",
    projectType: ["Stolarka aluminiowa"],
    client: {
      name: "Vistula Development Sp. z o.o.",
      email: "realizacje@vistuladev-demo.pl",
      phone: "+48 22 618 44 10",
      street: "ul. Klimczaka 15",
      postalCity: "02-797 Warszawa",
      type: "business",
      nip: "9512480019",
      contactPerson: "Michał Kowalewski",
    },
    investmentAddress: "ul. Brzozowa 24A, Warszawa Mokotów",
    ownerIndex: 0,
    groupId: "grp-brzozowa",
    groupName: "Apartamenty Brzozowa",
    deadlineOffset: 19,
    kompOffset: [-2, 2],
    prodOffset: [3, 8],
    readyOffset: [9, 10],
    deliveryOffset: 11,
    asmOffset: [12, 16],
    items: [
      {
        lp: 1,
        description: "MB-86 Aero — Witryny parterowe 3200×2650, RAL 7021 MAT",
        quantity: 4,
        unit: "szt.",
        priceNetto: 9800,
      },
      {
        lp: 2,
        description: "MB-86 Aero — Drzwi wejściowe klatkowe z elektrozaczepem",
        quantity: 2,
        unit: "szt.",
        priceNetto: 8900,
      },
      {
        lp: 3,
        description: "MC-Wall — Przeszklenie klatki schodowej 2800×6400",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 21400,
      },
      {
        lp: 4,
        description: "PE78N — Okna rozwierno-uchylne 1800×2300 z ukrytymi zawiasami",
        quantity: 6,
        unit: "szt.",
        priceNetto: 3150,
      },
      {
        lp: 5,
        description: "PE78N — Balkony dwuskrzydłowe z ruchomym słupkiem",
        quantity: 4,
        unit: "szt.",
        priceNetto: 4200,
      },
    ],
    checklist: {
      done: 4,
      titles: [
        "Weryfikacja zestawienia profili w systemie",
        "Zamówienie szkła zespolonego 3-szybowego",
        "Zamówienie okuć Roto i ukrytych zawiasów",
        "Potwierdzenie dostawy uszczelek i łączników",
        "Odbiór profili z lakierni RAL 7021 MAT",
        "Kompletacja obróbek parapetowych",
        "Przekazanie pakietu dokumentacji na produkcję",
      ],
    },
    stages: [
      {
        name: "ETAP 1 — Konstrukcje fasadowe",
        color: "#8b5cf6",
        itemLps: [1, 2, 3],
        producedItemLps: [],
        kompOffset: [-2, 2],
        prodOffset: [3, 8],
        readyOffset: [9, 10],
        deliveryOffset: 11,
        asmOffset: [12, 15],
        kompletacjaItems: [
          { itemLp: 1, name: "Profile główne MB-86 Aero RAL 7021 MAT", quantity: 42, unit: "szt.", status: "ready" },
          { itemLp: 1, name: "Pakiety szybowe 44.2/16/4/16/44.2 Ug=0.5", quantity: 8, unit: "szt.", status: "ready" },
          { itemLp: 2, name: "Elektrozaczepy rewersyjne + samozamykacze GEZE", quantity: 2, unit: "kpl.", status: "ready" },
          { itemLp: 3, name: "Słupy fasadowe MC-Wall 165 mm + konsolki", quantity: 6, unit: "kpl.", status: "ordered" },
        ],
        assemblyChecklist: [
          { label: "Konsole montażowe i kotwy chemiczne Fischer", quantity: 48, unit: "szt.", checked: true },
          { label: "Taśmy paroszczelne i paroprzepuszczalne illbruck", quantity: 12, unit: "rol.", checked: false },
          { label: "Przyssawki próżniowe + mini-żuraw na plac", quantity: 1, unit: "kpl.", checked: false },
          { label: "Protokół odbioru etapowego Bud. A", quantity: 1, unit: "szt.", checked: false },
        ],
      },
      {
        name: "ETAP 2 — Okna rozwierno-uchylne",
        color: "#ec4899",
        itemLps: [4, 5],
        producedItemLps: [],
        kompOffset: [1, 5],
        prodOffset: [6, 11],
        readyOffset: [12, 13],
        asmOffset: [14, 17],
        kompletacjaItems: [
          { itemLp: 4, name: "Profile ościeżnicowe i skrzydłowe PE78N", quantity: 36, unit: "szt.", status: "ready" },
          { itemLp: 4, name: "Zestawy ukrytych zawiasów Roto Designo", quantity: 10, unit: "kpl.", status: "ordered" },
          { itemLp: 5, name: "Klamki aluminiowe Hoppe Secustik RAL 7021", quantity: 10, unit: "szt.", status: "todo" },
        ],
        assemblyChecklist: [
          { label: "Kliny podporowe i podkładki szklenia", quantity: 4, unit: "opak.", checked: false },
          { label: "Pianki montażowe niskoprężne", quantity: 18, unit: "szt.", checked: false },
          { label: "Kontrola regulacji skrzydeł po montażu", checked: false },
        ],
      },
    ],
  },
  {
    orderNumber: "FA-2612-032",
    customLabel: "Ściana słupowo-ryglowa Lobby",
    status: "kompletacja",
    projectType: ["Fasady szklane"],
    client: {
      name: "Nordic Bau Sp. z o.o.",
      email: "zamowienia@nordicbau-demo.pl",
      phone: "+48 58 621 90 15",
      street: "al. Grunwaldzka 212",
      postalCity: "80-266 Gdańsk",
      type: "business",
      nip: "5842765120",
      contactPerson: "Paweł Jankowski",
    },
    investmentAddress: "ul. Łąkowa 31, Gdańsk Śródmieście",
    ownerIndex: 1,
    deadlineOffset: 22,
    kompOffset: [-1, 4],
    prodOffset: [5, 11],
    readyOffset: [12, 13],
    deliveryOffset: 14,
    asmOffset: [15, 19],
    items: [
      {
        lp: 1,
        description: "MB-SR50N — Fasada główna Lobby 11200×5200, szkło przeciwsłoneczne Cool-Lite",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 108500,
      },
      {
        lp: 2,
        description: "Obróbki attykowe i maskownice aluminiowe gr. 2 mm, RAL 9007",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 23500,
      },
    ],
    checklist: {
      done: 2,
      titles: [
        "Akceptacja rysunków wykonawczych przez generalnego wykonawcę",
        "Zamówienie profili MB-SR50N",
        "Potwierdzenie terminu dostawy szkła Cool-Lite",
        "Zamówienie cięcia i gięcia obróbek blacharskich",
        "Uzgodnienie wjazdu HDS na teren budowy",
        "Kompletacja dokumentacji CE i atestów",
      ],
    },
  },
  {
    orderNumber: "PE-2612-033",
    customLabel: "Pergola lamelowa 6×4m + ZIP",
    status: "kompletacja",
    projectType: ["Pergola"],
    client: {
      name: "Restauracja Zielona Oliwka",
      email: "biuro@zielonaoliwka-demo.pl",
      phone: "+48 12 411 65 20",
      street: "ul. Zabłocie 23",
      postalCity: "30-701 Kraków",
      type: "business",
      nip: "6793182204",
      contactPerson: "Magdalena Lis",
    },
    investmentAddress: "ul. Zabłocie 23, Kraków",
    ownerIndex: 2,
    deadlineOffset: 15,
    kompOffset: [0, 3],
    prodOffset: [4, 8],
    readyOffset: [9, 10],
    asmOffset: [11, 13],
    items: [
      {
        lp: 1,
        description: "Pergola lamelowa 6000×4000, konstrukcja RAL 9005, lamele RAL 7035 + LED",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 36500,
      },
      {
        lp: 2,
        description: "Rolety boczne Screen ZIP z tkaniną Sergé 5% — 3 ściany",
        quantity: 3,
        unit: "szt.",
        priceNetto: 3800,
      },
    ],
    checklist: {
      done: 5,
      titles: [
        "Pomiar ogródka restauracyjnego",
        "Dostawa profili konstrukcyjnych",
        "Odbiór silników Somfy i zasilaczy LED",
        "Tkaniny screen ZIP na magazynie",
        "Gotowe do wydania na produkcję",
      ],
    },
  },

  // ═══ W PRODUKCJI (4 — widoczne również w Harmonogramie etapów) ═══
  {
    orderNumber: "ST-2612-024",
    customLabel: "Apartamenty Brzozowa — Bud. B",
    status: "produkcja",
    projectType: ["Stolarka aluminiowa"],
    client: {
      name: "Vistula Development Sp. z o.o.",
      email: "realizacje@vistuladev-demo.pl",
      phone: "+48 22 618 44 10",
      street: "ul. Klimczaka 15",
      postalCity: "02-797 Warszawa",
      type: "business",
      nip: "9512480019",
      contactPerson: "Michał Kowalewski",
    },
    investmentAddress: "ul. Brzozowa 24B, Warszawa Mokotów",
    ownerIndex: 0,
    groupId: "grp-brzozowa",
    groupName: "Apartamenty Brzozowa",
    deadlineOffset: 14,
    kompOffset: [-9, -6],
    prodOffset: [-5, 2],
    readyOffset: [3, 4],
    deliveryOffset: 5,
    asmOffset: [6, 12],
    items: [
      { lp: 1, description: "PE78N — Witryna parterowa W1 (3400×2700), RAL 7021 MAT", quantity: 2, unit: "szt.", priceNetto: 11200 },
      { lp: 2, description: "PE78N — Witryna parterowa W2 (2800×2700), RAL 7021 MAT", quantity: 2, unit: "szt.", priceNetto: 9400 },
      { lp: 3, description: "PE78N — Drzwi wejściowe główne z pochwytem 1800 mm", quantity: 1, unit: "szt.", priceNetto: 13800 },
      { lp: 4, description: "MB-77HS — Tarasowe przesuwne Piętro I (4200×2500)", quantity: 2, unit: "szt.", priceNetto: 21500 },
      { lp: 5, description: "PE78N — Okna narożne Piętro I i II (2400×2400)", quantity: 4, unit: "szt.", priceNetto: 7800 },
      { lp: 6, description: "PE78N — Okna sypialniane z pakietem akustycznym 42 dB", quantity: 4, unit: "szt.", priceNetto: 5400 },
      { lp: 7, description: "PE78EI — Drzwi ppoż. EI30 z samozamykaczem DORMA TS93", quantity: 2, unit: "szt.", priceNetto: 12900 },
      { lp: 8, description: "PE78EI — Ścianka ppoż. EI30 z naświetlem górnym", quantity: 1, unit: "szt.", priceNetto: 14800 },
    ],
    checklist: {
      done: 6,
      titles: [
        "Weryfikacja dokumentacji wykonawczej",
        "Pomiar końcowy otworów Bud. B",
        "Kompletacja profili i uszczelek",
        "Dostawa szkła Contraflam EI30",
        "Uruchomienie cięcia na centrum CNC",
        "Potwierdzenie ekipy montażowej na etap 1",
      ],
    },
    stages: [
      {
        name: "ETAP 1 — Parter i witryny",
        color: "#0ea5e9",
        itemLps: [1, 2, 3],
        producedItemLps: [1, 2, 3],
        kompOffset: [-9, -6],
        prodOffset: [-5, -1],
        readyOffset: [0, 1],
        deliveryOffset: 2,
        asmOffset: [3, 6],
        kompletacjaItems: [
          { itemLp: 1, name: "Profile PE78N RAL 7021 MAT", quantity: 28, unit: "szt.", status: "ready" },
          { itemLp: 1, name: "Pakiety szybowe 44.2/18/4/18/44.2", quantity: 4, unit: "szt.", status: "ready" },
          { itemLp: 2, name: "Uszczelki przylgowe i kliny szklenia", quantity: 1, unit: "kpl.", status: "ready" },
          { itemLp: 3, name: "Pochwyt nierdzewny 1800 mm + zamek wielopunktowy", quantity: 1, unit: "kpl.", status: "ready" },
        ],
        assemblyChecklist: [
          { label: "Konsole ciepłego montażu + śruby ramowe", quantity: 40, unit: "szt.", checked: true },
          { label: "Taśmy EPDM i klej butylowy", quantity: 6, unit: "rol.", checked: true },
          { label: "Stojaki transportowe i pasy mocujące", quantity: 2, unit: "szt.", checked: true },
          { label: "Przyssawki próżniowe 2-talerzowe", quantity: 4, unit: "szt.", checked: true },
          { label: "Silikon neutralny pogodowy RAL 7021", quantity: 8, unit: "szt.", checked: false },
          { label: "Podpisany protokół odbioru ETAP 1", checked: false },
        ],
      },
      {
        name: "ETAP 2 — Piętro I i II",
        color: "#10b981",
        itemLps: [4, 5, 6],
        producedItemLps: [4, 5],
        kompOffset: [-6, -2],
        prodOffset: [-1, 4],
        readyOffset: [5, 6],
        deliveryOffset: 7,
        asmOffset: [8, 11],
        kompletacjaItems: [
          { itemLp: 4, name: "Zestaw profili MB-77HS + próg termiczny", quantity: 2, unit: "kpl.", status: "ready" },
          { itemLp: 4, name: "Wózki jezdne HS 400 kg + zasuwnice", quantity: 2, unit: "kpl.", status: "ready" },
          { itemLp: 5, name: "Pakiety szybowe akustyczne 42 dB", quantity: 8, unit: "szt.", status: "ready" },
          { itemLp: 6, name: "Okucia Roto NX + klamki RAL 7021", quantity: 8, unit: "kpl.", status: "ready" },
          { itemLp: 6, name: "Poszerzenia podprogowe Purenit 120 mm", quantity: 16, unit: "mb", status: "ready" },
        ],
        assemblyChecklist: [
          { label: "Podwaliny Purenit przycięte na wymiar", quantity: 16, unit: "mb", checked: true },
          { label: "Rezerwacja windy towarowej na budowie", checked: true },
          { label: "Zabezpieczenie tarasów folią ochronną", checked: false },
          { label: "Regulacja skrzydeł HS po zaszkleniu", checked: false },
          { label: "Protokół szczelności i odbioru ETAP 2", checked: false },
        ],
      },
      {
        name: "ETAP 3 — Drzwi ppoż. EI30",
        color: "#f59e0b",
        itemLps: [7, 8],
        producedItemLps: [],
        kompOffset: [-1, 3],
        prodOffset: [4, 8],
        readyOffset: [9, 10],
        asmOffset: [11, 14],
        kompletacjaItems: [
          { itemLp: 7, name: "Profile PE78EI z wkładkami gipsowymi", quantity: 14, unit: "szt.", status: "ready" },
          { itemLp: 7, name: "Samozamykacze DORMA TS93 + koordynator", quantity: 2, unit: "kpl.", status: "ready" },
          { itemLp: 8, name: "Szyby ognioodporne Contraflam EI30", quantity: 3, unit: "szt.", status: "ordered" },
          { itemLp: 8, name: "Uszczelki pęczniejące ppoż. + tabliczki CE", quantity: 3, unit: "kpl.", status: "todo" },
        ],
        assemblyChecklist: [
          { label: "Piana ogniochronna EI60 + akryl ppoż.", quantity: 6, unit: "szt.", checked: false },
          { label: "Dokumentacja aprobat technicznych ITB", checked: false },
          { label: "Odbiór przez inspektora ppoż.", checked: false },
          { label: "Przekazanie kart gwarancyjnych", checked: false },
        ],
      },
    ],
  },
  {
    orderNumber: "FA-2612-025",
    customLabel: "Szklany łącznik + drzwi EI30",
    status: "produkcja",
    projectType: ["Fasady szklane"],
    client: {
      name: "Klinika Nova Med Sp. z o.o.",
      email: "administracja@novamed-demo.pl",
      phone: "+48 22 840 19 30",
      street: "ul. Puławska 184",
      postalCity: "02-670 Warszawa",
      type: "business",
      nip: "5213776092",
      contactPerson: "dr Marek Stępień",
    },
    investmentAddress: "ul. Puławska 184, Warszawa",
    ownerIndex: 1,
    groupId: "grp-novamed",
    groupName: "Nova Med Etap II",
    deadlineOffset: 13,
    kompOffset: [-7, -4],
    prodOffset: [-3, 2],
    readyOffset: [3, 4],
    deliveryOffset: 5,
    asmOffset: [6, 11],
    items: [
      { lp: 1, description: "MC-Wall — Przeszklenie łącznika strona zachodnia 6200×3100", quantity: 1, unit: "kpl.", priceNetto: 38400 },
      { lp: 2, description: "MC-Wall — Przeszklenie łącznika strona wschodnia 6200×3100", quantity: 1, unit: "kpl.", priceNetto: 38400 },
      { lp: 3, description: "Świetlik dachowy aluminiowy z klapą oddymiającą 24V", quantity: 1, unit: "kpl.", priceNetto: 18600 },
      { lp: 4, description: "PE78EI — Drzwi dwuskrzydłowe EI30 z kontrolą dostępu", quantity: 1, unit: "szt.", priceNetto: 11200 },
      { lp: 5, description: "Napęd automatyczny bezdotykowy + czytnik RFID", quantity: 1, unit: "kpl.", priceNetto: 6200 },
    ],
    checklist: {
      done: 5,
      titles: [
        "Uzgodnienie wytycznych sanepid i ppoż.",
        "Zamówienie szkła bezpiecznego 55.2",
        "Dostawa profili RAL 9016 MAT",
        "Prefabrykacja słupów i rygli łącznika",
        "Test siłownika klapy oddymiającej",
        "Odbiór czytników RFID z magazynu",
        "Ostateczna kontrola jakości przed wysyłką",
      ],
    },
    stages: [
      {
        name: "ETAP 1 — Łącznik aluminiowy",
        color: "#06b6d4",
        itemLps: [1, 2, 3],
        producedItemLps: [1, 2],
        kompOffset: [-7, -4],
        prodOffset: [-3, 2],
        readyOffset: [3, 4],
        deliveryOffset: 5,
        asmOffset: [6, 9],
        kompletacjaItems: [
          { itemLp: 1, name: "Słupy i rygle MC-Wall RAL 9016 MAT", quantity: 32, unit: "szt.", status: "ready" },
          { itemLp: 2, name: "Pakiety szybowe bezpieczne 55.2/16/44.2", quantity: 12, unit: "szt.", status: "ready" },
          { itemLp: 3, name: "Siłownik 24V klapy oddymiającej + centrala", quantity: 1, unit: "kpl.", status: "ready" },
          { itemLp: 3, name: "Listwy dociskowe i maskujące lakierowane", quantity: 24, unit: "szt.", status: "ready" },
        ],
        assemblyChecklist: [
          { label: "Rusztowanie jezdne aluminiowe 6 m", quantity: 2, unit: "szt.", checked: true },
          { label: "Klucz dynamometryczny do listew dociskowych", checked: true },
          { label: "Test szczelności wodnej świetlika", checked: true },
          { label: "Protokół odbioru z kierownikiem obiektu", checked: false },
        ],
      },
      {
        name: "ETAP 2 — Drzwi EI30 + automatyka",
        color: "#6366f1",
        itemLps: [4, 5],
        producedItemLps: [4],
        kompOffset: [-3, 0],
        prodOffset: [1, 5],
        readyOffset: [6, 7],
        asmOffset: [8, 11],
        kompletacjaItems: [
          { itemLp: 4, name: "Profile PE78EI + szyba Contraflam 30", quantity: 1, unit: "kpl.", status: "ready" },
          { itemLp: 4, name: "Okucia antypaniczne + elektrozaczep", quantity: 1, unit: "kpl.", status: "ready" },
          { itemLp: 5, name: "Napęd automatyczny bezdotykowy", quantity: 1, unit: "kpl.", status: "ready" },
          { itemLp: 5, name: "Moduł integracji z centralą SSP", quantity: 1, unit: "szt.", status: "ordered" },
        ],
        assemblyChecklist: [
          { label: "Konfiguracja czytnika RFID z IT kliniki", checked: false },
          { label: "Test scenariusza alarmu pożarowego SSP", checked: false },
          { label: "Przeszkolenie personelu z obsługi", checked: false },
        ],
      },
    ],
  },
  {
    orderNumber: "ZA-2612-026",
    customLabel: "Zadaszenie tarasu HS + szkło 44.2",
    status: "produkcja",
    projectType: ["Zadaszenia"],
    client: {
      name: "Willa Mokotów Inwestycje",
      email: "biuro@willamokotow-demo.pl",
      phone: "+48 509 321 740",
      street: "ul. Odyńca 57",
      postalCity: "02-606 Warszawa",
      type: "business",
      nip: "5252890134",
      contactPerson: "Ewa Sawicka",
    },
    investmentAddress: "ul. Odyńca 57, Warszawa Mokotów",
    ownerIndex: 2,
    deadlineOffset: 11,
    kompOffset: [-5, -2],
    prodOffset: [-1, 4],
    readyOffset: [5, 6],
    deliveryOffset: 7,
    asmOffset: [8, 10],
    items: [
      {
        lp: 1,
        description: "Zadaszenie aluminiowe 6800×4000 z rynną ukrytą, RAL 7016 STRUKTURA",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 34200,
      },
      {
        lp: 2,
        description: "Przeszklenie boczne przesuwne 4-torowe, szkło 10 mm hartowane",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 18200,
      },
    ],
    checklist: {
      done: 3,
      titles: [
        "Weryfikacja spadku dachu i odpływu wody",
        "Cięcie krokwi i słupów nośnych",
        "Frezowanie otworów pod oświetlenie LED",
        "Składanie próbne ramy na hali",
        "Pakowanie szkła 44.2 na stojak",
      ],
    },
  },
  {
    orderNumber: "OS-2612-027",
    customLabel: "Rolety screen ZIP — skrzydło płd.",
    status: "produkcja",
    projectType: ["Osłony okienne"],
    client: {
      name: "Klinika Nova Med Sp. z o.o.",
      email: "administracja@novamed-demo.pl",
      phone: "+48 22 840 19 30",
      street: "ul. Puławska 184",
      postalCity: "02-670 Warszawa",
      type: "business",
      nip: "5213776092",
      contactPerson: "dr Marek Stępień",
    },
    investmentAddress: "ul. Puławska 184, Warszawa",
    ownerIndex: 3,
    groupId: "grp-novamed",
    groupName: "Nova Med Etap II",
    deadlineOffset: 10,
    kompOffset: [-4, -1],
    prodOffset: [0, 4],
    readyOffset: [5, 6],
    asmOffset: [7, 9],
    items: [
      {
        lp: 1,
        description: "Rolety zewnętrzne Screen ZIP 125 z tkaniną Soltis 92, napęd Somfy",
        quantity: 12,
        unit: "szt.",
        priceNetto: 2850,
      },
    ],
    checklist: {
      done: 4,
      titles: [
        "Zgrzewanie zamków ZIP na tkaninach Soltis",
        "Montaż wałów nawojowych z silnikami",
        "Programowanie krańcówek na stanowisku testowym",
        "Kompletacja prowadnic lakierowanych RAL 9016",
      ],
    },
  },

  // ═══ DO MONTAŻU (3 — widoczne również w Harmonogramie etapów) ═══
  {
    orderNumber: "ST-2612-018",
    customLabel: "Witryny salonu — Galeria Północ",
    status: "montaz",
    projectType: ["Stolarka aluminiowa"],
    client: {
      name: "Nordic Bau Sp. z o.o.",
      email: "zamowienia@nordicbau-demo.pl",
      phone: "+48 58 621 90 15",
      street: "al. Grunwaldzka 212",
      postalCity: "80-266 Gdańsk",
      type: "business",
      nip: "5842765120",
      contactPerson: "Paweł Jankowski",
    },
    investmentAddress: "ul. Światowida 17, Warszawa Białołęka",
    ownerIndex: 0,
    deadlineOffset: 4,
    kompOffset: [-11, -8],
    prodOffset: [-7, -3],
    readyOffset: [-2, -1],
    deliveryOffset: 0,
    asmOffset: [1, 4],
    items: [
      {
        lp: 1,
        description: "PE50 — Witryny sklepowe wysokie H=3400, szkło 66.2 bezpieczne, RAL 9005 MAT",
        quantity: 5,
        unit: "szt.",
        priceNetto: 11800,
      },
      {
        lp: 2,
        description: "PE50 — Drzwi całoszklane dwuskrzydłowe z samozamykaczem podłogowym",
        quantity: 1,
        unit: "szt.",
        priceNetto: 19600,
      },
    ],
    checklist: {
      done: 6,
      titles: [
        "Przepustki nocne do galerii handlowej",
        "Kontrola jakości witryn po produkcji",
        "Załadunek na stojaki A-frame",
        "Transport z rozładunkiem w doku B",
        "Zabezpieczenie posadzki pasaży",
        "Potwierdzenie obecności kierownika lokalu",
      ],
    },
  },
  {
    orderNumber: "PE-2612-019",
    customLabel: "Pergola tarasowa LED + przeszklenia",
    status: "montaz",
    projectType: ["Pergola"],
    client: {
      name: "Hotel Zatoka Sopot",
      email: "inwestycje@hotelzatoka-demo.pl",
      phone: "+48 58 712 34 90",
      street: "al. Wojska Polskiego 12",
      postalCity: "81-769 Sopot",
      type: "business",
      nip: "5851428801",
      contactPerson: "Karolina Dąbrowska",
    },
    investmentAddress: "al. Wojska Polskiego 12, Sopot",
    ownerIndex: 1,
    deadlineOffset: 5,
    kompOffset: [-9, -6],
    prodOffset: [-5, -1],
    readyOffset: [0, 0],
    deliveryOffset: 1,
    asmOffset: [2, 5],
    items: [
      {
        lp: 1,
        description: "Pergola bioklimatyczna 5500×4000, RAL 7016 + promienniki podczerwieni",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 48500,
      },
      {
        lp: 2,
        description: "System szklanych paneli przesuwnych — 2 boki tarasu",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 16400,
      },
    ],
    checklist: {
      done: 5,
      titles: [
        "Próba działania lameli i LED na hali",
        "Kompletacja śrub nierdzewnych A4 (strefa nadmorska)",
        "Załadunek konstrukcji na busa",
        "Potwierdzenie wjazdu na teren hotelu",
        "Przygotowanie instrukcji obsługi dla klienta",
      ],
    },
  },
  {
    orderNumber: "ZA-2612-020",
    customLabel: "Zadaszenie wiaty i wejścia głównego",
    status: "montaz",
    projectType: ["Zadaszenia"],
    client: {
      name: "Willa Mokotów Inwestycje",
      email: "biuro@willamokotow-demo.pl",
      phone: "+48 509 321 740",
      street: "ul. Odyńca 57",
      postalCity: "02-606 Warszawa",
      type: "business",
      nip: "5252890134",
      contactPerson: "Ewa Sawicka",
    },
    investmentAddress: "ul. Odyńca 57, Warszawa Mokotów",
    ownerIndex: 3,
    deadlineOffset: 3,
    // Celowo bez Montażu — wariant realizacji „Gotowe do wydania + Odbiór własny” w Gancie!
    kompOffset: [-8, -5],
    prodOffset: [-4, -1],
    readyOffset: [0, 1],
    deliveryOffset: 2,
    items: [
      {
        lp: 1,
        description: "Zadaszenie wejściowe na odciągach stalowych 3200×1600, szkło 66.4 VSG",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 16400,
      },
      {
        lp: 2,
        description: "Wiata śmietnikowo-rowerowa z lamelami aluminiowymi",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 12500,
      },
    ],
  },

  // ═══ ZREALIZOWANE (3 — z zielonym przyciskiem Archiwizuj) ═══
  {
    orderNumber: "ST-2612-011",
    customLabel: "Stolarka biurowa — piętro III",
    status: "gotowe",
    projectType: ["Stolarka aluminiowa"],
    client: {
      name: "Biuro Projektowe Forma",
      email: "kontakt@bpforma-demo.pl",
      phone: "+48 12 390 11 40",
      street: "ul. Mogilska 43",
      postalCity: "31-545 Kraków",
      type: "business",
      nip: "6751598421",
      contactPerson: "Łukasz Mazur",
    },
    investmentAddress: "ul. Mogilska 43, Kraków",
    ownerIndex: 0,
    deadlineOffset: -3,
    prodOffset: [-14, -9],
    asmOffset: [-7, -4],
    items: [
      {
        lp: 1,
        description: "Ścianki działowe akustyczne Loft + drzwi przeszklone 44.2 silence",
        quantity: 6,
        unit: "kpl.",
        priceNetto: 7900,
      },
    ],
    checklist: {
      done: 5,
      titles: [
        "Montaż ścianek działowych",
        "Regulacja samozamykaczy",
        "Podpisanie bezusterkowego protokołu odbioru",
        "Wystawienie faktury końcowej",
        "Wysłanie dokumentacji powykonawczej",
      ],
    },
  },
  {
    orderNumber: "FA-2612-012",
    customLabel: "Wiatrołap aluminiowy + automat",
    status: "gotowe",
    projectType: ["Fasady szklane"],
    client: {
      name: "Centrum Handlowe Klonowa",
      email: "techniczny@chklonowa-demo.pl",
      phone: "+48 71 780 22 10",
      street: "ul. Klonowa 8",
      postalCity: "53-012 Wrocław",
      type: "business",
      nip: "8992814409",
      contactPerson: "Robert Kaczmarek",
    },
    investmentAddress: "ul. Klonowa 8, Wrocław",
    ownerIndex: 2,
    deadlineOffset: -5,
    prodOffset: [-16, -11],
    asmOffset: [-9, -6],
    items: [
      {
        lp: 1,
        description: "Wiatrołap przeszklony 5400×3200 z drzwiami automatycznymi Dorma ES200",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 61500,
      },
    ],
  },
  {
    orderNumber: "PE-2612-013",
    customLabel: "Pergola ogrodowa RAL 7016 MAT",
    status: "gotowe",
    projectType: ["Pergola"],
    client: {
      name: "Marek Zieliński",
      email: "marek.zielinski@demo-klient.pl",
      phone: "+48 604 519 330",
      street: "ul. Brzozowa 9",
      postalCity: "05-806 Komorów",
      type: "individual",
    },
    investmentAddress: "ul. Brzozowa 9, Komorów",
    ownerIndex: 1,
    deadlineOffset: -4,
    prodOffset: [-15, -10],
    asmOffset: [-8, -5],
    items: [
      {
        lp: 1,
        description: "Pergola wolnostojąca 4500×3500, lamele elektryczne + 2 rolety ZIP",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 38900,
      },
    ],
    checklist: {
      done: 4,
      titles: [
        "Montaż konstrukcji na stopach fundamentowych",
        "Podłączenie sterowania i LED",
        "Odbiór końcowy z inwestorem",
        "Rozliczenie zlecenia",
      ],
    },
  },
];

export const resetAndSeedPortfolioDemo = internalMutation({
  args: {
    anchorDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const todayIso = args.anchorDate?.trim() || getWarsawTodayIso();
    const d = (offset: number) => addDaysIso(todayIso, offset);

    // 1. Wyczyść wszystkie tabele zleceń oraz harmonogramu etapów (bez ruszania użytkowników, ról, wycen i WMS)
    const tablesToClear = [
      "orderStageKompletacjaItems",
      "orderStageAssemblyChecklistItems",
      "orderProductionStages",
      "orderPreProdSteps",
      "orderNotes",
      "orderActivity",
      "orderOcrResults",
      "orderRw",
      "materialOrderEmails",
      "orderMaterialOrders",
    ] as const;

    const deletedCounts: Record<string, number> = {};
    for (const tableName of tablesToClear) {
      const docs = await ctx.db.query(tableName).collect();
      for (const doc of docs) {
        await ctx.db.delete(doc._id);
      }
      deletedCounts[tableName] = docs.length;
    }

    // Usuń wydarzenia kalendarza powiązane ze starymi zleceniami
    const calEvents = await ctx.db.query("calendarEvents").collect();
    let deletedCalEvents = 0;
    for (const ev of calEvents) {
      if (ev.orderId) {
        await ctx.db.delete(ev._id);
        deletedCalEvents += 1;
      }
    }
    deletedCounts.calendarEvents = deletedCalEvents;

    // Usuń wszystkie zlecenia
    const existingOrders = await ctx.db.query("orders").collect();
    for (const o of existingOrders) {
      await ctx.db.delete(o._id);
    }
    deletedCounts.orders = existingOrders.length;

    // 2. Upewnij się, że wszystkie 5 kategorii projektów istnieje
    for (const pt of DEMO_PROJECT_TYPES) {
      const existing = await ctx.db
        .query("projectTypes")
        .withIndex("by_name", (q) => q.eq("name", pt.name))
        .first();
      if (!existing) {
        await ctx.db.insert("projectTypes", {
          ...pt,
          isActive: true,
        });
      }
    }

    // 3. Przygotuj pulę przypisywalnych opiekunów (zachowując aktualnego admina jako właściciela #0, aby filtr „Moje” działał od razu)
    const allUsers = await ctx.db.query("users").collect();
    const adminUser =
      allUsers.find((u) => (u.email ?? "").toLowerCase() === "admin@exalco.pl") ??
      allUsers.find((u) => (u.isActive ?? true) && (u.isAssignable ?? true));

    const ownerIds: Id<"users">[] = [];
    if (adminUser) {
      ownerIds.push(adminUser._id);
    }

    for (const demoUser of DEMO_OWNERS) {
      const existing = await ctx.db
        .query("users")
        .withIndex("email", (q) => q.eq("email", demoUser.email))
        .first();
      if (existing) {
        await ctx.db.patch(existing._id, {
          name: demoUser.name,
          isActive: true,
          isAssignable: true,
        });
        ownerIds.push(existing._id);
      } else {
        const uid = await ctx.db.insert("users", {
          name: demoUser.name,
          email: demoUser.email,
          isActive: true,
          isAssignable: true,
          mustChangePassword: false,
        });
        ownerIds.push(uid);
      }
    }

    // 4. Utwórz/pobierz klientów demo i wstaw zlecenia + checklisty + etapy Gantta
    const clientCache = new Map<string, Id<"clients">>();
    const now = Date.now();

    let createdOrders = 0;
    let createdStages = 0;
    let createdPreProdSubtasks = 0;
    let createdKompletacjaItems = 0;
    let createdAssemblyItems = 0;

    for (let idx = 0; idx < DEMO_ORDERS.length; idx += 1) {
      const spec = DEMO_ORDERS[idx];
      const normName = normalizeName(spec.client.name);
      let clientId = clientCache.get(normName);

      if (!clientId) {
        const existingClient = await ctx.db
          .query("clients")
          .withIndex("by_name_normalized", (q) => q.eq("nameNormalized", normName))
          .first();
        if (existingClient) {
          clientId = existingClient._id;
        } else {
          clientId = await ctx.db.insert("clients", {
            name: spec.client.name,
            nameNormalized: normName,
            email: spec.client.email,
            phoneRaw: spec.client.phone,
            phoneNormalized: spec.client.phone.replace(/\D/g, ""),
            street: spec.client.street,
            postalCity: spec.client.postalCity,
            type: spec.client.type,
            nip: spec.client.nip,
            nipNormalized: spec.client.nip?.replace(/\D/g, ""),
            contactPerson: spec.client.contactPerson,
            createdAt: now - (DEMO_ORDERS.length - idx) * 86_400_000,
          });
        }
        clientCache.set(normName, clientId);
      }

      const items = spec.items.map((it) => ({
        lp: it.lp,
        description: it.description,
        quantity: it.quantity,
        unit: it.unit,
        priceNetto: it.priceNetto,
        valueNetto: Math.round(it.priceNetto * it.quantity * 100) / 100,
      }));
      const valueNetto = Math.round(
        items.reduce((sum, it) => sum + (it.valueNetto ?? 0), 0) * 100,
      ) / 100;
      const vatRate = 23;
      const valueVat = Math.round(valueNetto * (vatRate / 100) * 100) / 100;
      const valueBrutto = Math.round((valueNetto + valueVat) * 100) / 100;
      const ownerId = ownerIds[spec.ownerIndex % ownerIds.length];

      const orderId = await ctx.db.insert("orders", {
        orderNumber: spec.orderNumber,
        customLabel: spec.customLabel,
        status: spec.status,
        projectType: spec.projectType,
        clientId,
        clientName: spec.client.name,
        clientEmail: spec.client.email,
        clientPhone: spec.client.phone,
        investment: spec.investmentAddress
          ? { address: spec.investmentAddress }
          : undefined,
        valueNetto,
        valueVat,
        valueBrutto,
        vatRate,
        items,
        ownerId,
        groupId: spec.groupId,
        groupName: spec.groupName,
        deadline: d(spec.deadlineOffset),
        kompletacjaStartDate: spec.kompOffset ? d(spec.kompOffset[0]) : undefined,
        kompletacjaEndDate: spec.kompOffset ? d(spec.kompOffset[1]) : undefined,
        productionStartDate: spec.prodOffset ? d(spec.prodOffset[0]) : undefined,
        productionEndDate: spec.prodOffset ? d(spec.prodOffset[1]) : undefined,
        readyForReleaseStartDate: spec.readyOffset ? d(spec.readyOffset[0]) : undefined,
        readyForReleaseEndDate: spec.readyOffset ? d(spec.readyOffset[1]) : undefined,
        deliveryDate: spec.deliveryOffset !== undefined ? d(spec.deliveryOffset) : undefined,
        assemblyStartDate: spec.asmOffset ? d(spec.asmOffset[0]) : undefined,
        assemblyEndDate: spec.asmOffset ? d(spec.asmOffset[1]) : undefined,
        archived: false,
        hideInGantt: false,
        createdAt: now - (DEMO_ORDERS.length - idx) * 3_600_000,
      });
      createdOrders += 1;

      // Checklist przedprodukcyjny (root + podzadania liczone w progressByOrder na karcie Kanban)
      if (spec.checklist && spec.checklist.titles.length > 0) {
        const allDone = spec.checklist.done >= spec.checklist.titles.length;
        const rootId = await ctx.db.insert("orderPreProdSteps", {
          orderId,
          title: "Lista zadań przedprodukcyjnych",
          done: allDone,
          status: allDone ? "done" : spec.checklist.done > 0 ? "in_progress" : "todo",
          order: 0,
          assigneeId: ownerId,
          assigneeIds: [ownerId],
          createdAt: now,
        });

        for (let tIdx = 0; tIdx < spec.checklist.titles.length; tIdx += 1) {
          const isDone = tIdx < spec.checklist.done;
          await ctx.db.insert("orderPreProdSteps", {
            orderId,
            parentId: rootId,
            title: spec.checklist.titles[tIdx],
            done: isDone,
            status: isDone ? "done" : "todo",
            completedAt: isDone ? now - (tIdx + 1) * 3_600_000 : undefined,
            completedBy: isDone ? ownerId : undefined,
            assigneeId: ownerId,
            assigneeIds: [ownerId],
            order: tIdx,
            createdAt: now + tIdx,
          });
          createdPreProdSubtasks += 1;
        }
      }

      // Etapy produkcji w Harmonogramie etapów (orderProductionStages + kompletacja + checklista montażowa)
      if (spec.stages && spec.stages.length > 0) {
        for (let sIdx = 0; sIdx < spec.stages.length; sIdx += 1) {
          const st = spec.stages[sIdx];
          const stageId = await ctx.db.insert("orderProductionStages", {
            orderId,
            name: st.name,
            color: st.color,
            order: sIdx,
            itemLps: st.itemLps,
            producedItemLps: st.producedItemLps,
            kompletacjaStartDate: st.kompOffset ? d(st.kompOffset[0]) : undefined,
            kompletacjaEndDate: st.kompOffset ? d(st.kompOffset[1]) : undefined,
            productionStartDate: st.prodOffset ? d(st.prodOffset[0]) : undefined,
            productionEndDate: st.prodOffset ? d(st.prodOffset[1]) : undefined,
            readyForReleaseStartDate: st.readyOffset ? d(st.readyOffset[0]) : undefined,
            readyForReleaseEndDate: st.readyOffset ? d(st.readyOffset[1]) : undefined,
            deliveryDate: st.deliveryOffset !== undefined ? d(st.deliveryOffset) : undefined,
            assemblyStartDate: st.asmOffset ? d(st.asmOffset[0]) : undefined,
            assemblyEndDate: st.asmOffset ? d(st.asmOffset[1]) : undefined,
            createdAt: now + sIdx,
          });
          createdStages += 1;

          if (st.kompletacjaItems) {
            for (let kIdx = 0; kIdx < st.kompletacjaItems.length; kIdx += 1) {
              const ki = st.kompletacjaItems[kIdx];
              await ctx.db.insert("orderStageKompletacjaItems", {
                orderId,
                stageId,
                itemLp: ki.itemLp,
                name: ki.name,
                quantity: ki.quantity,
                unit: ki.unit,
                status: ki.status,
                order: kIdx,
                createdAt: now + kIdx,
              });
              createdKompletacjaItems += 1;
            }
          }

          if (st.assemblyChecklist) {
            for (let aIdx = 0; aIdx < st.assemblyChecklist.length; aIdx += 1) {
              const ai = st.assemblyChecklist[aIdx];
              await ctx.db.insert("orderStageAssemblyChecklistItems", {
                orderId,
                stageId,
                label: ai.label,
                quantity: ai.quantity,
                unit: ai.unit,
                checked: ai.checked,
                order: aIdx,
                createdAt: now + aIdx,
              });
              createdAssemblyItems += 1;
            }
          }
        }
      }
    }

    return {
      anchorDate: todayIso,
      deletedCounts,
      created: {
        orders: createdOrders,
        stages: createdStages,
        preProdSubtasks: createdPreProdSubtasks,
        kompletacjaItems: createdKompletacjaItems,
        assemblyChecklistItems: createdAssemblyItems,
        ownersPoolSize: ownerIds.length,
      },
    };
  },
});

export const anonymizeDevAdminName = internalMutation({
  args: {
    displayName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const targetName = args.displayName?.trim() || "Jan Kowalski";
    const allUsers = await ctx.db.query("users").collect();
    const updated: Array<{ id: Id<"users">; email?: string; before?: string; after: string }> = [];

    const adminUser = allUsers.find(
      (u) => (u.email ?? "").toLowerCase() === "admin@exalco.pl",
    );

    if (adminUser) {
      await ctx.db.patch(adminUser._id, {
        name: targetName,
        isActive: true,
        isAssignable: true,
      });
      updated.push({
        id: adminUser._id,
        email: adminUser.email,
        before: adminUser.name,
        after: targetName,
      });
    }

    for (const u of allUsers) {
      if (adminUser && u._id === adminUser._id) continue;
      if (u.name && /zapora/i.test(u.name)) {
        const replacement = adminUser ? "Tomasz Wiśniewski" : targetName;
        await ctx.db.patch(u._id, {
          name: replacement,
          isAssignable: false,
        });
        updated.push({
          id: u._id,
          email: u.email,
          before: u.name,
          after: replacement,
        });
      }
    }

    return { targetName, updated };
  },
});

export const verifyPortfolioDemo = internalQuery({
  args: {},
  handler: async (ctx) => {
    const orders = await ctx.db.query("orders").collect();
    const activeOrders = orders.filter((o) => o.archived !== true);
    const stages = await ctx.db.query("orderProductionStages").collect();
    const steps = await ctx.db.query("orderPreProdSteps").collect();
    const kompItems = await ctx.db.query("orderStageKompletacjaItems").collect();
    const asmItems = await ctx.db.query("orderStageAssemblyChecklistItems").collect();
    const projectTypes = await ctx.db.query("projectTypes").collect();
    const users = await ctx.db.query("users").collect();
    const usersWithZapora = users.filter((u) => u.name && /zapora/i.test(u.name)).length;
    const adminUser = users.find((u) => (u.email ?? "").toLowerCase() === "admin@exalco.pl");

    const byStatus: Record<string, number> = {};
    const byProjectType: Record<string, number> = {};
    let withCustomLabel = 0;
    let withoutCustomLabel = 0;
    let withGroup = 0;

    const orderIds = new Set(activeOrders.map((o) => o._id));

    for (const o of activeOrders) {
      byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;
      for (const t of o.projectType ?? []) {
        byProjectType[t] = (byProjectType[t] ?? 0) + 1;
      }
      if (o.customLabel) withCustomLabel += 1;
      else withoutCustomLabel += 1;
      if (o.groupId) withGroup += 1;
    }

    const progressMap = computeOrderChecklistProgress(steps);
    const progressValues = Object.values(progressMap);
    const partialProgressCount = progressValues.filter((p) => p.done > 0 && p.done < p.total).length;
    const completeProgressCount = progressValues.filter((p) => p.total > 0 && p.done === p.total).length;
    const zeroProgressCount = progressValues.filter((p) => p.total > 0 && p.done === 0).length;

    const orphanStages = stages.filter((s) => !orderIds.has(s.orderId)).length;
    const stageIds = new Set(stages.map((s) => s._id));
    const orphanKomp = kompItems.filter((k) => !stageIds.has(k.stageId)).length;
    const orphanAsm = asmItems.filter((a) => !stageIds.has(a.stageId)).length;

    const ganttOrders = activeOrders.filter((o) =>
      ["kompletacja", "produkcja", "montaz"].includes(o.status) && o.hideInGantt !== true,
    );

    const byProjectTypeList = Object.entries(byProjectType).map(([name, count]) => ({
      name,
      count,
    }));

    return {
      totalActiveOrders: activeOrders.length,
      ganttDefaultOrders: ganttOrders.length,
      totalStages: stages.length,
      totalKompletacjaItems: kompItems.length,
      totalAssemblyChecklistItems: asmItems.length,
      projectTypesCount: projectTypes.length,
      byStatus,
      byProjectType: byProjectTypeList,
      variants: {
        withCustomLabel,
        withoutCustomLabel,
        withGroup,
        partialProgressCount,
        completeProgressCount,
        zeroProgressCount,
        stagesWithKompletacja: stages.filter((s) => s.kompletacjaStartDate && s.kompletacjaEndDate).length,
        stagesWithProduction: stages.filter((s) => s.productionStartDate && s.productionEndDate).length,
        stagesWithReadyForRelease: stages.filter((s) => s.readyForReleaseStartDate && s.readyForReleaseEndDate).length,
        stagesWithDelivery: stages.filter((s) => Boolean(s.deliveryDate)).length,
        stagesWithAssembly: stages.filter((s) => s.assemblyStartDate && s.assemblyEndDate).length,
        stagesWithPartialProdProgress: stages.filter(
          (s) => (s.producedItemLps?.length ?? 0) > 0 && (s.producedItemLps?.length ?? 0) < s.itemLps.length,
        ).length,
        stagesWithCompleteProdProgress: stages.filter(
          (s) => s.itemLps.length > 0 && (s.producedItemLps?.length ?? 0) === s.itemLps.length,
        ).length,
      },
      orphans: {
        stages: orphanStages,
        kompletacjaItems: orphanKomp,
        assemblyChecklistItems: orphanAsm,
      },
      adminProfileName: adminUser?.name ?? null,
      usersWithZapora,
    };
  },
});
