// Opening the server's port. In RumbleTracker.exe the launcher picked a free port a moment before, but another program
// (or a second copy of the exe started at the same time) may take it first: the launcher then looks over its ports
// again (server/host.mjs, portTaken) and gives the next free one, or takes over itself (it shows the tracker that now
// runs, or says no port is free).
import { host } from './host.mjs';

const TRIES = 3; // times a taken port is handed to the launcher

/**
 * Opens `server` on ctx.port, on 127.0.0.1. Resolves to true once it listens, or to false when the launcher took over
 * (this process then ends from there). Rejects with the listen error when there is no launcher to ask, the error is
 * not a taken port, or the port was looked for again TRIES times. ctx.port is the port it listens on.
 */
export async function listen(server, ctx, { portTaken = (port) => host.portTaken(port) } = {}) {
  for (let tried = 0; ; tried++) {
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(ctx.port, '127.0.0.1', () => {
          server.off('error', reject);
          resolve();
        });
      });
      return true;
    } catch (e) {
      if (e.code !== 'EADDRINUSE' || !host.attached || tried >= TRIES) throw e;
      const next = await portTaken(ctx.port);
      if (!next) return false;
      ctx.port = next;
    }
  }
}
