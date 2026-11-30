'use client';

import { useEffect, useState } from 'react';
import { readAccountState, type AccountState } from './api';

/** Null while loading, or if it could not be read. */
export function useAccountState(): AccountState | null {
  const [state, setState] = useState<AccountState | null>(null);

  useEffect(() => {
    let cancelled = false;
    void readAccountState().then((s) => { if (!cancelled) setState(s); });
    return () => { cancelled = true; };
  }, []);

  return state;
}
