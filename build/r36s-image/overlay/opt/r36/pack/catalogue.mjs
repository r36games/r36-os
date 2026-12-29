// Checked-against: launcher.mjs. 29 Dec 2026. A launcher from before this version starts this part and closes it again; it has nothing to do any more.
export const makeCatalogue = () => ({state: async () => ({games: []}), job: () => ({phase: 'idle'}), serve: () => ({close() {}})});
