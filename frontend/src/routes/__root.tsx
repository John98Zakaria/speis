import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import type { Speis } from "../data/queries";
import { ToastProvider } from "../ui/toast";
import { UpdateBanner } from "../ui/UpdateBanner";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient; speis: Speis }>()({
  component: () => (
    <ToastProvider>
      <UpdateBanner />
      <Outlet />
    </ToastProvider>
  ),
});
