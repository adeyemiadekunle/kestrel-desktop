import React, { useEffect, useState } from "react";

/** As many bars as fit in the narrowest panel. */
const MOST_BARS = 36;

/** The time, again each second for as long as something runs. */
export function useNow(isOn: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!isOn) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isOn]);
  return now;
}

/**
 * How far something is, as the tail of a kestrel: thin bars for what is over, and the wide band at its
 * end is now. What is around it says the same in words.
 */
export function Tail({ bars, band = 10, title }: { bars: number; band?: number; title: string }) {
  return (
    <div className="tail" aria-hidden="true" title={title}>
      {Array.from({ length: Math.min(MOST_BARS, bars) }, (_, index) => (
        <i key={index} />
      ))}
      <b style={{ width: `${band}px` }} />
    </div>
  );
}

/** A bar for each minute that is over. The band grows with the minute that passes. */
export function TimeTail({ ms }: { ms: number }) {
  const seconds = Math.max(0, ms) / 1000;
  return (
    <Tail
      bars={Math.floor(seconds / 60)}
      band={4 + ((seconds % 60) / 60) * 14}
      title="One bar for each minute"
    />
  );
}
