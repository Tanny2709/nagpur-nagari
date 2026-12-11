// pnpm --filter @nagari/citygen exec tsx src/fetch-only.ts <area>
import { loadArea } from "./areas.ts";
import { fetchRaw } from "./fetch.ts";
const area = loadArea(process.argv[2] ?? "m1");
console.log(`cached under data/raw/${area.id}/${await fetchRaw(area)}`);
