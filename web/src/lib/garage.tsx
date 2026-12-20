import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, errMsg } from './api';
import { FEATURES } from './features';
import { STYLES, styleOf } from './format';
import { bikeStatusOf, countBikeStatuses, sortBikesByStatus } from './bikes';
import type { Bike, BikeStatus, BikeStyle, Stats } from './types';

const SEL_KEY = 'garagedo.bike';

interface GarageCtx {
  bikes: Bike[] | null;
  bikesError: string | null;
  stats: Stats | null;
  selectedBikeId: string | null;
  selectBike: (id: string) => void;
  reloadBikes: () => Promise<void>;
  reloadStats: () => void;
  /** Incremented whenever notes/parts change, so lists refetch quietly. */
  notesVersion: number;
  bumpNotes: () => void;
  /** Style filter shared by the garage, sidebar and all-notes list (null = all). */
  styleFilter: BikeStyle | null;
  setStyleFilter: (s: BikeStyle | null) => void;
  /** Styles the user actually has, in enum order, with bike counts. */
  ownedStyles: { key: BikeStyle; label: string; count: number }[];
  /** v1.8: bike-status filter (null = all); only applies while the user has ≥ 1 non-owned bike. */
  statusFilter: BikeStatus | null;
  setStatusFilter: (s: BikeStatus | null) => void;
  /** Bike counts per status (inside the style filter). */
  statusCounts: Record<BikeStatus, number>;
  /** True when at least one bike is incoming or sold (→ show the status filter row). */
  hasStatusFilter: boolean;
  /** Bikes matching the style + status filters, ordered owned → incoming → sold. */
  visibleBikes: Bike[] | null;
}

const Ctx = createContext<GarageCtx | null>(null);

export function GarageProvider({ children }: { children: ReactNode }) {
  const [bikes, setBikes] = useState<Bike[] | null>(null);
  const [bikesError, setBikesError] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [selected, setSelected] = useState<string | null>(() => localStorage.getItem(SEL_KEY));
  const [notesVersion, setNotesVersion] = useState(0);
  const [rawFilter, setStyleFilter] = useState<BikeStyle | null>(null);
  const [rawStatus, setStatusFilter] = useState<BikeStatus | null>(null);

  const selectBike = useCallback((id: string) => {
    setSelected(id);
    localStorage.setItem(SEL_KEY, id);
  }, []);

  const reloadStats = useCallback(() => {
    api.stats().then(setStats).catch(() => undefined);
  }, []);

  const reloadBikes = useCallback(async () => {
    try {
      const list = await api.bikes();
      setBikes(list);
      setBikesError(null);
    } catch (e) {
      setBikesError(errMsg(e));
    }
  }, []);

  const bumpNotes = useCallback(() => {
    setNotesVersion((v) => v + 1);
    reloadStats();
  }, [reloadStats]);

  useEffect(() => {
    reloadBikes();
    reloadStats();
  }, [reloadBikes, reloadStats]);

  const ownedStyles = useMemo(() => {
    const counts = new Map<BikeStyle, number>();
    bikes?.forEach((b) => {
      const k = styleOf(b.style);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    });
    return STYLES.filter((s) => counts.has(s.key)).map((s) => ({ ...s, count: counts.get(s.key)! }));
  }, [bikes]);

  // A filter only applies while the user still has 2+ styles and one of them is the filtered style.
  const styleFilter = FEATURES.garageStyleFilter && ownedStyles.length > 1 && ownedStyles.some((s) => s.key === rawFilter) ? rawFilter : null;

  const styledBikes = useMemo(
    () => (bikes && styleFilter ? bikes.filter((b) => styleOf(b.style) === styleFilter) : bikes),
    [bikes, styleFilter],
  );
  const statusCounts = useMemo(() => countBikeStatuses(styledBikes ?? []), [styledBikes]);
  const hasStatusFilter = useMemo(() => !!bikes?.some((b) => bikeStatusOf(b.status) !== 'owned'), [bikes]);
  // The status filter only applies while the row is shown and the filtered status still has bikes.
  const statusFilter = hasStatusFilter && rawStatus && statusCounts[rawStatus] > 0 ? rawStatus : null;
  const visibleBikes = useMemo(() => {
    if (!styledBikes) return styledBikes;
    const list = statusFilter ? styledBikes.filter((b) => bikeStatusOf(b.status) === statusFilter) : styledBikes;
    return sortBikesByStatus(list);
  }, [styledBikes, statusFilter]);

  // Keep the selection valid (and inside the filtered set).
  const selectedBikeId = useMemo(() => {
    if (!visibleBikes || visibleBikes.length === 0) return null;
    return visibleBikes.some((b) => b.id === selected) ? selected : visibleBikes[0].id;
  }, [visibleBikes, selected]);

  const value = useMemo(
    () => ({
      bikes, bikesError, stats, selectedBikeId, selectBike, reloadBikes, reloadStats, notesVersion, bumpNotes,
      styleFilter, setStyleFilter, ownedStyles, visibleBikes,
      statusFilter, setStatusFilter, statusCounts, hasStatusFilter,
    }),
    [bikes, bikesError, stats, selectedBikeId, selectBike, reloadBikes, reloadStats, notesVersion, bumpNotes, styleFilter, ownedStyles, visibleBikes,
      statusFilter, statusCounts, hasStatusFilter],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useGarage() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useGarage outside GarageProvider');
  return c;
}
