import { hydrateDusk } from "@shadow-js/dusk/client";
import App from "./app.tsx";
import { preloadRoutes, routeTree } from "./routeTree.gen.ts";

// Not awaited: the entry shares code with the route chunks, and a module that waits at the top level for a route that
// imports it never finishes. Dusk 1.3.0's generated entry does wait.
void hydrateDusk({ routes: routeTree, App, preload: preloadRoutes });
