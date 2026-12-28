// The environment variables that only tests and source runs set: the launcher removes them from its own environment, so
// they never reach the tracker's server or what it starts from outside. Also the one that marks a time zone the tracker
// set itself, which the window is started without (a part of the launcher that the tests load by itself).
'use strict';

/**
 * The variables that only the tests of the window scripts set (RT_...), the one that turns the server's contact with
 * the PC off (RT_NO_SYSTEM), and those that point the server at another data folder, repository, Python or game folder
 * (for source runs).
 */
const TEST_SWITCHES = ['RT_CHECK', 'RT_AREA', 'RT_ARCH', 'RT_THROW', 'RT_VERSION', 'RT_SHOT', 'RT_NEW', 'RT_FILES_ONLY',
  'RT_PYTHON', 'RT_HELPERS', 'RT_CACHE', 'RT_NO_SYSTEM', 'RUMBLE_DATA_DIR', 'RUMBLE_ISSUES_REPO', 'RUMBLE_PYTHON',
  'RUMBLE_GAME_DIR'];

/** Takes the test switches out of `env` (the process's own, in the launcher). */
function clearTestSwitches(env) {
  for (const name of TEST_SWITCHES) delete env[name];
  return env;
}

/** Says that TZ is a time zone the tracker took over from the PC while it ran, and which (server/zone.mjs). */
const OWN_ZONE = 'RT_ZONE';
/** `env` without such a zone, for the window: it follows the PC's by itself, and would keep to one it is given. */
function withoutOwnZone(env) {
  const { TZ, [OWN_ZONE]: own, ...rest } = env;
  return TZ !== undefined && TZ !== own ? { TZ, ...rest } : rest;
}

module.exports = { TEST_SWITCHES, clearTestSwitches, OWN_ZONE, withoutOwnZone };
