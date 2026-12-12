// The API: one handler per "METHOD /path", each returning [status, body] and optionally extra headers. The routes
// that act on the exe (quitting, updates, screenshots, moving the tracker's folder, uninstalling) exist only when the
// server runs inside it.
import { writeDailyBackup, buildBackup, listDailyBackups, loadDailyBackup, backupFileName, beforeRestoreInfo, loadBeforeRestore }
  from '../backup.mjs';
import { NOTIFY_TYPES } from '../notifications/notify.mjs';
import { awayAccount } from '../notifications/runner.mjs';
import { ISSUES_REPO, diagnostics, identity } from '../report.mjs';
import { readLicences } from '../licences.mjs';
import { pcFacts } from '../report-facts.mjs';
import { givenGameFolder } from '../game/folder.mjs';
import { buildState, liveState, resolveAccount, dataStale } from '../state.mjs';
import { createHandlers } from './handlers.mjs';
import { armoryFile } from './armory.mjs';
import { listFolders, makeFolder } from '../folders.mjs';
import picker from '../../desktop/picker.cjs';
import { createSettings } from '../settings.mjs';
import { noteMove } from '../storage.mjs';
import { accountLabel } from '../userdata.mjs';
import { rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { isRecord } from '../store.mjs';
import { draftRevOf } from '../rules.mjs';
import { platform } from '../platform/index.mjs';
import { MINUTE, MB } from '../../web/scripts/lib/constants.js';
import { localDay } from '../../web/scripts/lib/format.js';


/** A name as part of a file name: plain letters and digits, the rest as single dashes. */
const fileSafe = (name) => name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'account';

async function readBody(req, limit = 64 * 1024, tooLarge = 'The request is too large for the tracker to accept.') {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error(tooLarge), { status: 413 });
    chunks.push(c);
  }
  const invalid = () => Object.assign(new Error('The request is not valid JSON.'), { status: 400 });
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw invalid();
  }
  // (every handler reads named parts: a list, a number or null is not a request)
  if (!isRecord(body)) throw invalid();
  return body;
}

/** Allows `n` calls per `ms` milliseconds; allow() is false for the rest of that time. */
const rateLimit = (n, ms) => ({
  n: 0,
  since: Date.now(),
  allow() {
    if (Date.now() - this.since > ms) {
      this.n = 0;
      this.since = Date.now();
    }
    return ++this.n <= n;
  },
});

// What stops or restarts the tracker waits this long after its answer, so the answer reaches the page first.
const AFTER_ANSWER = 200; // ms

/**
 * deps: { shutdown(reason), notifier: { test }, gameRunning(), afterAnswer(fn),
 *   autostart: { get(), set(on) } | null, gameData: { check(), gameFolder() } }.
 * The ones a test leaves out are not used by what it tests.
 * Returns a Map of "METHOD /path" to handler(req, url).
 */
export function createRoutes(ctx, deps) {
  // (`deps.afterAnswer(fn)` runs fn once the answer is on its way: after AFTER_ANSWER, unless a test hands in its own)
  const afterAnswer = deps.afterAnswer || ((fn) => setTimeout(fn, AFTER_ANSWER));
  const h = createHandlers(ctx);
  /** The accounts something is kept for that the save no longer lists: [{ id, label }]. */
  const goneAccounts = () => ctx.user.accountsKept().filter((id) => !ctx.accounts.has(id))
    .map((id) => ({ id, label: accountLabel(ctx.user.names, id) }));
  // at most 20 page error reports a minute
  const clientErrors = rateLimit(20, MINUTE);
  const json = (handler, limit, tooLarge) => async (req) => handler(await readBody(req, limit, tooLarge));
  const appSettings = createSettings(ctx, deps);

  // "METHOD /path" to a handler(req, url) that returns [status, body]
  const routes = new Map(Object.entries({
    // The page sends the revision it has. If nothing changed, only the values that change on their own are sent.
    'GET /api/state': async (req, url) => {
      const account = resolveAccount(ctx, url.searchParams.get('account'));
      // (and the draft revision it has, when it says it: another window may have saved a newer draft)
      const draft = url.searchParams.get('draft');
      if (url.searchParams.get('rev') === String(ctx.rev) && url.searchParams.get('for') === String(account)
        && (draft === null || draft === String(draftRevOf(account && ctx.user.drafts[account])))) {
        return [200, { unchanged: true, rev: ctx.rev, ...liveState(ctx) }];
      }
      return [200, buildState(ctx, account, { lean: url.searchParams.get('lean') === '1' })];
    },
    'GET /api/backup': async () => [200, JSON.stringify(buildBackup(ctx.user.backupFiles()), null, 2),
      { 'content-disposition': `attachment; filename="${backupFileName(localDay())}"` }],
    'POST /api/name': json(h.name),
    'POST /api/talents': json(h.talents),
    'POST /api/army': json(h.army),
    'POST /api/plans': json(h.plan),
    'POST /api/draft': json(h.draft),
    'POST /api/armies': json(h.armies),
    'POST /api/armies/save': json(h.saveArmy),
    'POST /api/armies/delete': json(h.deleteArmy),
    'POST /api/armies/change': json(h.changeArmy),
    'POST /api/pvp/result': json(h.pvpResult),
    'POST /api/restore': json(h.restore, 20 * MB),
    // One account's saved armies as a file, and adding the armies of such a file.
    'GET /api/armory': async (req, url) => {
      // (the account asked for, not another one in its place: a file of someone else's armies is no export of these)
      const account = url.searchParams.get('account');
      if (!ctx.accounts.has(account)) {
        return [400, { error: 'That account is not in the game\'s save on this PC.', code: 'stale' }];
      }
      const label = accountLabel(ctx.user.names, account);
      return [200, JSON.stringify(armoryFile(ctx.user.armies[account] || []), null, 2),
        { 'content-disposition': `attachment; filename="rumble-armory-${fileSafe(label)}-${localDay()}.json"` }];
    },
    'POST /api/armory/import': json(h.importArmory, MB,
      'The file is too big for the Armory. Armies are small: pick a file saved with Export armory.'),
    // One season's PvP readings of an account (season: the save's id of it), for Past seasons on the PvP tab.
    'GET /api/pvp/season': async (req, url) => {
      const account = resolveAccount(ctx, url.searchParams.get('account'));
      const season = url.searchParams.get('season');
      return [200, { log: ((account && ctx.user.pvpHistory[account]) || []).filter((e) => e.season === season) }];
    },
    // The automatic backups and the copy from before the last restore, and restoring one of them ({ day } or
    // { before: true }).
    'GET /api/backups': async () => [200, { backups: await listDailyBackups(ctx.paths.BACKUPS),
      beforeRestore: await beforeRestoreInfo(ctx.paths.BACKUPS) }],
    'POST /api/backups/restore': async (req) => {
      const { day, before } = await readBody(req);
      return h.restoreFrom(() => (before ? loadBeforeRestore(ctx.paths.BACKUPS) : loadDailyBackup(ctx.paths.BACKUPS, day)));
    },
    'GET /api/notifications': async () => {
      const { notifySettings, sentLog } = ctx.user;
      return [200, { settings: notifySettings, types: NOTIFY_TYPES, log: sentLog.log.slice(-20).reverse(),
        pending: sentLog.pending.length, playing: await deps.gameRunning(), away: awayAccount(ctx, notifySettings) }];
    },
    'POST /api/notifications': async (req) => {
      const { settings } = await readBody(req);
      // (without them, every setting would go back to what it is at first)
      if (!isRecord(settings)) {
        return [400, { error: 'The notification settings were not sent. Close and open the tracker\'s window again, then try '
          + 'again.' }];
      }
      await ctx.user.setNotifySettings(settings);
      return [200, { ok: true, settings: ctx.user.notifySettings }];
    },
    'POST /api/notifications/test': async () => {
      const ok = await deps.notifier.test();
      return ok ? [200, { ok: true }] : [500, { error: 'Windows did not accept the notification. Check that '
        + 'notifications are on in Windows Settings → System → Notifications.' }];
    },
    // Settings: Start with Windows, closing the window, new versions, the game's folder (settings.mjs).
    'GET /api/settings': async () => [200, await appSettings.get()],
    'POST /api/settings': async (req) => {
      const r = await appSettings.change(await readBody(req));
      return r.error ? [r.status, { error: r.error }] : [200, { ok: true, ...r.view }];
    },
    // The open-folder buttons in Settings: shows the tracker's own folder or the game's in Explorer. A folder that is
    // gone is said, not handed to Explorer (which would open another folder in its place), and so is an Explorer that
    // did not start.
    'POST /api/open-folder': async (req) => {
      const { which } = await readBody(req);
      const folder = which === 'storage' ? ctx.host.options.storage?.folder : which === 'game' ? await deps.gameData?.gameFolder() : null;
      if (!folder) return [400, { error: 'There is no such folder to open.' }];
      if (!(await stat(folder).catch(() => null))?.isDirectory()) return [404, { error: `That folder is gone: ${folder}` }];
      try {
        await platform.openFolder(folder);
      } catch (e) {
        return [500, { error: e.message }];
      }
      return [200, { ok: true }];
    },
    // The Startup apps page of Windows' own settings, for a Start with Windows that Windows has turned off.
    'POST /api/open-startup-settings': async () => {
      try {
        await platform.openStartupSettings();
      } catch (e) {
        return [500, { error: e.message }];
      }
      return [200, { ok: true }];
    },
    // Picking a folder on the page: the folders in one (the disks when none is named), and making a new one.
    'GET /api/folders': async (req, url) => {
      try {
        // (with the words on the picker, which are the same on every picker of the tracker's)
        return [200, { ...await listFolders(url.searchParams.get('dir'), platform), words: picker.WORDS }];
      } catch (e) {
        return [400, { error: e.message }];
      }
    },
    'POST /api/folders': async (req) => {
      const { dir, name } = await readBody(req);
      try {
        return [200, { ok: true, path: await makeFolder(dir, name) }];
      } catch (e) {
        return [400, { error: e.message }];
      }
    },
    // Script errors reported by the page, for "Report a problem".
    'POST /api/client-error': async (req) => {
      const b = await readBody(req, 8 * 1024);
      if (clientErrors.allow()) ctx.errorLog.add(`page${b.where ? ` ${String(b.where).slice(0, 20)}` : ''}`,
        `${b.message || ''}${b.stack ? `\n${b.stack}` : ''}`);
      return [200, { ok: true }];
    },
    // Diagnostics shown before opening an issue (already cleaned).
    'GET /api/report': async (req, url) => {
      // (the launcher asks this with no key, to see whether a tracker is there and whose: it is told no more than that)
      if (!req.keyed) return [200, identity(ctx.appVersion)];
      const t = ctx.tables;
      const gameFolder = await deps.gameData?.gameFolder?.() || '';
      const details = diagnostics({
        pc: await pcFacts(ctx, { gameFolder, givenFolder: await givenGameFolder(ctx) }), scan: ctx.scan,
        appVersion: ctx.appVersion, standalone: ctx.standalone, gameBuild: ctx.scan.gameBuild, accounts: ctx.accounts.size,
        errors: ctx.errorLog.list(),
        data: {
          dataBuild: t.gameData?.gameBuild, dataVersion: t.gameData?.dataVersion, stale: dataStale(ctx),
          readError: ctx.gameData.error,
        },
        page: url.searchParams.get('page'),
      });
      return [200, { repo: ISSUES_REPO, appVersion: ctx.appVersion, details, errors: ctx.errorLog.list().length }];
    },
    // Accounts the tracker keeps something for that the game's save no longer has (an account removed from this PC),
    // and removing what is kept for one: a backup is written first, so it can be had back from Backups.
    'GET /api/accounts/gone': async () => [200, { accounts: goneAccounts() }],
    'POST /api/accounts/remove': async (req) => {
      const { id } = await readBody(req);
      if (!goneAccounts().some((a) => a.id === id)) {
        return [400, { error: 'Only an account the game no longer has on this PC can be removed.' }];
      }
      await writeDailyBackup(ctx.paths.BACKUPS, ctx.user.backupFiles());
      await ctx.user.removeAccount(id);
      await rm(path.join(ctx.paths.STATE, `${id}.json`), { force: true });
      ctx.bump();
      return [200, { ok: true }];
    },
    // The licences of the tracker and of what the exe carries (Settings, Licences)
    'GET /api/licences': async () => [200, { files: await readLicences(ctx.paths.ROOT) }],
    'POST /api/report/clear': async () => {
      ctx.errorLog.clear();
      ctx.dataDamaged = false; // (automatic backups go on: lifecycle.mjs)
      ctx.bump();
      return [200, { ok: true }];
    },
    // The page asks for this when its window comes into view, so a tracker that sat in the tray for hours learns of
    // a new version when someone looks at it. Not more often than every few minutes.
    'POST /api/update/check': async () => {
      await ctx.appUpdate.checkIfDue();
      return [200, { ok: true }];
    },
    // Later in the update pop-up hides it for a day, or until a newer version.
    'POST /api/update/later': async () => {
      await ctx.appUpdate.later();
      return [200, { ok: true }];
    },
  }));
  if (ctx.standalone) {
    // Take a screenshot in Report a problem opens Windows' snipping overlay, which copies the capture.
    routes.set('POST /api/screenshot', async () => {
      ctx.host.takeScreenshot();
      return [200, { ok: true }];
    });
    routes.set('POST /api/quit', async () => {
      afterAnswer(() => deps.shutdown('Quit from the page'));
      return [200, { ok: true }];
    });
    routes.set('POST /api/update', async () => ctx.appUpdate.start());
    routes.set('POST /api/update/cancel', async () => ctx.appUpdate.cancel());
    // The tracker's folder in Settings: the move is noted, then the tracker restarts and moves its files
    routes.set('POST /api/storage', async (req) => {
      const { folder } = await readBody(req);
      if (!ctx.host.options.storage) return [400, { error: 'Only RumbleTracker.exe can move its folder.' }];
      if (ctx.gameData.reading) return [400, { error: 'The game data is being read. Move the files once that is done.' }];
      let home;
      try {
        home = await noteMove(ctx.host.options.storage, folder);
      } catch (e) {
        if (e.cause) console.log(`Noting the move failed: ${e.cause.message}`);
        return [400, { error: e.message }];
      }
      afterAnswer(() => ctx.host.restart());
      return [200, { ok: true, folder: home }];
    });
    // Uninstall in Settings: after the answer reaches the page, the tracker stops and removes itself
    routes.set('POST /api/uninstall', async () => {
      afterAnswer(() => ctx.host.uninstall());
      return [200, { ok: true }];
    });
  }
  return routes;
}
