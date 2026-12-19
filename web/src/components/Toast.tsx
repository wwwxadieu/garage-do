import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

interface ToastOpts {
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
}
interface ToastItem extends ToastOpts {
  id: number;
  text: string;
}

const Ctx = createContext<((text: string, opts?: ToastOpts) => void) | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const seq = useRef(0);

  const show = useCallback((text: string, opts?: ToastOpts) => {
    window.clearTimeout(timer.current);
    const id = ++seq.current;
    setToast({ id, text, ...opts });
    timer.current = window.setTimeout(() => setToast((t) => (t?.id === id ? null : t)), opts?.duration ?? 3200);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <Ctx.Provider value={show}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {toast && (
          <div className="toast" key={toast.id}>
            <span>{toast.text}</span>
            {toast.actionLabel && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  toast.onAction?.();
                  setToast(null);
                }}
              >
                {toast.actionLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useToast outside ToastProvider');
  return c;
}
