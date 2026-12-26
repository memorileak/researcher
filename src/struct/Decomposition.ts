import {z} from "zod";
import {nonBlank} from "../lib/zod-common.js";

export const Decomposition = z
  .object({
    atomic: z.boolean(),
    subQueries: z.array(nonBlank),
  })
  .refine(
    (d) => !d.atomic || d.subQueries.length === 0,
    "atomic is true but subQueries is not empty",
  )
  .refine(
    (d) => d.atomic || d.subQueries.length > 0,
    "atomic is false but subQueries is empty",
  )
  .transform(normalize);
export type Decomposition = z.output<typeof Decomposition>;

function normalize(d: {atomic: boolean; subQueries: string[]}) {
  const isRewrite = d.subQueries.length === 1;
  const atomic = d.atomic || isRewrite;
  return {
    atomic,
    subQueries: atomic ? [] : d.subQueries.map((q) => q.trim()),
  };
}
