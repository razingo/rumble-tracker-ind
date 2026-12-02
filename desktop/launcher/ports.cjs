// The ports the tracker may use: a part of the launcher (desktop/launcher.cjs) that the tests load by itself.
'use strict';

/** A port from text: a whole number from 1 to 65535, else null (the text is ignored). */
const portOf = (text) => {
  const s = String(text ?? '').trim();
  return /^\d{1,5}$/.test(s) && Number(s) >= 1 && Number(s) <= 65535 ? Number(s) : null;
};

/**
 * The ports to try, in order, from the environment `env`: RUMBLE_PORT forces that one port; else 20 ports from
 * RUMBLE_FIRST_PORT (8765 when it is not a port). The common name PORT is not read.
 */
function portsFrom(env, count = 20) {
  const forced = portOf(env.RUMBLE_PORT);
  if (forced) return [forced];
  const first = portOf(env.RUMBLE_FIRST_PORT) || 8765;
  return Array.from({ length: count }, (_, i) => first + i).filter((p) => p <= 65535);
}

module.exports = { portOf, portsFrom };
