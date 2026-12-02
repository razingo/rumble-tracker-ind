// The files the tracker keeps in its data folder of what the player entered and the history the save can't give back,
// one row each, and how a backup of them is built. The launcher (folder.cjs: the backup kept when it takes over a
// folder, or on uninstall) and the server (userdata.mjs, backup.mjs) both read this. docs/DATA-FORMAT.md
// says what each file holds and why it is or isn't the player's.
//
// A row: `prop`, the name the server keeps it under; `file`, its name in the data folder; `key`, its name in a backup
// (null: not in backups); `label`, what a restore calls it.
const FILES = [
  { prop: 'names', file: 'names.json', key: 'names', label: 'names' },
  { prop: 'talents', file: 'talents.json', key: 'talents', label: 'talents' },
  { prop: 'army', file: 'army.json', key: 'army', label: 'army slots' },
  { prop: 'armies', file: 'armies.json', key: 'armies', label: 'saved armies' },
  { prop: 'drafts', file: 'drafts.json', key: 'drafts', label: 'the army being edited' },
  { prop: 'gridHistory', file: 'grid_history.json', key: 'grid_history', label: 'G.R.I.D. history' },
  { prop: 'pvpHistory', file: 'pvp_history.json', key: 'pvp_history', label: 'PvP history' },
  { prop: 'notifySettings', file: 'notifications.json', key: 'notifications', label: 'notification settings' },
  { prop: 'plans', file: 'plans.json', key: 'plans', label: 'reward goals' },
  { prop: 'progress', file: 'progress.json', key: 'progress', label: 'progress history' },
  { prop: 'appSettings', file: 'settings.json', key: 'settings',
    label: 'the close-window and new-version settings' },
  { prop: 'sentLog', file: 'notified.json', key: null, label: 'notifications sent' },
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
