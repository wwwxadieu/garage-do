export interface User {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface Stats {
  bikes: number;
  notes: number;
  spent: number;
  /** v1.7: Σ giá bán lại of sold parts; netSpent = spent − recovered. */
  recovered?: number;
  netSpent?: number;
  /** v1.8: bikes by status (`bikes` = all of them); Σ giá bán of sold bikes (not part of netSpent). */
  bikesOwned?: number;
  bikesIncoming?: number;
  bikesSold?: number;
  bikeSoldRecovered?: number;
}

export interface CatalogStatus {
  updatedAt: string | null;
  source: string;
  brandCount: number;
  modelCount: number;
}

export interface Brand {
  id: string;
  name: string;
}

export type BikeStyle =
  | 'sport' | 'naked' | 'scooter' | 'underbone' | 'adventure'
  | 'touring' | 'cruiser' | 'classic' | 'offroad' | 'other';

export interface StyleCount {
  key: BikeStyle;
  label: string;
  count: number;
}

export interface BikeModel {
  id: string;
  brandId: string;
  brandName: string;
  name: string;
  type: string | null;
  years: string | null;
  cc: number | null;
  style: BikeStyle;
  imageUrl: string | null;
  imageCredit: string | null;
  imageSourceUrl: string | null;
  /** v1.4: 'official' = manufacturer's site, 'wikimedia', v1.6 'user' = member's sample photo, or null (no image). */
  imageKind?: ImageKind | null;
  /** v1.5: "/catalog/models/:id/image?v=…" — append &w=320|640|960 (compressed WebP). */
  imageApiUrl?: string | null;
  /** v1.6: true when the current member photo was set by me (I may remove it). */
  imageUploadedByMe?: boolean;
}

export type ImageKind = 'official' | 'wikimedia' | 'user';

export interface Bike {
  id: string;
  brandName: string;
  modelName: string;
  modelId: string | null;
  year: number | null;
  color: string | null;
  nickname: string | null;
  coverPhotoId: string | null;
  style: BikeStyle;
  modelImageUrl: string | null;
  /** v1.5: compressed WebP of the model image (append &w=…). */
  modelImageApiUrl?: string | null;
  /** v1.6: kind / credit of the linked model's image; true when its member photo is mine. */
  modelImageKind?: ImageKind | null;
  modelImageCredit?: string | null;
  modelImageUploadedByMe?: boolean;
  noteCount: number;
  /** v1.8: status of the bike itself (older servers: missing → owned). */
  status?: BikeStatus;
  /** incoming: ngày xe về (YYYY-MM-DD). */
  expectedAt?: string | null;
  /** sold: giá bán (VND) / ngày bán. */
  soldPrice?: number | null;
  soldAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** v1.8: Đang dùng · Hàng đang về · Đã bán. */
export type BikeStatus = 'owned' | 'incoming' | 'sold';

export type NoteStatus = 'planning' | 'in_progress' | 'done';
/** v1.7 order: planned → ordered (Hàng đang về) → bought → installed → sold (Đã bán). */
export type PartStatus = 'planned' | 'ordered' | 'bought' | 'installed' | 'sold';
export type PhotoKind = 'before' | 'after' | 'part' | 'bike' | 'receipt';
export type StockPart = 'kept' | 'sold' | 'discarded';
export type LegalRisk = 'none' | 'low' | 'high' | 'unknown';

export interface NoteSummary {
  id: string;
  bikeId: string;
  title: string;
  snippet: string;
  status: NoteStatus;
  partCount: number;
  installedCount: number;
  boughtCount: number;
  plannedCount: number;
  /** v1.7 (optional so an older server still type-checks at runtime) */
  orderedCount?: number;
  soldCount?: number;
  total: number;
  spent: number;
  recovered?: number;
  netSpent?: number;
  updatedAt: string;
}

export interface Part {
  id: string;
  noteId: string;
  name: string;
  category: string;
  price: number;
  quantity: number;
  shop: string | null;
  link: string | null;
  status: PartStatus;
  note: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
  // v1.2 (optional so an older server still type-checks at runtime)
  laborCost?: number;
  installNote?: string | null;
  warrantyUntil?: string | null;
  stockPart?: StockPart | null;
  stockNote?: string | null;
  legalRisk?: LegalRisk;
  legalRuleKey?: string | null;
  legalAuto?: boolean;
  // v1.7
  expectedAt?: string | null;
  soldPrice?: number | null;
  soldAt?: string | null;
  stockName?: string | null;
  /** Kinds part + receipt (Note detail only). */
  photos?: Photo[];
}

export interface Photo {
  id: string;
  noteId: string | null;
  partId: string | null;
  kind: PhotoKind;
  url: string;
  width: number | null;
  height: number | null;
  createdAt: string;
}

export interface Note extends NoteSummary {
  body: string;
  bikeName: string;
  parts: Part[];
  photos: Photo[];
  installedTotal: number;
  boughtTotal: number;
  plannedTotal: number;
  orderedTotal?: number;
  soldTotal?: number;
  laborTotal?: number;
  legal?: { highCount: number; lowCount: number; maxFine: number };
  stockSummary?: { kept: number; sold: number; discarded: number };
}

export interface LegalRule {
  key: string;
  title: string;
  risk: 'high' | 'low';
  article: string;
  who: string;
  fineMin: number;
  fineMax: number;
  extra?: string | null;
  sourceUrl: string;
  keywords: string[];
  categories?: string[];
}

export interface LegalRules {
  updatedAt: string;
  source: string;
  disclaimer: string;
  rules: LegalRule[];
}

export interface PartInput {
  name: string;
  category: string;
  price: number;
  quantity: number;
  shop: string | null;
  link: string | null;
  status: PartStatus;
  note: string | null;
  laborCost?: number;
  installNote?: string | null;
  warrantyUntil?: string | null;
  stockPart?: StockPart | null;
  stockNote?: string | null;
  /** Omit to keep the server's suggestion; null + legalRisk to set manually. */
  legalRuleKey?: string | null;
  legalRisk?: LegalRisk;
  /** PATCH only: true = drop a manual choice and let the server re-suggest. */
  legalAuto?: boolean;
  expectedAt?: string | null;
  soldPrice?: number | null;
  soldAt?: string | null;
  stockName?: string | null;
}

export interface BikeInput {
  brandName: string;
  modelName: string;
  modelId?: string | null;
  year?: number | null;
  color?: string | null;
  nickname?: string | null;
  style?: BikeStyle;
  status?: BikeStatus;
  expectedAt?: string | null;
  soldPrice?: number | null;
  soldAt?: string | null;
}
