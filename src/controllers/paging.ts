import { z } from "zod";

/** The query of every list: ?page=2&limit=10 */
export const pageFields = (defaultLimit: number) => ({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(defaultLimit),
});

export const skipTo = (page: number, limit: number) => (page - 1) * limit;

export const pageInfo = (total: number, page: number, limit: number) => ({
  total,
  page,
  pages: Math.max(1, Math.ceil(total / limit)),
});

/** Search text is matched letter by letter, so ".*" finds only text that contains ".*". */
export const contains = (text: string) => ({
  $regex: text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  $options: "i",
});

export const searchField = z.string().trim().max(80, "Search with 80 characters or fewer.").optional();
