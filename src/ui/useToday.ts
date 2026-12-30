import { useEffect, useState } from 'react';
import { localDate } from '../domain/dates';

const untilMidnight = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();

/** Today's date. It turns over at midnight, and when the app comes back from the background on a new day. */
export function useToday(): string {
  const [today, setToday] = useState(() => localDate(new Date()));
  useEffect(() => {
    let midnight: ReturnType<typeof setTimeout> | undefined;
    const waitForMidnight = () => {
      clearTimeout(midnight);
      midnight = setTimeout(refresh, untilMidnight(new Date()) + 500);
    };
    function refresh() {
      if (document.visibilityState !== 'hidden') setToday(localDate(new Date()));
      waitForMidnight();
    }
    waitForMidnight();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      clearTimeout(midnight);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  return today;
}
