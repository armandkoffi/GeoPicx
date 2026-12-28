import "fake-indexeddb/auto";

// Le strict nécessaire pour charger les modules prévus pour le navigateur.
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
  window: globalThis,
  matchMedia: () => ({ matches: false, addEventListener: () => {} }),
});
