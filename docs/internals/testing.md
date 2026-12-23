# Testing

[`edge-cases.md`](edge-cases.md) is the test plan. Each row has an id, and a test that covers it has the id in its name: `describe("EC-TBL-01 · RTL column resize")`. The `edge-cases` check counts the rows with a test, and the count may not go down. It finds ids in the text of test files. It does not prove that a test covers the whole row.

## 1. Where a test goes

| The thing | The test |
| --- | --- |
| A pure function | Unit test in the package (Vitest) |
| Something that must hold for any input | Property test (fast-check). The seed is printed when it fails |
| Selection, layout or a person's path through the interface | Browser test in `tests/e2e` (Playwright) |
| Types that must and must not compile | Type test |
| An adapter | The contract suites in `@muharrir/testing` |
| Server rendering | `tests/next`, against the built examples |
| Speed and memory | `tests/perf` and `packages/core/tests/perf.test.ts` |

jsdom has no layout. A test about positions belongs in a browser.

## 2. Rules

1. A bug fix starts with a test that fails.
2. No skipped or loosened test to get a green run. A flaky test is a bug.
3. A red fuzz test is a real bug. Write a test with the printed example, then fix it.
4. No test uses the network. Clocks and random numbers are injected.
5. A test that cannot fail is not a test. Break the code once and see it fail.
6. Timing tests run alone. In unit tests, compare two sizes in one process, not a number of milliseconds.
7. Interface tests cover Arabic, dark mode and the keyboard, and check accessibility with axe. Measure after animations have ended (`settled(page)`).

## 3. Review pictures

Browser tests write pictures to `.screenshots/`, which git ignores. They are for looking at, and no test compares them.

## 4. Fuzzing

`MUHARRIR_FUZZ_RUNS=600 npm run test -- --force` runs more cases with new seeds. Without `--force`, Turborepo may replay an earlier result.
