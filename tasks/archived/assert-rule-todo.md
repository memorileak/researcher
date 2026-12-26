# Todo: Named assert conditions

## Task 1: Shared guards in parse.ts

**Description:** Add `isObject`, `isRecord`, `isNonEmptyArray` type guards to `src/lib/parse.ts`, with unit tests.
**Acceptance criteria:**

- [x] `isObject(v): v is object` (non-null object, arrays allowed); `isRecord(v)`: non-null, non-array object; `isNonEmptyArray(v): v is unknown[]`
- [x] Tests cover null, array, string, empty array, plain object
      **Verification:**
- [x] `pnpm test` passes; `pnpm build` clean
      **Dependencies:** None
      **Files:** `src/lib/parse.ts`, `src/lib/parse.test.ts`
      **Scope:** Small

## Task 2: Provider response asserts

**Description:** Replace compound asserts in openaiChat.ts, openaiResponses.ts, anthropic.ts with the guards (`isObject`, `isNonEmptyArray`, `isNonEmptyString`); also reuse `isObject` in the two `if (typeof item !== "object" || item === null)` guards.
**Acceptance criteria:**

- [x] No `&&`/`||` inside `assert(` in these files
- [x] Messages and trace names unchanged
      **Verification:**
- [x] `pnpm test` passes; `pnpm build` clean
      **Dependencies:** Task 1
      **Files:** `src/lib/providers/openaiChat.ts`, `openaiResponses.ts`, `anthropic.ts`
      **Scope:** Small

## Task 3: brave.ts and prompt.ts

**Description:** Use `isObject` in brave.ts (2), `isRecord` and `isNonEmptyString` in prompt.ts (78, 86), and a local `isBackgroundPresentWhenEnriched` for prompt.ts:96.
**Acceptance criteria:**

- [x] No compound conditions inside `assert(` in these files
- [x] Narrowing still compiles; messages unchanged
      **Verification:**
- [x] `pnpm test` passes; `pnpm build` clean
      **Dependencies:** Task 1
      **Files:** `src/lib/brave.ts`, `src/lib/prompt.ts`
      **Scope:** Small

### Checkpoint: after Tasks 1-3

- [x] Tests pass, build clean
- [x] Review with human

## Task 4: Command.ts flag conflicts and final sweep

**Description:** Add local `areFlagsExclusive`-style helper (named by intent, e.g. `isNotBothSet(a, b)`) for the enrich/decompose asserts in Command.ts. Then grep all non-test `assert(` calls for remaining `&&`/`||`.
**Acceptance criteria:**

- [x] Both asserts use the named helper; error messages unchanged
- [x] Grep finds zero compound conditions inside `assert(` in non-test `src/` (Task 5 then enforces it)
      **Verification:**
- [x] `pnpm test` passes; `pnpm build` clean
- [x] Manual: `node dist/index.js new --query x --enrich --no-enrich` still reports the conflict
      **Dependencies:** None (do after Task 3 for the sweep)
      **Files:** `src/struct/Command.ts`
      **Scope:** XS

## Task 5: `script/chkassrt.js` assert-rule check

**Description:** Add `script/chkassrt.js`, a single-file script that scans `src/**/*.ts` (excluding `*.test.ts`) for `assert(...)` calls whose condition (2nd argument) contains `&&` or `||`, lists every violation as `file:line` plus the source text, and exits 1 if any, else 0. Plain JS with JSDoc types and `unhappy`, like `script/build.js`. Wire into `package.json`: `lint:assert` = `node ./script/chkassrt.js`, and `test` = `node ./script/build.js && node ./script/chkassrt.js && node --test "dist/**/*.test.js"`. No unit tests for the scanner.
**Acceptance criteria:**

- [x] Lists all violations (not just the first), including multi-line asserts; exit 1 when any, 0 when none
- [x] Ignores `&&`/`||` in message strings, comments, other calls, `.assert(` and declarations
- [x] Passes on the repo after Tasks 2-4; `pnpm test` runs it before the tests
      **Verification:**
- [x] `pnpm test` and `pnpm lint:assert` pass; `pnpm build` clean
- [x] Manual: add `assert(at("x"), a && b, "m")` (single- and multi-line) in two files, see both listed and exit code 1 (`echo $?`), revert; confirm `&&` inside the message string does not fail
      **Dependencies:** Tasks 2, 3, 4
      **Files:** `script/chkassrt.js`, `package.json`
      **Scope:** Small

### Checkpoint: Complete

- [x] All tests pass, build clean
- [x] Sweep clean; automated check enforces the rule; ready for review
