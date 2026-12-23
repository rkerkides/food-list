/**
 * Trapezi's self-check. See .claude/skills/selfcheck/SKILL.md.
 *   tools/selfcheck/stack.sh up
 *   npx tsx tools/selfcheck/run.ts [--only 3,9] [--seed 7] [--jobs 3]
 */
import { fileURLToPath } from "node:url";
import { CASES } from "./cases";
import { runCases } from "./lib";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
void runCases(CASES, {
  only: arg("only")?.split(",").map(Number),
  jobs: Number(arg("jobs") ?? 3),
  seed: Number(arg("seed") ?? 1),
  runs: fileURLToPath(new URL("./runs", import.meta.url)),
}).then((ranked) => { process.exitCode = ranked.some((r) => r.kind !== "warning") ? 1 : 0; });
