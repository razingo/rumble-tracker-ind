// Sends due notifications every 30 seconds. notify.mjs decides what is due and the platform shows it. Each notification
// is sent once. Quiet hours hold them until the quiet hours end, and the kinds the player doesn't want while playing
// are held until the game has closed: both wait in the log's `pending` (the newest HELD_MAX of them).
import { combined, dueNotifications, fresh, inQuietHours, tabOf } from './notify.mjs';
import { platform } from '../platform/index.mjs';
import { host } from '../host.mjs';
import { accountView } from '../account-view.mjs';
import { accountLabel } from '../userdata.mjs';
import { DAY, HOUR, SECOND } from '../../web/scripts/lib/constants.js';

export const HELD_MAX = 20; // the notifications that wait at most: older ones give way
/**
 * The account notifications are for when it isn't on this PC (a backup from another PC, or a save that is gone):
 * { id, label }, or null. Nothing is sent for it until it is back; the choice is kept so that it works again then.
 */
export const awayAccount = (ctx, settings) => (settings.account && !ctx.accounts.get(settings.account)?.snapshot
  ? { id: settings.account, label: accountLabel(ctx.user.names, settings.account) } : null);

// How long a notification is remembered as sent after it was last due. One that stays due (a mini that stays ready to
// upgrade) stays remembered, so it is not told of again for being old.
export const REMEMBERED_DAYS = 30;
// Toasts wait for the launcher to set up their name and link, for this long at most (then they go as they are).
export const SETUP_WAIT = 90 * SECOND;
// Where Windows shows none (blocked, or no way to), every check asks only so many times in a row: then once an hour.
const FAILURES_IN_A_ROW = 3;
// A notification Windows refuses this many times while it shows others is given up (its text is what it refuses).
const TRIES = 3;
const LOG_MAX = 50; // the notifications kept in the log; Settings shows the last 20

/**
 * gameRunning(): Promise<boolean>; now(): the time in ms; settingUp(): whether the launcher still sets up the name and
 * link toasts are sent with. Returns { tick, test, busy }.
 */
export function createNotifier(ctx, { gameRunning, toast = platform.showNotification, now: clock = Date.now,
  settingUp = () => host.notificationIdentity().pending }) {
  const u = () => ctx.user;
  const startedAt = clock();

  // Whether the last notification could not be shown: that is told of once, in the log and in Report a problem.
  let failing = false;
  let failures = 0; // in a row
  let notBefore = 0; // when Windows is asked again after that many
  /** What Windows said to one notification. */
  const heard = (ok) => {
    failures = ok ? 0 : failures + 1;
    notBefore = failures >= FAILURES_IN_A_ROW ? clock() + HOUR : 0;
    if (ok) {
      failing = false;
      lastShown = clock();
    }
  };
  function noteFailing(stamp, n) {
    failing = true;
    u().sentLog.log.push({ t: stamp, type: n.type, title: n.title, body: n.body, delivered: false });
    ctx.errorLog?.add('notification', 'Windows did not show a notification. It is tried again at the next check, and after '
      + `${FAILURES_IN_A_ROW} failures once an hour.`);
  }

  const tries = new Map(); // key: how many times Windows refused it, and when it was first
  let lastShown = 0; // when Windows last showed a notification
  /** Counts a refusal of each of `items`, and gives back those still to be tried again; the rest are given up, said. */
  function afterRefusal(items, stamp) {
    return items.filter((n) => {
      const t = tries.get(n.key) || { count: 0, first: clock() };
      tries.set(n.key, { ...t, count: t.count + 1 });
      if (t.count + 1 < TRIES || lastShown <= t.first) return true;
      tries.delete(n.key);
      u().sentLog.log.push({ t: stamp, type: n.type, title: n.title, body: n.body, delivered: false, gaveUp: true });
      ctx.errorLog?.add('notification', `Windows refused the notification "${n.title}" ${TRIES} times, so the tracker gave up on it.`);
      return false;
    });
  }

  let dueKeys = new Set(); // the keys due at the last check
  async function save() {
    const log = u().sentLog;
    const cutoff = clock() - REMEMBERED_DAYS * DAY; // (a key that old may be told of again)
    // (one still due is remembered from now: a mark is the last time it was due)
    const stamp = new Date(clock()).toISOString();
    for (const [k, t] of Object.entries(log.sent)) {
      if (dueKeys.has(k)) log.sent[k] = stamp;
      else if (Date.parse(t) < cutoff) delete log.sent[k];
    }
    log.log = log.log.slice(-LOG_MAX);
    await u().save('sentLog');
  }

  async function run() {
    const { notifySettings: settings, sentLog: log } = u();
    // (while a restore replaces the files, the next check is soon enough)
    if (!settings.enabled || ctx.restoring) return;
    const now = clock();
    // (quiet hours, and the first seconds while the toasts' name and link are set up, hold everything the same way)
    const quiet = inQuietHours(settings.quiet, new Date(now)) || (settingUp() && now - startedAt < SETUP_WAIT);
    const list = [...ctx.accounts.entries()]
      .filter(([id, acc]) => acc.snapshot && (!settings.account || id === settings.account))
      .map(([id]) => accountView(ctx, id)); // (as the page shows it)
    const dueNow = dueNotifications({
      now, accounts: list, events: ctx.tables.events, store: ctx.tables.store, rules: ctx.tables.rules,
      pvp: ctx.tables.pvp, plans: u().plans, settings,
      multi: list.length > 1, newVersion: ctx.appUpdate.newVersion,
    });
    const due = dueNow.filter((n) => !log.sent[n.key]);
    // What is true of the account now, for a held notification of a kind that is true as long as it stays so (no
    // `until`: a mini ready to upgrade, enough tickets for a goal, a new version): one that no longer is goes unsent,
    // as a mini upgraded meanwhile.
    const stillDue = new Set(dueNow.map((n) => n.key));
    dueKeys = stillDue;
    const stillTrue = (n) => n.until != null || stillDue.has(n.key);
    // (an account of this PC, whichever ones the notifications are for; or a save that was read and has none)
    const read = [...ctx.accounts.values()].some((acc) => acc.snapshot) || (!!ctx.scan.lastScan && !ctx.accounts.size);
    if (!(u().notifyBaseline && read) && !due.length && !(log.pending.length && !quiet)) return;
    const stamp = new Date(now).toISOString();
    for (const n of due) log.sent[n.key] = stamp;
    // On the first run with the save read, what is already due is recorded without a notification. That run is
    // over even when nothing was due.
    if (u().notifyBaseline) {
      if (read) u().notifyBaseline = false;
      await save();
      return;
    }
    // What waits and what is new, the oldest first, as each is to be sent now: one that waited past the time it was
    // true for goes (an event that has ended), and a countdown in a title is counted again (notify.mjs, fresh). In
    // quiet hours all of it waits.
    // (an entry that is no notification, as in a damaged file, or has a countdown but nothing to count it in, is left
    // out rather than stopping them all; and one of a kind that was turned off meanwhile is not sent)
    const held = log.pending.filter((n) => n && typeof n === 'object' && typeof n.type === 'string'
      && (n.ends == null || typeof n.template === 'string') && stillTrue(n) && settings.types[n.type]?.on !== false);
    const queue = [...held, ...due].map((n) => fresh(n, now)).filter(Boolean);
    // One that waited past the end of what it tells of is not sent, but Recent lists it, so it is not lost silently.
    for (const n of held) {
      if (n.until != null && now >= n.until) log.log.push({ t: stamp, type: n.type, title: n.title, body: n.body,
        delivered: false, expired: true });
    }
    if (quiet) {
      log.pending = queue.slice(-HELD_MAX);
      await save();
      return;
    }
    // While the game runs, the kinds the player doesn't want then go on waiting.
    const playing = await gameRunning();
    const wanted = (n) => !playing || !!settings.types[n.type]?.whenPlaying;
    const batch = queue.filter(wanted);
    const waiting = queue.filter((n) => !wanted(n)).slice(-HELD_MAX);
    // (nothing to send, nothing new to keep and nothing dropped: the log is as it was)
    const dropped = waiting.length !== log.pending.length;
    log.pending = waiting;
    if (!batch.length && !due.length) {
      if (dropped) await save();
      return;
    }
    // More than two of one kind are combined into one notification.
    const byType = new Map();
    for (const n of batch) (byType.get(n.type) || byType.set(n.type, []).get(n.type)).push(n);
    let saidSent = false;
    const failed = []; // (Windows didn't show it: it waits for the next check instead of being counted as sent)
    for (const [type, items] of byType) {
      const combine = items.length > 2;
      for (const n of combine ? [{ ...combined(type, items), key: `${type}:several`,
        until: items.some((i) => i.until == null) ? undefined : Math.max(...items.map((i) => i.until)) }] : items) {
        // (waiting: it stays in the list, and is not noted as another failure)
        if (clock() < notBefore) {
          failed.push(...(combine ? items : [n]));
          continue;
        }
        // (written down as sent before the toast is shown: a sign-out meanwhile must not show it again)
        if (!saidSent) {
          saidSent = true;
          await save();
        }
        const ok = await toast(n.title, n.body, { tag: n.key, expires: n.until ?? n.ends ?? now + DAY,
          tab: tabOf(n.type) });
        heard(ok);
        if (ok) {
          log.log.push({ t: stamp, type: n.type, title: n.title, body: n.body, delivered: true });
        } else {
          failed.push(...afterRefusal(combine ? items : [n], stamp));
          if (!failing) noteFailing(stamp, n);
        }
      }
    }
    log.pending = [...waiting, ...failed].slice(-HELD_MAX);
    await save();
  }

  /** "Send a test notification". */
  async function test() {
    const title = 'Test notification', body = 'Notifications from the tracker are working.';
    const ok = await toast(title, body);
    heard(ok);
    u().sentLog.log.push({ t: new Date(clock()).toISOString(), type: 'test', title, body, delivered: ok });
    await save();
    return ok;
  }

  // One check at a time: a slow toast can outlast the 30 seconds, and a second check running beside it would write its
  // own list of waiting notifications over the first's. A call made meanwhile gets the check that is running.
  let running = null;
  const tick = () => (running ??= run().finally(() => { running = null; }));

  /** The check that runs now, if any (waited for when the tracker stops: server/lifecycle.mjs). */
  const busy = () => running;

  return { tick, test, busy };
}
