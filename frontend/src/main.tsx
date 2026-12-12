import "./index.css";
import "./i18n";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { persistQueryClient } from "@tanstack/react-query-persist-client";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { del, get, set } from "idb-keyval";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createApiData } from "./data/api";
import { type Speis, SpeisContext } from "./data/queries";
import { createSync } from "./data/sync";
import { listenForInstall } from "./pwa/install";
import { keepUpdated } from "./pwa/update";
import { routeTree } from "./routeTree.gen";

listenForInstall();
keepUpdated();

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, gcTime: WEEK_MS, refetchOnWindowFocus: true } },
});
const data = createApiData();
const speis: Speis = { data, sync: createSync(data, queryClient) };
const router = createRouter({
  routeTree,
  context: { queryClient, speis },
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

async function main() {
  const root = document.getElementById("root");
  if (!root) throw new Error("index.html has no #root element");
  const [, restored] = persistQueryClient({
    queryClient,
    persister: createAsyncStoragePersister({
      storage: { getItem: get, setItem: set, removeItem: del },
      key: "speis.cache",
      throttleTime: 100,
    }),
    maxAge: WEEK_MS,
    buster: "2",
    dehydrateOptions: {
      shouldDehydrateQuery: (query) =>
        query.state.status === "success" &&
        query.state.data != null &&
        query.queryKey[0] !== "invite",
    },
  });
  await Promise.all([restored.catch(() => undefined), speis.sync.load()]);
  speis.sync.start();

  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <SpeisContext.Provider value={speis}>
          <RouterProvider router={router} />
        </SpeisContext.Provider>
      </QueryClientProvider>
    </StrictMode>,
  );
}

void main();
