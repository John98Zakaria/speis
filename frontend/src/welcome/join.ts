import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { keys, useData, useUpdateMe } from "../data/queries";
import type { Me } from "../ui/model";

/**
 * After someone new joins a household: it becomes their main household, and the empty one that came
 * with their account goes away. Returns false for someone who was already onboarded.
 */
export function useSettleNewcomer() {
  const data = useData();
  const queryClient = useQueryClient();
  const updateMe = useUpdateMe();
  return useCallback(
    async (joinedId: string): Promise<boolean> => {
      const me = queryClient.getQueryData<Me | null>(keys.me);
      if (!me || me.onboarded) return false;
      const own = me.households.find((h) => h.id === me.mainHouseholdId);
      await data.setMainHousehold(joinedId);
      if (own && own.id !== joinedId && own.members === 1) {
        await data.removeMember(own.id, me.id);
        queryClient.removeQueries({ queryKey: keys.household(own.id) });
      }
      await updateMe({ onboarded: true });
      return true;
    },
    [data, queryClient, updateMe],
  );
}
