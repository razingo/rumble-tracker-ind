// IDs for what the tracker makes itself (saved armies and history entries). They are random, so two of them
// are never the same.
export const newId = () => globalThis.crypto.randomUUID();
