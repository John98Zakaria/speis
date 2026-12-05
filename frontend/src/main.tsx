import "./index.css";
import "./i18n";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryData } from "./data/memory";
import { DataContext } from "./data/queries";
import { routeTree } from "./routeTree.gen";

const data = createMemoryData();
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, refetchOnWindowFocus: true } },
});
const router = createRouter({
  routeTree,
  context: { queryClient, data },
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <DataContext.Provider value={data}>
        <RouterProvider router={router} />
      </DataContext.Provider>
    </QueryClientProvider>
  </StrictMode>,
);
