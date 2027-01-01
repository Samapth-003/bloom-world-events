import { readFileSync } from "node:fs";
import { serve } from "./shared/bloom-service.js";
import * as rules from "./src/index.js";

/* A dashboard sends share prices and news. Brent, the dollar rate and the events come from this folder, read again for each run. */
const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const run = (input) => rules.run({ ...read("./src/data/market.json"), events: read("./src/timeline.json"), ...input, news: [...read("./src/data/news.json"), ...(input?.news ?? [])] });
await serve({ root: import.meta.dirname, rules: { ...rules, run } });
