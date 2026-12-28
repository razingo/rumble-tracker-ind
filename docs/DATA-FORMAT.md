# The tracker's data files

What the tracker keeps in its `data` folder, file by file. This is for people who work on the tracker (or on anything
else that reads its data); for where the folder is and what else is in it, see
[How the tracker works](HOW-IT-WORKS.md#files-and-folders).

All files are JSON, UTF-8, written whole through a temporary file. Account IDs and unit IDs are the game's own: 32
lowercase hex characters. Times are ISO 8601 in UTC (`2026-11-28T03:39:32.000Z`) unless a field says otherwise. Minis
are named by their slug from the game data (`kobold-miner`).

## The data version

`schema.json` holds `{ "schema": 2 }`: one version number for all the files below together. A folder without the file
holds version 1, which is what every tracker before 0.6.10 wrote. Backups carry the same number as `schema`.

At start the tracker compares the number with the one it knows (`SCHEMA` in `server/migrations.mjs`):

- **Older data** is brought up to date by the steps in `server/migrations.mjs`, in order. If a step changed anything,
  the data as it was is first written to `backups\rumble-tracker-backup-before-data-v<new version>.json`, a normal
  backup file that *Backup → Import backup…* reads.
- **Newer data** (the folder was used by a newer tracker) is used as it is, and a line in *Report a problem* says so.
  A new version may add to the files and must not change the meaning of what is already there, so that this stays
  safe.

A restored backup goes through the same steps, from the version it names.

What an entry may hold (a saved army's six minis, the length of a name, a talent from 0 to 2) is said in one place,
`server/rules.mjs`, and asked whichever way the entry comes in: saved from the page, restored from a backup, imported
from an Armory file, or read from a file at start. An entry that is not as the rules keep it is put right where
something can be kept of it: text is cut to its length, a list is made the size it has to be, a talent that is not 0 to
2 or a mini that is no mini's key is left out of the army that names it. An entry nothing can be kept of is left out
whole, and *Report a problem* says so: an account's talents or army slots that are not a list, a reward goal without a
cost that is a whole number above 0, an entry of an account's list that is not a record, and a history entry that is
not as the tracker writes it. A part of an entry the rules don't know (a newer tracker added it) is left as it is on a
restore and at start. An army may name any mini by its key, whether this PC's game data lists the mini or not, whichever way the
army comes in: a backup or an Armory file may be from a PC whose game has a newer patch. Only a name that is no
mini's key at all is left out, and an Armory import says how many it left out.

To change what a file holds: raise `SCHEMA`, add a step, and describe the change here. A step has to leave alone data
that already has the change.

The versions so far:

| Version | Tracker | What changed |
|---|---|---|
| 1 | up to 0.6.10 | The files as described here, without what later versions added |
| 2 | 0.6.11 | PvP readings and G.R.I.D.s have an `id` |

## Limits

Every limit the tracker keeps, with its name in the code. A test holds this table equal to the code, so the numbers
here are the real ones. Text is counted in characters as a reader counts them (an emoji is one), without the hidden
characters that turn text around, and is trimmed.

| What | Limit | In the code |
|---|---|---|
| An account's name | 40 characters | `LIMITS.accountName` |
| A saved army's name (an empty one becomes `Army`) | 40 characters | `LIMITS.armyName` |
| An army's description | 1000 characters | `LIMITS.description` |
| A tag (spaces in it become one) | 30 characters | `LIMITS.tag` |
| Tags on an army (a tag that differs only in capitals is a duplicate and is ignored) | 20 | `LIMITS.tagsPerArmy` |
| Saved armies per account | 50 | `LIMITS.savedArmies` |
| A reward goal's label | 120 characters | `LIMITS.goalLabel` |
| Rewards picked for one goal | 50 | `LIMITS.goalPicks` |
| Minis in an army, besides its leader | 6 | `RULE_LIMITS.armyMinis` |
| A saved army's ID | 40 characters | `RULE_LIMITS.armyId` |
| An army slot's type | 40 characters | `RULE_LIMITS.slotType` |
| Army slots of one leader | 20 | `RULE_LIMITS.maxSlots` |
| An army slot's tier (0 up to this) | 20 | `RULE_LIMITS.maxTier` |
| Progress samples per account | 400 days | `HISTORY_LIMITS.progressDays` |
| G.R.I.D.s per account | 400 | `HISTORY_LIMITS.grids` |
| PvP readings per account and season | 2000 | `HISTORY_LIMITS.pvpPerSeason` |

A mini's key is up to 60 characters of small letters, digits and hyphens, starting with a letter or a digit (`isSlug`).
A talent is 0, 1 or 2. An account ID or a unit ID is 32 lowercase hex characters.

## IDs

What the game made has the game's ID (accounts, units, events, seasons). What the tracker makes has an ID of its own:
a random UUID from `newId()` in `web/scripts/lib/ids.js`, so that two trackers never make the same one. Saved armies,
PvP readings and G.R.I.D.s have one, as `id`. Armies saved before 0.6.11 keep the shorter IDs they got then (`a`
or `i` and a time), which stay valid: an ID is any text of up to 40 characters, and nothing reads a meaning into it.

## The files

Every file below is in backups except `notified.json`. `server/userdata.mjs` reads and writes them, and nothing else
in the tracker changes what they hold.

| File | What it holds |
|---|---|
| `names.json` | `{ accounts: { accountId: name }, units: { unitId: slug } }`. The names the player gave their accounts, and the mini a unit ID stands for where the game data does not say |
| `talents.json` | `{ accountId: { unitId: [talent index] } }`. The talents the player ticked as owned, each 0 to 2, sorted |
| `army.json` | `{ accountId: { unitId: [slot] } }`, a slot being `{ type, tier, boost? }`, up to 20 of them. A leader's army slots |
| `armies.json` | `{ accountId: [army] }`. The saved armies (the Armory), in the order the player sees them |
| `plans.json` | `{ accountId: { eventId: { cost, label, picks, set } } }`. Reward goals; `picks` are the rewards picked (their places in the tree, `"row-col"`, at most 50; a goal from before 0.6.35 has none) and `set` is when the goal was set. A goal is for the run of its event it was set in, and the tracker drops it when that run ends or the event is gone from the game data. `cost` is what the goal cost when it was set: the page and the notification count the picks again with the game data they have now, and use `cost` only when a goal has no `picks` or the event has no rewards in the data |
| `pvp_history.json` | `{ accountId: [reading] }`, oldest first, at most 2000 per account and season (before 0.6.37: 2000 per account) |
| `grid_history.json` | `{ accountId: [grid] }`, oldest first, at most 400 per account |
| `progress.json` | `{ accountId: { first: sample, days: [sample] } }`, at most 400 days per account |
| `drafts.json` | `{ accountId: army }`. The army being edited on the Army tab, with `updated` |
| `settings.json` | `{ closeWindow: "ask" \| "tray" \| "quit", checkUpdates: boolean }` |
| `notifications.json` | `{ enabled, account, types: { typeId: { on, whenPlaying, hoursBefore? } }, quiet: { on, from, to } }` |
| `notified.json` | `{ sent: { key: time }, log: [...], pending: [...] }`. Which notifications were already sent. A `log` entry is `{ t, type, title, body, delivered }`, and has `expired: true` when it waited past the end of what it told of and was not sent, or `gaveUp: true` when Windows refused it three times |

### A saved army

```json
{
  "id": "6f1c2a0e-8f0b-4c58-9a59-3f6f7b1f5d11",
  "name": "Rend air",
  "leader": "rend-blackhand",
  "minis": ["drake", "harpies", null, null, null, null],
  "talents": { "drake": 1 },
  "description": "",
  "tags": ["pvp"]
}
```

`minis` always has six places, `null` for an empty one; a mini is in an army once, so a second copy of it, or of the
leader, is an empty place. A blank name becomes `Army`. `talents` names the talent (0 to 2) chosen for a mini of this
army. An exported Armory file holds the same armies without their `id`, in `{ format: "rumble-tracker-armory", version: 1,
exported, armies }`. An import of a file with a `version` above 1 is refused, as it is from a newer tracker; an army in
it with no leader is skipped.

### A PvP reading

The save has no match history, so the tracker logs each change of honor or Victory Points it sees and works out the
matches from it (`server/game/pvp.mjs`).

```json
{ "id": "0b9d6c1e-4f3a-4b7e-8a53-2f1d9f0c7a44", "t": "2026-11-20T18:02:11.000Z", "season": "…", "honor": 5120,
  "vp": 960, "dh": 25, "dv": 160, "wins": 1, "losses": 0, "estimated": false, "honorOnly": false }
```

- The first reading of a season has `start: true` and no matches.
- `estimated`: more than one mix of wins and losses fits the change, and honor picked one.
- `unexplained: true`: no mix fits. The player can then set `manual` to `"win"` or `"loss"`, which sets `wins` and
  `losses` too, and `manualAt` to when they did.

### A G.R.I.D.

`{ id, seen, refresh, items }`: when the tracker first saw it, the refresh time the game gives it, and its unbought
offers, each `{ mini: unitId, rarity }` or `{ xpBoost }`.

### A progress sample

`{ day, t, cur: { currencyId: [balance, lifetime] }, lv, xp, stars, rar: [count per rarity], n }`. `day` is the
player's local day (`2026-11-20`) and `t` a time in milliseconds. After a move to a time zone further west, `day` stays
the last sample's until the local day has caught up with it. `first` is the first sample ever taken; `days` has the
latest sample of each day.

## The game's event table

Events and rotations come from the game data (`gamedata`), not from these files. An event has a `schedule` of one of three
kinds: `once` (a `start` and an `end`), `nthWeekday` (the `nth` `weekday` of each month, at `hourUtc`) or `dayOfMonth`
(a `day` from 1 to 31, at `hourUtc`). An event with no schedule, a kind the tracker does not know, a `once` that ends
before it starts (or when it starts), or a day outside 1 to 31, and a rotation with an empty list, are skipped: the rest
of the table is used, and one line in *Report a problem* names what was left out.

## What is not in these files

- `state\<accountId>.json`: the last read of an account's save (`snapshot`), the changes seen between reads
  (`events`) and what the shop and PvP looked like. The next read rebuilds it, so it is not in backups.
  Its `snapshot` (the units and currencies) is the player's collection, which is the player's data too: the save
  is where it comes from, so no file of its own keeps it.
- `config.json`: the game's folder, if the player gave one.
- `schema.json`: see above. (`device.json` and `changes.json`, which versions up to 0.7.6 wrote, are no longer used; the
  tracker deletes them at start.)
- `tracker.lock`: `{ pid, port }` of the tracker running on this folder, there only while it runs.
- `backups`, `gamedata`, `gamedata-build`, `update`, the logs: see
  [How the tracker works](HOW-IT-WORKS.md#files-and-folders).

The page keeps a few choices of its own in the window's local storage (the tab and account last shown, filters and
sorting, and the views `calendarView`: the day shown, the open reward tree, the picks and the account, and
`armoryView`: the search and the tags). They belong to the window, not to the player's data, and are not in backups.
What a key holds that does not fit (an old value, or one from another version) is left out when it is read.
