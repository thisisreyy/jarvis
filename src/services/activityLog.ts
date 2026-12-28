export type ActivityStatus = 'running' | 'done' | 'failed' | 'cancelled';

export interface Activity {
  id: number;
  label: string;
  status: ActivityStatus;
  startedAt: number;
  endedAt?: number;
}

const MAX_ENTRIES = 30;

/** Record of operations the app really performed, with measured durations. Session only. */
export class ActivityLog {
  private entries: readonly Activity[] = [];
  private nextId = 1;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Stable between changes, as useSyncExternalStore requires. Newest first. */
  getSnapshot = (): readonly Activity[] => this.entries;

  /** Returns the function that closes the entry. Only the first call counts. */
  start(label: string): (status?: Exclude<ActivityStatus, 'running'>, label?: string) => void {
    const id = this.nextId++;
    const entry: Activity = { id, label, status: 'running', startedAt: Date.now() };
    this.commit([entry, ...this.entries].slice(0, MAX_ENTRIES));
    return (status = 'done', finalLabel) => {
      this.commit(
        this.entries.map((entry) =>
          entry.id === id && entry.status === 'running'
            ? { ...entry, status, label: finalLabel ?? entry.label, endedAt: Date.now() }
            : entry,
        ),
      );
    };
  }

  private commit(entries: readonly Activity[]): void {
    this.entries = entries;
    this.listeners.forEach((listener) => listener());
  }
}

export const activityLog = new ActivityLog();
