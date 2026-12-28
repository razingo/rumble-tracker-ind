// The PC's time zone while the tracker runs. Node.js reads it once, at start, and keeps it: after a flight, quiet hours
// and the times in notifications would stay those of home until a restart. main.mjs looks every half hour.
import launcherEnv from '../desktop/launcher/env.cjs';

const { OWN_ZONE } = launcherEnv;
/** Whether dates can be written in the time zone `name`. */
export const isZone = (name) => {
  try {
    return !!name && !!Intl.DateTimeFormat('en-US', { timeZone: name });
  } catch {
    return false;
  }
};

/**
 * `ask()` resolves to the system's time zone by its IANA name, or to null when it can't say (platform.timeZone).
 * Returns { check }: check() takes over the zone the system has now when it is another than last time, and resolves to
 * whether it did. A new zone is set as TZ in `env` (the process's own), which Node.js goes by from then on.
 */
export function createZoneWatch({ ask, env = process.env, log = console.log }) {
  // A TZ from outside is the player's own choice. One the tracker set itself is only left over: the exe that starts
  // after an update or a move inherits it, and the PC may be elsewhere by then.
  const own = !!env.TZ && env.TZ === env[OWN_ZONE];
  const chosen = !!env.TZ && !own;
  let last = own ? env.TZ : null;
  return {
    async check() {
      if (chosen) return false;
      const now = await ask();
      if (!isZone(now) || now === last) return false;
      const first = last === null;
      last = now;
      // (the first answer is the zone Node.js read at start)
      if (first) return false;
      env.TZ = now;
      env[OWN_ZONE] = now;
      log(`Time zone: ${now}`);
      return true;
    },
  };
}
