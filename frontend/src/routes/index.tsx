import { createFileRoute, redirect } from "@tanstack/react-router";
import { lastHousehold } from "../data/device";
import { meQuery } from "../data/queries";

export const Route = createFileRoute("/")({
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery(context.speis.data));
    if (!me) throw redirect({ to: "/login" });
    const last = lastHousehold();
    const householdId =
      me.households.some((h) => h.id === last) && last ? last : me.mainHouseholdId;
    throw redirect({ to: "/h/$householdId", params: { householdId } });
  },
});
