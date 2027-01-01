/* node cli.js input.json   reads one input object and prints the result. Without a file it reads standard input. */
import { readFileSync } from "node:fs";
import { run } from "./src/index.js";
import { toBloomError } from "./shared/bloom-core.js";
try {
  console.log(JSON.stringify(run(JSON.parse(readFileSync(process.argv[2] ?? 0, "utf8"))), null, 2));
} catch (e) {
  console.error(e instanceof SyntaxError ? "The input is not valid JSON" : e.code === "ENOENT" ? "That file does not exist" : toBloomError(e).message);
  process.exitCode = 1;
}
