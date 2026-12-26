import {z} from "zod";
import {nonBlank} from "../lib/zod-common.js";

export const SearchResult = z.object({
  title: z.string(),
  url: nonBlank,
  snippets: z.array(z.string()),
});
export type SearchResult = z.infer<typeof SearchResult>;
