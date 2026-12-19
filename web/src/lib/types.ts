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
}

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
  noteCount: number;
  createdAt: string;
  updatedAt: string;
}

export type NoteStatus = 'planning' | 'in_progress' | 'done';
export type PartStatus = 'planned' | 'bought' | 'installed';
export type PhotoKind = 'before' | 'after' | 'part' | 'bike';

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
  total: number;
  spent: number;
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
}

export interface BikeInput {
  brandName: string;
  modelName: string;
  modelId?: string | null;
  year?: number | null;
  color?: string | null;
  nickname?: string | null;
  style?: BikeStyle;
}
