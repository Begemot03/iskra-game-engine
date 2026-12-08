import { areas, objective, run } from "./Campaign.js";

const roads = {
  Shelter: ["Yards"], Yards: ["Shelter","Works","Clinic"],
  Works: ["Yards","Stores"], Clinic: ["Yards","Stores","Docks"],
  Stores: ["Works","Clinic","Docks"], Docks: ["Clinic","Stores"]
};
function firstHop(start, end) {
  const queue = [[start]], seen = new Set([start]);
  for (const route of queue) {
    const last = route[route.length - 1];
    if (last === end) return route[1];
    for (const next of roads[last]) {
      if (seen.has(next) || (last === "Stores" && next === "Docks" && !run.flags.tool)) continue;
      seen.add(next);
      queue.push([...route, next]);
    }
  }
}
export function guide() {
  let [place, key] = objective();
  if (key === "cargo" && game.scene === "Clinic") place = "Clinic";
  if (game.scene === place) return game.all("station").find(s => s.task === key);
  const hop = firstHop(game.scene, place);
  return game.all("Passage").find(p => p.destination === hop);
}
export function heading(from, to) {
  const i = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4));
  return ["→","↘","↓","↙","←","↖","↑","↗"][(i + 8) % 8];
}
export function directions(hero) {
  return game.all("Passage").map(p => heading(hero,p) + " " + areas[p.destination]).join("    ");
}
