import {
  searchMangaluruBuses,
  toCompactDirectRoutes,
  toCompactTransfers,
} from "./busRouteSearch";

// Example: State Bank area -> Kavoor.
// A place name can be used instead of the target coordinate object:
//   targetQueryOrCoords: "Kavoor, Mangaluru"
const result = await searchMangaluruBuses({
  currentLat: 12.9404282,
  currentLng: 74.8516548,
  targetQueryOrCoords: "Kavoor",
  includeIndirect: true,
});

console.log("status:", result.status);
console.log(
  "from:",
  result.selectedStartStop,
  "-> to:",
  result.selectedEndStop,
);

console.log("\nDIRECT:");
console.log(JSON.stringify(toCompactDirectRoutes(result.direct), null, 2));

console.log("\nINDIRECT (one transfer):");
console.log(JSON.stringify(toCompactTransfers(result.indirect), null, 2));
