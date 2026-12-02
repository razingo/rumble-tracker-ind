// The tracker's own settings, as Settings shows and changes them: Start with Windows, what closing the window does,
// whether new versions are looked for and the game's folder given by hand. A change is checked whole before any of it
// is kept: Start with Windows first, since Windows may refuse it, then the rest. What a change sets off (a new check
// for a version, looking at the game data again) is done here too.
import { host } from './host.mjs';
import { checkGameFolder, keepGameFolder, givenGameFolder } from './game/folder.mjs';
import { isCloseChoice } from './userdata.mjs';

/**
 * deps: { autostart: { get(), set(on) } | null (in the exe only), gameData: { check(), gameFolder() } | null }.
 * Returns { get(), change(patch) }.
 */
export function createSettings(ctx, { autostart = null, gameData = null } = {}) {
  /** What Settings shows; null where a setting doesn't apply (running from source). */
  async function get() {
    return {
      startWithWindows: autostart ? await autostart.get() : null,
      closeWindow: ctx.standalone ? ctx.user.appSettings.closeWindow : null,
      checkUpdates: ctx.user.appSettings.checkUpdates,
      // when a newer version was last looked for, and why that failed if it did
      ...ctx.appUpdate.settingsView(),
      // the game's folder given by hand ('' when none), and the one in use ('' when the game is not found)
      gameFolder: await givenGameFolder(ctx),
      gameFolderUsed: await gameData?.gameFolder() || '',
      // the folder the tracker keeps its files in (null where there is no choice: from source)
      storageFolder: host.options.storage?.folder || null,
    };
  }

  /**
   * Changes the settings `patch` names (others, and ones of the wrong kind, are left out). Resolves with { view } once
   * all are kept, or { status, error } with none of them kept.
   */
  async function change(patch) {
    const p = patch && typeof patch === 'object' ? patch : {};
    const on = (key) => typeof p[key] === 'boolean';
    // check everything first
    if (on('startWithWindows') && !autostart) return { status: 400, error: 'Only the RumbleTracker.exe version can start with Windows.' };
    if (p.closeWindow !== undefined) {
      if (!ctx.standalone) return { status: 400, error: 'Closing the window only matters in the RumbleTracker.exe version.' };
      if (!isCloseChoice(p.closeWindow)) return { status: 400, error: 'That is not a choice for closing the window.' };
    }
    let folder;
    if (p.gameFolder !== undefined) {
      try {
        folder = await checkGameFolder(p.gameFolder);
      } catch (e) {
        return { status: 400, error: e.message };
      }
    }
    // then keep it: Windows may still say no, and then nothing else changes
    const before = on('startWithWindows') ? !!(await autostart.get()) : null;
    if (on('startWithWindows') && !(await autostart.set(p.startWithWindows))) {
      return { status: 500, error: 'Windows did not accept the change.' };
    }
    try {
      if (p.closeWindow !== undefined) await ctx.user.setAppSetting('closeWindow', p.closeWindow);
      if (on('checkUpdates')) {
        await ctx.user.setAppSetting('checkUpdates', p.checkUpdates);
        ctx.appUpdate.check(); // (turned off, this forgets the version found)
      }
      if (folder !== undefined) {
        await keepGameFolder(ctx, folder);
        gameData?.check({ retry: true }); // the game there may be another version than the data's
      }
    } catch (e) {
      // (a file that could not be written: the entry in Windows goes back to what it was, as the rest did not change)
      if (before !== null) await autostart.set(before).catch(() => {});
      throw e;
    }
    return { view: await get() };
  }

  return { get, change };
}
