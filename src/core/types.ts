/**
 * Data model of the bills file.
 *
 * Everything the app knows lives in one JSON document (DataFile) that the user
 * keeps wherever they like. Money is in euros, dates are ISO "YYYY-MM-DD"
 * strings, volumes are kWh (electricity), m³ (water) and litres (fuel).
 *
 * Schema 2 added internet and mobile subscriptions with their bills.
 */

export type ISODate = string;

export const FILE_FORMAT = 'bills-tracker';
export const SCHEMA_VERSION = 2;

export interface DataFile {
  format: typeof FILE_FORMAT;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
  properties: Property[];
  vehicles: Vehicle[];
  electricity: ElectricityBill[];
  water: WaterBill[];
  fuel: FuelEntry[];
  subscriptions: Subscription[];
  telecom: TelecomBill[];
}

// ---------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------

export interface Property {
  id: string;
  name: string;
  address?: string;
  postalCode?: string;
  city?: string;
  areaM2?: number;
  /** Αριθμός παροχής ρεύματος (e.g. 1-23456789-xx without the last two digits). */
  electricitySupplyNo?: string;
  electricityMeterNo?: string;
  waterMeterNo?: string;
  notes?: string;
  archived?: boolean;
}

export interface Vehicle {
  id: string;
  name: string;
  make?: string;
  model?: string;
  plate?: string;
  fuelType?: string;
  tankLitres?: number;
  notes?: string;
  archived?: boolean;
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

export type PaymentStatus = 'paid' | 'unpaid' | 'offset' | 'unknown';

export interface Payment {
  status: PaymentStatus;
  date?: ISODate;
  note?: string;
}

export interface SourceRef {
  kind: 'pdf' | 'excel' | 'manual';
  /** Absolute path of the imported file, when there is one. */
  file?: string;
  sha256?: string;
  /** Which PDF parser produced the values. */
  parser?: string;
  /** Spreadsheet row, for Excel imports. */
  row?: number;
  importedAt?: string;
}

interface Timestamps {
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Electricity
// ---------------------------------------------------------------------------

export const BILL_TYPES = ['ΕΚΚΑΘΑΡΙΣΤΙΚΟΣ', 'ΕΝΑΝΤΙ', 'ΤΕΛΙΚΟΣ', 'ΠΙΣΤΩΤΙΚΟΣ', 'ΑΛΛΟ'] as const;
export type BillType = (typeof BILL_TYPES)[number];

export const TARIFFS = ['Κίτρινο', 'Μπλε', 'Πράσινο', 'Πορτοκαλί', 'Άλλο'] as const;
export type Tariff = (typeof TARIFFS)[number];

/**
 * The parts of a bill that are a real cost of the electricity used.
 * Their sum is what the statistics call "cost".
 */
export interface ElectricityCharges {
  /** Χρέωση ενέργειας ημέρας (before discounts). */
  energyDay: number;
  /** Χρέωση ενέργειας νύχτας (before discounts). */
  energyNight: number;
  /** Πάγιο. */
  fixed: number;
  /** Ρυθμιζόμενες χρεώσεις (network, ΥΚΩ, ΕΤΜΕΑΡ…). */
  regulated: number;
  /** Διάφορες χρεώσεις: ΕΦΚ, ΔΕΤΕ (5‰) and similar. */
  misc: number;
  /** Δήμος (ΔΤ, ΔΦ, ΤΑΠ) and ΕΡΤ. */
  municipal: number;
  /** Discounts, market-cost adjustments and other real charges or credits. */
  adjustments: number;
  /** ΦΠΑ. */
  vat: number;
}

export interface ElectricityBill extends Timestamps {
  id: string;
  propertyId: string;
  supplier: string;
  tariff: Tariff;
  plan?: string;
  billType: BillType;
  issueDate: ISODate;
  dueDate?: ISODate;
  periodStart: ISODate;
  /** End of the period. Electricity periods chain: the next bill starts on this date. */
  periodEnd: ISODate;
  kwh: number;
  kwhDay?: number;
  kwhNight?: number;
  /** €/kWh as printed on the bill; B is used when a period has two price steps. */
  priceDayA?: number;
  priceNightA?: number;
  priceDayB?: number;
  priceNightB?: number;
  charges: ElectricityCharges;
  /** Εγγύηση: charged (+) or refunded (−). Not a cost. */
  deposit: number;
  /** Previous balances, credits for estimated (ΕΝΑΝΤΙ) bills, offsets. Not a cost. */
  balance: number;
  /** Amount of the bill to pay = charges + deposit + balance. */
  total: number;
  payment: Payment;
  /** Leave out of statistics (e.g. a bill the supplier issued by mistake). */
  excludeFromStats?: boolean;
  notes?: string;
  source?: SourceRef;
}

// ---------------------------------------------------------------------------
// Water
// ---------------------------------------------------------------------------

export interface WaterCharges {
  /** Water consumption charge, first tier (€). */
  tierA: number;
  /** Water consumption charge, higher tiers (€). */
  tierB: number;
  fixed: number;
  sewage: number;
  other: number;
  /** ΦΠΑ on water (reduced rate). */
  vatReduced: number;
  /** ΦΠΑ on the rest (standard rate). */
  vatStandard: number;
  /** Payment or bank fees. */
  fees: number;
}

export interface WaterBill extends Timestamps {
  id: string;
  propertyId: string;
  supplier: string;
  issueDate: ISODate;
  dueDate?: ISODate;
  periodStart: ISODate;
  /** Last day of the period (inclusive); the next bill starts the day after. */
  periodEnd: ISODate;
  m3: number;
  charges: WaterCharges;
  total: number;
  payment: Payment;
  excludeFromStats?: boolean;
  notes?: string;
  source?: SourceRef;
}

// ---------------------------------------------------------------------------
// Fuel
// ---------------------------------------------------------------------------

export interface FuelEntry extends Timestamps {
  id: string;
  vehicleId: string;
  date: ISODate;
  station?: string;
  litres: number;
  octane?: number;
  pricePerLitre: number;
  /** Amount paid. */
  total: number;
  /**
   * Km driven on this fill, i.e. from this refuel to the next one (the trip
   * counter reading at the next refuel). Left empty until then; an empty value
   * between two filled ones means the fill was topped up without resetting.
   */
  tripKm?: number;
  odometerKm?: number;
  notes?: string;
  source?: SourceRef;
}

// ---------------------------------------------------------------------------
// Internet and mobile
// ---------------------------------------------------------------------------

export const TELECOM_KINDS = ['internet', 'mobile'] as const;
export type TelecomKind = (typeof TELECOM_KINDS)[number];

/** A fixed-price connection: the fiber line of a house or a mobile phone line. */
export interface Subscription {
  id: string;
  kind: TelecomKind;
  /** e.g. "Fiber · Σπίτι" or "Κινητό". */
  name: string;
  provider: string;
  plan?: string;
  /** The usual monthly amount, used to prefill new bills. */
  monthlyAmount?: number;
  /** Day of the month the bill is usually issued. */
  billingDay?: number;
  /** Paid automatically (standing order or card): new bills start as paid. */
  autopay?: boolean;
  /** The house a fiber line belongs to. */
  propertyId?: string;
  phoneNumber?: string;
  accountNo?: string;
  notes?: string;
  archived?: boolean;
}

export interface TelecomBill extends Timestamps {
  id: string;
  subscriptionId: string;
  issueDate: ISODate;
  dueDate?: ISODate;
  /** Service period, both days included. Optional: without it the bill counts in its issue month. */
  periodStart?: ISODate;
  periodEnd?: ISODate;
  /** Amount of the bill. */
  amount: number;
  payment: Payment;
  notes?: string;
  source?: SourceRef;
}

export type UtilityKind = 'electricity' | 'water' | 'fuel' | TelecomKind;
