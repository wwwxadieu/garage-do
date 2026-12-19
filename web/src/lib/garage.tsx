import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, errMsg } from './api';
import type { Bike, Stats } from './types';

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
}

const Ctx = createContext<GarageCtx | null>(null);

export function GarageProvider({ children }: { children: ReactNode }) {
  const [bikes, setBikes] = useState<Bike[] | null>(null);
  const [bikesError, setBikesError] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [selected, setSelected] = useState<string | null>(() => localStorage.getItem(SEL_KEY));
  const [notesVersion, setNotesVersion] = useState(0);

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

  // Keep the selection valid.
  const selectedBikeId = useMemo(() => {
    if (!bikes || bikes.length === 0) return null;
    return bikes.some((b) => b.id === selected) ? selected : bikes[0].id;
  }, [bikes, selected]);

  const value = useMemo(
    () => ({ bikes, bikesError, stats, selectedBikeId, selectBike, reloadBikes, reloadStats, notesVersion, bumpNotes }),
    [bikes, bikesError, stats, selectedBikeId, selectBike, reloadBikes, reloadStats, notesVersion, bumpNotes],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useGarage() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useGarage outside GarageProvider');
  return c;
}
