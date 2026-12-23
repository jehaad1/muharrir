import type { EngineServices } from "@muharrir/core";
import { createContext, useContext } from "react";

/**
 * Engine services (journal, agent, search, sorting) installed on every editor below. The `@muharrir/react` entry provides
 * them all; the lean and profile entries provide none, so small editors stay small — pass `services` to
 * `useCreateEditor` / wrap the tree in this provider to opt in.
 */
export const ServicesContext: React.Context<EngineServices | null> =
  createContext<EngineServices | null>(null);

/** The services provided by an ancestor (`null` outside any). */
export function useServices(): EngineServices | null {
  return useContext(ServicesContext);
}
