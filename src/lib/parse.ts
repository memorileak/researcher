import {assert, Trace} from "unhappy";

export function asRecord(
  raw: unknown,
  fmsg: (...m: (string | Trace)[]) => string,
  trc: Trace,
): Record<string, unknown> {
  assert(
    typeof raw === "object" && raw !== null && !Array.isArray(raw),
    fmsg("Not an object", trc),
  );
  return Object.fromEntries(Object.entries(raw));
}

export function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "";
}

export function isPositiveInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0;
}

export function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}
