import { createFileRoute, redirect } from "@tanstack/react-router";
import { lastHousehold, welcomeStep } from "../data/device";
import { meQuery } from "../data/queries";
import type { Me } from "../ui/model";
import { Landing } from "../welcome/Landing";

export const Route = createFileRoute("/")({
  beforeLoad: async ({ context }) => {
    let me: Me | null = null;
    try {
      me = await context.queryClient.ensureQueryData(meQuery(context.speis.data));
    } catch {
      return;
    }
    if (!me) return;
    const step = welcomeStep(me);
    if (step) throw redirect({ to: "/welcome", search: { step } });
    const last = lastHousehold();
    const householdId =
      me.households.some((h) => h.id === last) && last ? last : me.mainHouseholdId;
    throw redirect({ to: "/h/$householdId", params: { householdId } });
  },
  component: Landing,
});
