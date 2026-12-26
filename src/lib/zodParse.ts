import {errWithTrace} from "unhappy";
import type {TraceEntry} from "unhappy";
import {z} from "zod";

export function parseWith<T extends z.ZodType>(
  trace: TraceEntry,
  schema: T,
  raw: unknown,
): z.output<T> {
  const rs = schema.safeParse(raw);
  if (rs.success) {
    return rs.data;
  }
  throw errWithTrace(trace, new Error(z.prettifyError(rs.error)));
}
