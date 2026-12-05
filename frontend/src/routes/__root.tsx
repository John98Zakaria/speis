import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 bg-yellow-50 p-6 text-stone-900">
      <Outlet />
    </main>
  ),
});
