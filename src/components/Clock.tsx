import React, { useEffect, useState } from 'react';

/** Holds its own tick, so the second hand does not re-render the whole interface. */
const Clock: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="text-right">
      <time className="font-display text-2xl font-light tabular-nums leading-none text-ink" dateTime={now.toISOString()}>
        {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
      </time>
      <p className="label mt-1.5">
        {now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
      </p>
    </div>
  );
};

export default Clock;
