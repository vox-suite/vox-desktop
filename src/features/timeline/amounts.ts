export type Amount = {
  direction: "credit" | "debit";
  currency: string;
  amount_minor: string;
};

type AmountApi = {
  amounts(ids: string[]): Promise<Record<string, Amount>>;
  transaction(id: string): Promise<Amount>;
};

// One queue per mounted matrix. Never cache private amounts across renders
// or add them to the persisted timeline.
export function createAmountLoader(api: AmountApi) {
  type Listener = (amount: Amount) => void;
  let queue = new Map<string, Set<Listener>>();
  let scheduled = false;
  let legacy = false;

  async function fetch(ids: string[], batch: typeof queue) {
    function deliver(id: string, value: Amount) {
      const { direction, currency, amount_minor } = value;
      batch
        .get(id)
        ?.forEach((listener) =>
          listener({ direction, currency, amount_minor }),
        );
    }
    if (!legacy) {
      try {
        const result = await api.amounts(ids);
        for (const id of ids)
          if (Object.hasOwn(result, id)) deliver(id, result[id]);
        return;
      } catch (error) {
        // Older Core releases lack this route. Never fan out on auth failures,
        // missing individual events, timeouts or server errors.
        if (!/failed: (404|405)\b/.test(String(error))) return;
        legacy = true;
      }
    }
    for (let i = 0; i < ids.length; i += 4) {
      await Promise.all(
        ids.slice(i, i + 4).map(async (id) => {
          if (!batch.get(id)?.size) return;
          try {
            deliver(id, await api.transaction(id));
          } catch {
            /* Retry in the inspector. */
          }
        }),
      );
    }
  }

  function flush() {
    scheduled = false;
    const batch = queue;
    queue = new Map();
    const ids = [...batch.keys()];
    for (let i = 0; i < ids.length; i += 50)
      void fetch(ids.slice(i, i + 50), batch);
  }

  return (id: string, listener: Listener) => {
    const batch = queue;
    const listeners = batch.get(id) ?? new Set<Listener>();
    batch.set(id, listeners);
    listeners.add(listener);
    if (!scheduled) {
      scheduled = true;
      setTimeout(flush, 0);
    }
    return () => {
      listeners.delete(listener);
      if (!listeners.size) batch.delete(id);
    };
  };
}
