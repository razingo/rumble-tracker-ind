// An account as the tracker shows it, for the page (state.mjs) and the notifications (notifications/runner.mjs) alike:
// the name the player gave it, apart from the short form of its ID shown when there is none, and every mini it owns,
// with the minis every player owns (which the save doesn't list) among them.
import { accountLabel, unitSlug } from './userdata.mjs';

/** The name the player gave an account ('' when none). */
export const accountName = (ctx, id) => ctx.user.names.accounts[id] || '';

/**
 * Account `id` (one ctx.accounts holds): { id, name, label, units, currencies, shop, pvp, activeEvents }. A unit has
 * its slug and name (null for a mini the game data doesn't have yet); one every player owns has `synthetic: true` and
 * no levels. An account whose save was not read yet has no units or currencies.
 */
export function accountView(ctx, id) {
  const acc = ctx.accounts.get(id);
  const { minis, rules } = ctx.tables;
  const nameOf = new Map(minis.map((m) => [m.slug, m.name]));
  const saved = (acc?.snapshot?.units || []).map((x) => {
    const slug = unitSlug(ctx, x.id);
    return { ...x, slug, name: nameOf.get(slug) ?? null };
  });
  const always = acc?.snapshot ? minis.filter((m) => m.alwaysOwned && !saved.some((u) => u.slug === m.slug))
    .map((m) => ({ id: `always-${m.slug}`, slug: m.slug, name: m.name, synthetic: true, level: 0, xp: 0, xpNeeded: 0,
      xpLevel: rules?.maxXpLevel ?? 0, bonus: 0, talents: 0, rarity: 0, stars: 0 })) : [];
  return {
    id, name: accountName(ctx, id), label: accountLabel(ctx, id),
    units: [...saved, ...always],
    currencies: acc?.snapshot?.currencies || [],
    shop: acc?.shop || null, pvp: acc?.pvp || null, activeEvents: acc?.activeEvents || [],
  };
}
