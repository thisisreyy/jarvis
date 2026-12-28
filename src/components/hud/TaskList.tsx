import React, { useSyncExternalStore } from 'react';
import type { MemoryStore } from '../../memory/MemoryStore';
import { formatDay, localDay, openTasks } from '../../memory/records';

/** The user's own open tasks, soonest first. */
const TaskList: React.FC<{ store: MemoryStore; limit: number }> = ({ store, limit }) => {
  const { records } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const tasks = openTasks(records);
  if (tasks.length === 0) return <p className="note">No open tasks.</p>;

  return (
    <>
      <ul className="space-y-2">
        {tasks.slice(0, limit).map((task) => (
          <li key={task.id}>
            <label className="pointer-events-auto flex cursor-pointer items-center gap-3">
              <input type="checkbox" checked={false} onChange={() => store.setDone(task.id, true)} className="checkbox" />
              <span className="label min-w-0 flex-1 truncate">{task.label}</span>
              {task.date && (
                <span className={`readout ${task.date < localDay() ? '!text-signal-warn' : 'text-ink/60'}`}>
                  {task.date < localDay() ? 'Overdue' : formatDay(task.date)}
                </span>
              )}
            </label>
          </li>
        ))}
      </ul>
      {tasks.length > limit && <p className="note mt-2">{tasks.length - limit} more in Memory.</p>}
    </>
  );
};

export default TaskList;
