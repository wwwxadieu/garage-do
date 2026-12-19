import { useCallback, useEffect, useState } from 'react';
import { api, errMsg } from './api';
import { useGarage } from './garage';
import type { NoteSummary } from './types';

/** Notes of one bike, or of all bikes when bikeId === '*'. Refetches quietly when notesVersion changes. */
export function useNotes(bikeId: string | null) {
  const { notesVersion, bikes } = useGarage();
  const [notes, setNotes] = useState<NoteSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const bikeIds = bikes?.map((b) => b.id).join(',') ?? '';

  useEffect(() => {
    setNotes(null);
    setError(null);
  }, [bikeId]);

  useEffect(() => {
    if (!bikeId) return;
    let alive = true;
    const load = async () => {
      if (bikeId === '*') {
        if (!bikeIds) return [];
        const lists = await Promise.all(bikeIds.split(',').map((id) => api.notes(id)));
        return lists.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      }
      return api.notes(bikeId);
    };
    load()
      .then((n) => {
        if (alive) {
          setNotes(n);
          setError(null);
        }
      })
      .catch((e) => alive && setError(errMsg(e)));
    return () => {
      alive = false;
    };
  }, [bikeId, notesVersion, tick, bikeIds]);

  const retry = useCallback(() => setTick((t) => t + 1), []);
  return { notes, error, retry };
}
