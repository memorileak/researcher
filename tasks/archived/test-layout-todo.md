# Todo: Kebab-case rename and test directory

Plan: `tasks/plan.md`. Every task ends with `pnpm test` green. Use `git mv`. Before Task 1 record the baseline test count and sorted test-name list (`node --test --test-reporter=spec`).

## Task 1: Separate test tsconfig and build

**Description:** Add `include: ["src"]` to `tsconfig.json`. Add `tsconfig.test.json` (extends main, `rootDir "."`, `outDir "dist-test"`, `include ["src","test"]`; add an empty `test/` placeholder only if tsc needs it). `script/build.js` removes `dist` and `dist-test` and runs both tsc projects. `test` script runs `node --test "dist-test/**/*.test.js"` for now (tests still in `src/`). Add `dist-test/` to `.gitignore`.
**Acceptance criteria:**

- [x] `dist/index.js` still produced (`dist/` still holds test files until Task 2 moves them)
- [x] `dist-test/` contains compiled `src` and `test`
- [x] Same test count as the baseline
      **Verification:**
- [x] `pnpm test` passes; `node dist/index.js` prints usage
      **Dependencies:** None
      **Files likely touched:** `tsconfig.json`, `tsconfig.test.json`, `script/build.js`, `package.json`, `.gitignore`
      **Scope:** Small

## Checkpoint: Test build

- [x] `pnpm test` green, test count equals baseline, human review

## Task 2: Move topic-named tests and the helper to `test/`

**Description:** Create `test/{flow,lib,lib/providers,node,struct}`. `git mv` into mirrored kebab-case paths: `researchFlow.test.ts` -> `test/flow/research-flow.test.ts`, `parse.test.ts`, `store.test.ts`, `providers/providers.test.ts`, `node/nodes.test.ts`, `struct/state.test.ts`, `struct/structs.test.ts`, and `src/node/testUtil.ts` -> `test/test-util.ts`. Fix imports to `../../src/...` (`.js` suffix kept). `phase2`/`phase3` stay in `src/lib` for now but import the helper from `test/test-util.js`. They can't compile under `tsconfig.json` rootDir (it only includes `src`), so move them too as-is to `test/lib/phase2.test.ts` and `phase3.test.ts` (split in Task 3). Switch `test` script glob to `dist-test/test/**/*.test.js`.
**Acceptance criteria:**

- [x] No `*.test.ts` or `testUtil.ts` remains under `src/`
- [x] `dist/` build still passes with `include ["src"]`
- [x] Same test count and names as the baseline
      **Verification:**
- [x] `pnpm test` passes
- [x] `find src -name '*.test.ts' -o -name 'testUtil.ts'` is empty
      **Dependencies:** Task 1
      **Files likely touched:** 10 moved test files (import-line edits only), `test/test-util.ts`, `package.json`
      **Scope:** Medium (mechanical). Split by folder if review is hard.

## Task 3: Split `phase2` / `phase3` tests by topic

**Description:** Split `test/lib/phase2.test.ts` and `phase3.test.ts` into topic files per the "Split map" in `tasks/plan.md`: `test/struct/command.test.ts`, `test/struct/shared.test.ts`, `test/lib/{brave,llm,prompt,review,tokens,map-reduce,sources}.test.ts`. Test bodies stay unchanged. Shared helpers (`env`, `json`, `words`, `note`, view builders) go to `test/test-util.ts` if used by 2+ files, else stay local. Delete the empty phase files. Do it in two commits: phase3 (tokens, map-reduce, sources, prompt part) then phase2.
**Acceptance criteria:**

- [x] No `phase2`/`phase3` files remain
- [x] Each test file imports only the modules it tests plus helpers
- [x] Sorted test-name list is identical to the baseline (no lost or duplicated tests)
      **Verification:**
- [x] `pnpm test` passes with the baseline count
- [x] Diff of sorted test names vs baseline is empty
      **Dependencies:** Task 2
      **Files likely touched:** 2 deleted, ~9 created, `test/test-util.ts`
      **Scope:** Large by file count but mechanical; each commit stays under ~5 new files

## Checkpoint: Tests moved

- [x] `pnpm test` green, baseline test names preserved, human review

## Task 4: Rename `src/lib` files to kebab-case

**Description:** `git mv` `mapReduce`, `runReview`, `zodCommon`, `zodParse`, `providers/openaiChat`, `providers/openaiResponses` to `map-reduce`, `run-review`, `zod-common`, `zod-parse`, `openai-chat`, `openai-responses`. Update all import specifiers in `src/` and `test/`.
**Acceptance criteria:**

- [x] No camelCase file names remain in `src/lib/`
- [x] `grep -rn "mapReduce.js\|runReview.js\|zodCommon.js\|zodParse.js\|openaiChat.js\|openaiResponses.js" src test` is empty
- [x] `src/lib/pocketflow.ts` unchanged (`git diff` empty)
      **Verification:**
- [x] `pnpm test` passes
      **Dependencies:** Task 3
      **Files likely touched:** 6 renamed files plus importers in `src/node/*`, `src/struct/*`, `src/lib/*`, `src/index.ts`, `test/**`
      **Scope:** Medium (rename and import edits only; two commits if large)

## Task 5: Rename `src/flow` file to kebab-case

**Description:** `researchFlow.ts` -> `research-flow.ts`; update `src/index.ts` and `test/flow/research-flow.test.ts`.
**Acceptance criteria:**

- [x] `src/flow/research-flow.ts` exists; no `researchFlow.js` import remains
- [x] `buildResearchFlow` export unchanged
      **Verification:**
- [x] `pnpm test` passes
      **Dependencies:** Task 2
      **Files likely touched:** `src/flow/research-flow.ts`, `src/index.ts`, `test/flow/research-flow.test.ts`
      **Scope:** Small

## Checkpoint: Sources renamed

- [x] `pnpm test` green; `src/struct` and `src/node` still PascalCase; human review

## Task 6: Format script and docs

**Description:** `script/format.js` also lints `./test`. Confirm `chkassrt.js` is still right (tests are outside `src/`; drop the `.test.ts` filter or keep it harmlessly). Update `SPEC.md` (layout ~l.55, 174, 189, 201-207, 242), `AGENTS.md` (layout, commands, naming rules, `dist-test`) and `README.md` if needed.
**Acceptance criteria:**

- [x] Docs describe `test/` mirroring `src/`, kebab-case in `flow`/`lib`/`test`, PascalCase in `struct`/`node`, and the test build
- [x] `pnpm format` covers `test/`
      **Verification:**
- [x] `pnpm test` and `pnpm format` pass
- [x] `grep -rn "researchFlow\|testUtil\|phase2\|phase3\|beside the source" SPEC.md AGENTS.md README.md` shows no stale references
      **Dependencies:** Tasks 4, 5
      **Files likely touched:** `script/format.js`, `script/chkassrt.js`, `SPEC.md`, `AGENTS.md`, `README.md`
      **Scope:** Medium

## Checkpoint: Complete

- [x] `pnpm test` green, `node dist/index.js` runs, docs match
- [x] After human approval, move plan and todo to `tasks/archived/test-layout-plan.md` and `-todo.md`
