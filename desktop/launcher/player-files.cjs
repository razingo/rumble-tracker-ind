// The files the tracker keeps in its data folder of what the player entered and the history the save can't give back,
// one row each, and how a backup of them is built. The launcher (folder.cjs: the backup kept when it takes over a
// folder, or on uninstall) and the server (userdata.mjs, backup.mjs, changes.mjs) both read this. docs/DATA-FORMAT.md
// says what each file holds and why it is or isn't the player's.
//
// A row: `prop`, the name the server keeps it under; `file`, its name in the data folder; `key`, its name in a backup
// (null: not in backups); `player`, whether it tells of the player and their accounts, the same wherever the tracker
// runs (the others belong to this install); `tracked`, whether changes to it are noted (changes.mjs); `label`, what a
// restore calls it.
const FILES = [
  { prop: 'names', file: 'names.json', key: 'names', player: true, tracked: true, label: 'names' },
  { prop: 'talents', file: 'talents.json', key: 'talents', player: true, tracked: true, label: 'talents' },
  { prop: 'army', file: 'army.json', key: 'army', player: true, tracked: true, label: 'army slots' },
  { prop: 'armies', file: 'armies.json', key: 'armies', player: true, tracked: true, label: 'saved armies' },
  { prop: 'drafts', file: 'drafts.json', key: 'drafts', player: false, tracked: false, label: 'the army being edited' },
  { prop: 'gridHistory', file: 'grid_history.json', key: 'grid_history', player: true, tracked: false, label: 'G.R.I.D. history' },
  { prop: 'pvpHistory', file: 'pvp_history.json', key: 'pvp_history', player: true, tracked: false, label: 'PvP history' },
  { prop: 'notifySettings', file: 'notifications.json', key: 'notifications', player: false, tracked: false,
    label: 'notification settings' },
  { prop: 'plans', file: 'plans.json', key: 'plans', player: true, tracked: true, label: 'reward goals' },
  { prop: 'progress', file: 'progress.json', key: 'progress', player: true, tracked: false, label: 'progress history' },
  { prop: 'appSettings', file: 'settings.json', key: 'settings', player: false, tracked: false,
    label: 'the close-window and new-version settings' },
  { prop: 'sentLog', file: 'notified.json', key: null, player: false, tracked: false, label: 'notifications sent' },
];

// A backup is one JSON file of this format, with every file that has a backup key under it.
const BACKUP_FORMAT = 'rumble-tracker-backup';

/** The version a note or a backup names (server/migrations.mjs): a whole number from 1, else 1. */
const schemaOf = (v) => (Number.isInteger(v) && v >= 1 ? v : 1);

/**
 * A backup of `files` (backup key to contents). `schema` is the version of what the files hold; `version` is that of
 * the backup file itself.
 */
const buildBackup = (files, now, schema) => ({ format: BACKUP_FORMAT, version: 1, schema: schemaOf(schema),
  created: now.toISOString(), data: files });

module.exports = { FILES, BACKUP_FORMAT, schemaOf, buildBackup };
