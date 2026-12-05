import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import type { SpeisData } from "../data/speis";
import { ToastProvider } from "../ui/toast";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient; data: SpeisData }>()({
  component: () => (
    <ToastProvider>
      <Outlet />
    </ToastProvider>
  ),
});
