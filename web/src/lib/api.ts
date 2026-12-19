import type {
  AuthResponse, Bike, LegalRules, BikeInput, BikeModel, BikeStyle, Brand, CatalogStatus, Note, NoteSummary,
  Part, PartInput, PartStatus, Photo, PhotoKind, Stats, StyleCount, User,
} from './types';

export const API_BASE: string = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || 'https://api-production-69f30041.up.railway.app'
).replace(/\/+$/, '');

const TOKEN_KEY = 'garagedo.token';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let token: string | null = localStorage.getItem(TOKEN_KEY);
let onUnauthorized: (() => void) | null = null;

export function getToken() {
  return token;
}
export function setToken(t: string | null) {
  token = t;
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

function fallbackMessage(status: number): string {
  if (status === 0) return 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.';
  if (status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  if (status === 404) return 'Không tìm thấy dữ liệu.';
  if (status === 413) return 'Ảnh quá lớn (tối đa 5 MB).';
  if (status === 429) return 'Bạn thao tác quá nhanh, thử lại sau ít phút.';
  if (status === 503) return 'Máy chủ đang khởi động, thử lại sau ít giây.';
  return 'Có lỗi xảy ra, thử lại sau.';
}

type Body = Record<string, unknown> | FormData | undefined;

async function raw(method: string, path: string, body?: Body, keepalive = false): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res: Response;
  try {
    try {
      res = await fetch(API_BASE + path, { method, headers, body: payload, keepalive });
    } catch (e) {
      // keepalive requests are capped (~64 KB); retry as a normal request.
      if (!keepalive) throw e;
      res = await fetch(API_BASE + path, { method, headers, body: payload });
    }
  } catch {
    throw new ApiError(0, 'network', fallbackMessage(0));
  }
  if (!res.ok) {
    let code = 'internal';
    let message = fallbackMessage(res.status);
    try {
      const j = await res.json();
      if (j?.error?.message) message = String(j.error.message);
      if (j?.error?.code) code = String(j.error.code);
    } catch {
      /* not JSON */
    }
    const isAuthCall = path.startsWith('/auth/');
    if (res.status === 401 && !isAuthCall && token) {
      setToken(null);
      onUnauthorized?.();
    }
    throw new ApiError(res.status, code, message);
  }
  return res;
}

async function json<T>(method: string, path: string, body?: Body, keepalive = false): Promise<T> {
  const res = await raw(method, path, body, keepalive);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

let legalCache: Promise<LegalRules> | null = null;
/** Forget session caches (sign-out). */
export function clearApiCaches() {
  legalCache = null;
}

const q = (o: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const api = {
  // auth
  login: (email: string, password: string) => json<AuthResponse>('POST', '/auth/login', { email, password }),
  register: (email: string, password: string, displayName: string) =>
    json<AuthResponse>('POST', '/auth/register', { email, password, displayName }),
  me: () => json<User>('GET', '/me'),
  updateMe: (displayName: string) => json<User>('PATCH', '/me', { displayName }),
  stats: () => json<Stats>('GET', '/me/stats'),
  shops: () => json<string[]>('GET', '/me/shops'),

  // catalog
  catalogStatus: () => json<CatalogStatus>('GET', '/catalog/status'),
  brands: () => json<Brand[]>('GET', '/catalog/brands'),
  models: (brandId?: string, search?: string, style?: BikeStyle) =>
    json<BikeModel[]>('GET', '/catalog/models' + q({ brandId, q: search, style })),
  styles: () => json<StyleCount[]>('GET', '/catalog/styles'),
  refreshCatalog: () => json<CatalogStatus>('POST', '/catalog/refresh'),

  // bikes
  bikes: (style?: BikeStyle) => json<Bike[]>('GET', '/bikes' + q({ style })),
  createBike: (b: BikeInput) => json<Bike>('POST', '/bikes', b as unknown as Record<string, unknown>),
  updateBike: (id: string, b: Partial<BikeInput>) => json<Bike>('PATCH', `/bikes/${id}`, b as unknown as Record<string, unknown>),
  setBikeStyle: (id: string, style: BikeStyle) => json<Bike>('PATCH', `/bikes/${id}`, { style }),
  deleteBike: (id: string) => json<void>('DELETE', `/bikes/${id}`),

  // notes
  notes: (bikeId: string) => json<NoteSummary[]>('GET', `/bikes/${bikeId}/notes`),
  createNote: (bikeId: string, title: string, body?: string) =>
    json<Note>('POST', `/bikes/${bikeId}/notes`, body === undefined ? { title } : { title, body }),
  note: (id: string) => json<Note>('GET', `/notes/${id}`),
  updateNote: (id: string, patch: { title?: string; body?: string }, keepalive = false) =>
    json<Note>('PATCH', `/notes/${id}`, patch, keepalive),
  deleteNote: (id: string) => json<void>('DELETE', `/notes/${id}`),
  duplicateNote: (id: string) => json<Note>('POST', `/notes/${id}/duplicate`),

  // parts
  createPart: (noteId: string, p: PartInput) => json<Part>('POST', `/notes/${noteId}/parts`, p as unknown as Record<string, unknown>),
  updatePart: (id: string, p: Partial<PartInput>) => json<Part>('PATCH', `/parts/${id}`, p as unknown as Record<string, unknown>),
  setPartStatus: (id: string, status: PartStatus) => json<Part>('PATCH', `/parts/${id}`, { status }),
  deletePart: (id: string) => json<void>('DELETE', `/parts/${id}`),
  quickAdd: (noteId: string, text: string) => json<Part>('POST', `/notes/${noteId}/quick-add`, { text }),

  // legal (cached in memory for the session)
  legalRules: (): Promise<LegalRules> => {
    if (!legalCache) {
      legalCache = json<LegalRules>('GET', '/legal/rules');
      legalCache.catch(() => {
        legalCache = null;
      });
    }
    return legalCache;
  },

  // photos
  uploadPhoto: (file: Blob, kind: PhotoKind, ids: { noteId?: string; partId?: string; bikeId?: string }) => {
    const fd = new FormData();
    fd.append('kind', kind);
    if (ids.noteId) fd.append('noteId', ids.noteId);
    if (ids.partId) fd.append('partId', ids.partId);
    if (ids.bikeId) fd.append('bikeId', ids.bikeId);
    fd.append('file', file, 'photo.jpg');
    return json<Photo>('POST', '/photos', fd);
  },
  // v1.6 member sample photos for catalog models
  /** multipart upload with progress (fetch cannot report upload progress → XHR). */
  uploadModelImage: (modelId: string, file: Blob, onProgress?: (pct: number) => void) =>
    new Promise<BikeModel>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/catalog/models/${modelId}/image`);
      xhr.setRequestHeader('Accept', 'application/json');
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
      };
      xhr.onerror = () => reject(new ApiError(0, 'network', fallbackMessage(0)));
      xhr.onload = () => {
        let j: { error?: { code?: string; message?: string } } | null = null;
        try {
          j = JSON.parse(xhr.responseText);
        } catch {
          /* not JSON */
        }
        if (xhr.status >= 200 && xhr.status < 300 && j) {
          onProgress?.(100);
          resolve(j as unknown as BikeModel);
          return;
        }
        if (xhr.status === 401 && token) {
          setToken(null);
          onUnauthorized?.();
        }
        const status = xhr.status;
        const msg = j?.error?.message || (status === 413 ? 'Ảnh quá lớn (tối đa 10 MB).' : fallbackMessage(status));
        reject(new ApiError(status, j?.error?.code || 'internal', msg));
      };
      const fd = new FormData();
      fd.append('file', file, file instanceof File ? file.name : 'photo.jpg');
      xhr.send(fd);
    }),
  removeModelImage: (modelId: string) => json<BikeModel>('DELETE', `/catalog/models/${modelId}/image`),
  useBikePhotoAsModelImage: (bikeId: string, photoId: string) =>
    json<{ model: BikeModel; bike: Bike }>('POST', `/bikes/${bikeId}/photos/${photoId}/use-as-model-image`),

  photoBlob: async (id: string) => (await raw('GET', `/photos/${id}`)).blob(),
  deletePhoto: (id: string) => json<void>('DELETE', `/photos/${id}`),
};

export function errMsg(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return 'Có lỗi xảy ra, thử lại sau.';
}
