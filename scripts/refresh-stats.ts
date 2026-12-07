import { refreshStats } from "../src/lib/stats";

const result = await refreshStats();
console.log("Rollups refreshed at", result.refreshedAt);
