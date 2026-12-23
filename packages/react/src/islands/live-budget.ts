/** What the budget needs to know about one live (mounted) island. */
export interface LiveIsland {
  /** Saves everything and returns the island to its static rendering. Resolves when it is safe to drop the editor. */
  readonly evict: () => Promise<void>;
  /** Never evict while true: focused, a failed save is pending, or the island is on screen. */
  readonly busy: () => boolean;
}

/** Per-editor registry of live nested editors. */
export interface LiveBudget {
  /** Adds a live island and enforces the budget; returns the unregister function. */
  readonly register: (id: string, island: LiveIsland) => () => void;
  /** Marks an island as just used (focus, pointer, enter). */
  readonly touch: (id: string) => void;
  /** Number of live islands. */
  readonly size: () => number;
}

/**
 * Least-recently-used limit on how many nested editors stay mounted at once (EC-NST-15). Over the budget the oldest
 * island that is not `busy` is flushed and handed back to its static rendering; busy ones are skipped, so the count may
 * exceed `max` while everything is in use, and never loses text.
 *
 * @example
 * const budget = createLiveBudget(24);
 * const off = budget.register(id, { evict, busy });
 * @since 1.0.0
 */
export function createLiveBudget(max: number): LiveBudget {
  const live = new Map<string, LiveIsland>(); // insertion order = recency (oldest first)
  const evicting = new Set<string>();

  const enforce = (): void => {
    if (!Number.isFinite(max) || max < 1) return;
    for (const [id, island] of live) {
      if (live.size - evicting.size <= max) return;
      if (evicting.has(id) || island.busy()) continue;
      evicting.add(id);
      // The island unregisters itself when it unmounts; a failed flush keeps it live (nothing is lost).
      island.evict().then(
        () => void evicting.delete(id),
        () => void evicting.delete(id),
      );
    }
  };

  return {
    register(id, island) {
      live.delete(id);
      live.set(id, island);
      enforce();
      return () => {
        if (live.get(id) === island) live.delete(id);
        evicting.delete(id);
      };
    },
    touch(id) {
      const island = live.get(id);
      if (!island) return;
      live.delete(id);
      live.set(id, island);
    },
    size: () => live.size,
  };
}
