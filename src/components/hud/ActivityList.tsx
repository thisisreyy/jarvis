import React, { useSyncExternalStore } from 'react';
import { activityLog, type ActivityStatus } from '../../services/activityLog';
import StatusLamp, { type Tone } from './StatusLamp';

const TONE: Record<ActivityStatus, Tone> = { running: 'active', done: 'ok', failed: 'alert', cancelled: 'idle' };

const ActivityList: React.FC<{ limit: number }> = ({ limit }) => {
  const entries = useSyncExternalStore(activityLog.subscribe, activityLog.getSnapshot);
  if (entries.length === 0) return <p className="note">Nothing running.</p>;

  return (
    <ul className="space-y-2">
      {entries.slice(0, limit).map((entry) => (
        <li key={entry.id} className="flex items-center gap-3">
          <StatusLamp tone={TONE[entry.status]} pulse={entry.status === 'running'} size={6} />
          <span className="label flex-1 truncate">{entry.label}</span>
          <span className="readout text-ink/60">
            {entry.status === 'running'
              ? 'Running'
              : entry.status === 'cancelled'
                ? 'Stopped'
                : entry.status === 'failed'
                  ? 'Failed'
                  : `${((entry.endedAt! - entry.startedAt) / 1000).toFixed(1)} s`}
          </span>
        </li>
      ))}
    </ul>
  );
};

export default ActivityList;
