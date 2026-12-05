import { queryOptions } from "@tanstack/react-query";
import createClient from "openapi-fetch";
import type { components, paths } from "./schema";

export type Me = components["schemas"]["Me"];

export const api = createClient<paths>();

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: async (): Promise<Me | null> => {
    const { data, response } = await api.GET("/api/me");
    if (response.status === 401) return null;
    if (!data) throw new Error(`GET /api/me failed with ${response.status}`);
    return data;
  },
});
