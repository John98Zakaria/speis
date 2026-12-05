import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import type { Household, Language, ShoppingItem, StockItem } from "../ui/model";
import { todayIso } from "../ui/model";
import type { NewFood, SpeisData } from "./speis";
import { applyStock, type StockCommand } from "./stock";

export const DataContext = createContext<SpeisData | null>(null);

export function useData(): SpeisData {
  const data = useContext(DataContext);
  if (!data) throw new Error("useData needs a DataContext provider");
  return data;
}

/** A UUID that also works outside a secure context, where `crypto.randomUUID` is missing. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const keys = {
  me: ["me"] as const,
  household: (h: string) => ["household", h] as const,
  stock: (h: string) => ["stock", h] as const,
  foods: (h: string) => ["foods", h] as const,
  history: (h: string, foodId: string) => ["history", h, foodId] as const,
  shopping: (h: string) => ["shopping", h] as const,
  invite: (h: string) => ["invite", h] as const,
};

export const meQuery = (data: SpeisData) =>
  queryOptions({ queryKey: keys.me, queryFn: () => data.me() });

export const householdQuery = (data: SpeisData, householdId: string) =>
  queryOptions({
    queryKey: keys.household(householdId),
    queryFn: () => data.household(householdId),
  });

export function useMe() {
  return useQuery(meQuery(useData()));
}

export function useHousehold(householdId: string) {
  return useQuery(householdQuery(useData(), householdId));
}

export function useStock(householdId: string) {
  const data = useData();
  return useQuery({ queryKey: keys.stock(householdId), queryFn: () => data.stock(householdId) });
}

export function useFoods(householdId: string) {
  const data = useData();
  return useQuery({
    queryKey: keys.foods(householdId),
    queryFn: () => data.foods(householdId),
    staleTime: 60_000,
  });
}

export function useHistory(householdId: string, foodId: string) {
  const data = useData();
  return useQuery({
    queryKey: keys.history(householdId, foodId),
    queryFn: () => data.history(householdId, foodId),
  });
}

export function useShopping(householdId: string) {
  const data = useData();
  return useQuery({
    queryKey: keys.shopping(householdId),
    queryFn: () => data.shopping(householdId),
  });
}

export function useInvite(householdId: string) {
  const data = useData();
  return useQuery({
    queryKey: keys.invite(householdId),
    queryFn: () => data.invite(householdId),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** Sends a stock command and shows its effect at once. The server state replaces it afterwards. */
export function useStockCommand(householdId: string) {
  const data = useData();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (command: StockCommand) => data.send(householdId, command),
    onMutate: async (command) => {
      await queryClient.cancelQueries({ queryKey: keys.stock(householdId) });
      const stock = queryClient.getQueryData<StockItem[]>(keys.stock(householdId));
      const shopping = queryClient.getQueryData<ShoppingItem[]>(keys.shopping(householdId));
      const by =
        queryClient
          .getQueryData<Household>(keys.household(householdId))
          ?.members.find((member) => member.isYou) ?? null;
      if (stock) {
        queryClient.setQueryData(
          keys.stock(householdId),
          applyStock(stock, command, { today: todayIso(), by }),
        );
      }
      if (shopping && command.type === "add" && command.shoppingItemId) {
        queryClient.setQueryData(
          keys.shopping(householdId),
          shopping.filter((item) => item.id !== command.shoppingItemId),
        );
      }
      return { stock, shopping };
    },
    onError: (_error, _command, context) => {
      if (context?.stock) queryClient.setQueryData(keys.stock(householdId), context.stock);
      if (context?.shopping) queryClient.setQueryData(keys.shopping(householdId), context.shopping);
    },
    onSettled: () =>
      Promise.all(
        [
          keys.stock(householdId),
          keys.shopping(householdId),
          keys.household(householdId),
          keys.foods(householdId),
          ["history", householdId],
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
  });
}

export function useCreateFood(householdId: string) {
  const data = useData();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (food: NewFood) => data.createFood(householdId, food),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.foods(householdId) }),
  });
}

export function useShoppingCommands(householdId: string) {
  const data = useData();
  const queryClient = useQueryClient();
  const key = keys.shopping(householdId);
  const optimistic = async (change: (items: ShoppingItem[]) => ShoppingItem[]) => {
    await queryClient.cancelQueries({ queryKey: key });
    const previous = queryClient.getQueryData<ShoppingItem[]>(key);
    if (previous) queryClient.setQueryData(key, change(previous));
    return { previous };
  };
  const rollback = (_e: unknown, _v: unknown, context?: { previous?: ShoppingItem[] }) => {
    if (context?.previous) queryClient.setQueryData(key, context.previous);
  };
  const settle = () => queryClient.invalidateQueries({ queryKey: key });

  const add = useMutation({
    mutationFn: (item: { id: string; name: string }) => data.addShoppingItem(householdId, item),
    onMutate: (item) =>
      optimistic((items) => [
        ...items,
        {
          id: item.id,
          name: item.name,
          foodId: null,
          units: 1,
          source: "manual",
          addedBy: null,
          checked: false,
        },
      ]),
    onError: rollback,
    onSettled: settle,
  });
  const check = useMutation({
    mutationFn: ({ id, checked }: { id: string; checked: boolean }) =>
      data.setShoppingChecked(householdId, id, checked),
    onMutate: ({ id, checked }) =>
      optimistic((items) => items.map((item) => (item.id === id ? { ...item, checked } : item))),
    onError: rollback,
    onSettled: settle,
  });
  return { add, check };
}

export function useSetLanguage() {
  const data = useData();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (language: Language) => data.setLanguage(language),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.me }),
  });
}
