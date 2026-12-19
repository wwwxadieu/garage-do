import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, errMsg } from './api';
import { FEATURES } from './features';
import { STYLES, styleOf } from './format';
import type { Bike, BikeStyle, Stats } from './types';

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
  /** Bikes matching the style filter. */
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

  const visibleBikes = useMemo(
    () => (bikes && styleFilter ? bikes.filter((b) => styleOf(b.style) === styleFilter) : bikes),
    [bikes, styleFilter],
  );

  // Keep the selection valid (and inside the filtered set).
  const selectedBikeId = useMemo(() => {
    if (!visibleBikes || visibleBikes.length === 0) return null;
    return visibleBikes.some((b) => b.id === selected) ? selected : visibleBikes[0].id;
  }, [visibleBikes, selected]);

  const value = useMemo(
    () => ({
      bikes, bikesError, stats, selectedBikeId, selectBike, reloadBikes, reloadStats, notesVersion, bumpNotes,
      styleFilter, setStyleFilter, ownedStyles, visibleBikes,
    }),
    [bikes, bikesError, stats, selectedBikeId, selectBike, reloadBikes, reloadStats, notesVersion, bumpNotes, styleFilter, ownedStyles, visibleBikes],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useGarage() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useGarage outside GarageProvider');
  return c;
}
