export interface MaterialOrderItem {
  lp: number;
  widthMm: number;
  heightMm: number;
  quantity: number;
  areaUnitM2: number;
  areaTotalM2: number;
  weightTotalKg: number;
  pricePerM2: number;
  pricePerUnit: number;
  priceTotal: number;
  glassPosition: string;
  pickedUp: boolean;
}

export interface MaterialOrderDocument {
  id: string;
  orderNumber: string;
  documentDate: string;
  supplierName: string;
  supplierPhone?: string;
  supplierEmail?: string;
  recipientName: string;
  recipientAddress: string;
  recipientPhone?: string;
  recipientEmail?: string;
  materialName: string;
  materialVariant?: string;
  thicknessLabel: string;
  pickedUp: boolean;
  accentColor: string;
  items: MaterialOrderItem[];
  totals: {
    quantity: number;
    areaTotalM2: number;
    weightTotalKg: number;
    priceTotal: number;
    positionsCount: number;
  };
}

export const MOCK_MATERIAL_ORDERS: MaterialOrderDocument[] = [
  {
    id: "zm-glass-0007",
    orderNumber: "ZM_GLASS 0007/12/2026/SGG Lubartów",
    documentDate: "07.12.2026",
    supplierName: "SGG Lubartów",
    recipientName: "ALCO Józef Sakowski",
    recipientAddress: "ul Łąkowa 30, Mińsk Mazowiecki",
    recipientPhone: "600725999",
    recipientEmail: "exalco@exalco.pl",
    materialName: "33.1/14Ar/33.1TM ramka Ciepła Czarna",
    thicknessLabel: "24 mm",
    pickedUp: false,
    accentColor: "#38bdf8",
    items: [
      {
        lp: 1,
        widthMm: 804,
        heightMm: 1876,
        quantity: 1,
        areaUnitM2: 1.51,
        areaTotalM2: 1.51,
        weightTotalKg: 46.13,
        pricePerM2: 290.0,
        pricePerUnit: 437.41,
        priceTotal: 437.41,
        glassPosition: "ST-260806724-produkcja:1:2",
        pickedUp: false,
      },
      {
        lp: 2,
        widthMm: 855,
        heightMm: 1802,
        quantity: 2,
        areaUnitM2: 1.54,
        areaTotalM2: 3.08,
        weightTotalKg: 94.23,
        pricePerM2: 290.0,
        pricePerUnit: 446.81,
        priceTotal: 893.61,
        glassPosition: "ST-260806724-produkcja:1:4",
        pickedUp: false,
      },
      {
        lp: 3,
        widthMm: 952,
        heightMm: 1802,
        quantity: 1,
        areaUnitM2: 1.72,
        areaTotalM2: 1.72,
        weightTotalKg: 52.46,
        pricePerM2: 290.0,
        pricePerUnit: 497.5,
        priceTotal: 497.5,
        glassPosition: "ST-260806724-produkcja:1:6",
        pickedUp: false,
      },
    ],
    totals: {
      quantity: 4,
      areaTotalM2: 6.31,
      weightTotalKg: 192.82,
      priceTotal: 1828.52,
      positionsCount: 3,
    },
  },
  {
    id: "zm-glass-0009",
    orderNumber: "ZM_GLASS 0009/12/2026/INNY",
    documentDate: "07.12.2026",
    supplierName: "INNY DOSTAWCA",
    recipientName: "ALCO Józef Sakowski",
    recipientAddress: "ul Łąkowa 30, Mińsk Mazowiecki",
    recipientPhone: "600725999",
    recipientEmail: "exalco@exalco.pl",
    materialName: "Cosmoterm 24mm",
    materialVariant: "Cosmoterm 24mm- jako 23",
    thicknessLabel: "23 mm",
    pickedUp: false,
    accentColor: "#f59e0b",
    items: [
      {
        lp: 1,
        widthMm: 804,
        heightMm: 806,
        quantity: 1,
        areaUnitM2: 0.65,
        areaTotalM2: 0.65,
        weightTotalKg: 37.98,
        pricePerM2: 55.0,
        pricePerUnit: 35.64,
        priceTotal: 35.64,
        glassPosition: "ST-260806724-produkcja:1:1",
        pickedUp: false,
      },
      {
        lp: 2,
        widthMm: 855,
        heightMm: 777,
        quantity: 2,
        areaUnitM2: 0.66,
        areaTotalM2: 1.33,
        weightTotalKg: 77.88,
        pricePerM2: 55.0,
        pricePerUnit: 36.54,
        priceTotal: 73.08,
        glassPosition: "ST-260806724-produkcja:1:3",
        pickedUp: false,
      },
      {
        lp: 3,
        widthMm: 952,
        heightMm: 777,
        quantity: 1,
        areaUnitM2: 0.74,
        areaTotalM2: 0.74,
        weightTotalKg: 43.36,
        pricePerM2: 55.0,
        pricePerUnit: 40.68,
        priceTotal: 40.68,
        glassPosition: "ST-260806724-produkcja:1:5",
        pickedUp: false,
      },
    ],
    totals: {
      quantity: 4,
      areaTotalM2: 2.72,
      weightTotalKg: 159.22,
      priceTotal: 149.4,
      positionsCount: 3,
    },
  },
  {
    id: "zm-glass-0010",
    orderNumber: "ZM_GLASS 0010/12/2026/DOMORAMA",
    documentDate: "07.12.2026",
    supplierName: "DOMORAMA",
    recipientName: "ALCO Józef Sakowski",
    recipientAddress: "ul Łąkowa 30, Mińsk Mazowiecki",
    recipientPhone: "600725999",
    recipientEmail: "exalco@exalco.pl",
    materialName: "Blacha 0,5mm",
    thicknessLabel: "0,5 mm",
    pickedUp: true,
    accentColor: "#a78bfa",
    items: [
      {
        lp: 1,
        widthMm: 804,
        heightMm: 806,
        quantity: 1,
        areaUnitM2: 0.65,
        areaTotalM2: 0.65,
        weightTotalKg: 0.83,
        pricePerM2: 50.0,
        pricePerUnit: 32.4,
        priceTotal: 32.4,
        glassPosition: "ST-260806724-produkcja:1:1",
        pickedUp: true,
      },
      {
        lp: 2,
        widthMm: 804,
        heightMm: 806,
        quantity: 1,
        areaUnitM2: 0.65,
        areaTotalM2: 0.65,
        weightTotalKg: 0.83,
        pricePerM2: 50.0,
        pricePerUnit: 32.4,
        priceTotal: 32.4,
        glassPosition: "ST-260806724-produkcja:1:1",
        pickedUp: true,
      },
      {
        lp: 3,
        widthMm: 855,
        heightMm: 777,
        quantity: 2,
        areaUnitM2: 0.66,
        areaTotalM2: 1.33,
        weightTotalKg: 1.69,
        pricePerM2: 50.0,
        pricePerUnit: 33.22,
        priceTotal: 66.43,
        glassPosition: "ST-260806724-produkcja:1:3",
        pickedUp: true,
      },
      {
        lp: 4,
        widthMm: 855,
        heightMm: 777,
        quantity: 2,
        areaUnitM2: 0.66,
        areaTotalM2: 1.33,
        weightTotalKg: 1.69,
        pricePerM2: 50.0,
        pricePerUnit: 33.22,
        priceTotal: 66.43,
        glassPosition: "ST-260806724-produkcja:1:3",
        pickedUp: true,
      },
      {
        lp: 5,
        widthMm: 952,
        heightMm: 777,
        quantity: 1,
        areaUnitM2: 0.74,
        areaTotalM2: 0.74,
        weightTotalKg: 0.94,
        pricePerM2: 50.0,
        pricePerUnit: 36.99,
        priceTotal: 36.99,
        glassPosition: "ST-260806724-produkcja:1:5",
        pickedUp: true,
      },
      {
        lp: 6,
        widthMm: 952,
        heightMm: 777,
        quantity: 1,
        areaUnitM2: 0.74,
        areaTotalM2: 0.74,
        weightTotalKg: 0.94,
        pricePerM2: 50.0,
        pricePerUnit: 36.99,
        priceTotal: 36.99,
        glassPosition: "ST-260806724-produkcja:1:5",
        pickedUp: true,
      },
    ],
    totals: {
      quantity: 8,
      areaTotalM2: 5.43,
      weightTotalKg: 6.92,
      priceTotal: 271.64,
      positionsCount: 6,
    },
  },
];
