import { run } from "./Campaign.js";

const calls = [
  [120, "Два коротких гудка со стороны воды. Катер ещё на реке."],
  [340, "Ветер повернул к вокзалу. Из дворов доносится скрежет ворот."],
  [510, "Гаснет свет. После сумерек проще прятаться, но заражённые всё ещё слышат бег."],
  [750, "На частоте речников отбили девятнадцать. Диспетчерская открыта всю ночь."]
];
export function timeSignal(before, after) {
  const call = calls.find(([minute]) => before < minute && after >= minute);
  if (!call) return;
  audio.play(run.flags.radio ? "tuned" : "horn", { volume: 0.28 });
  emit("notice", call[1]);
}
export function rememberWalkers() {
  run.walkers ??= {};
  run.walkers[game.scene] = game.all("Infected").map(z => ({
    name: z.name, x: z.x, y: z.y, goal: z.goal, memory: Math.max(0, z.memory)
  }));
}
export function restoreWalkers() {
  for (const record of run.walkers?.[game.scene] || []) {
    const z = game.find(record.name) || spawn("Infected", record.x, record.y, {name: record.name});
    z.setPosition(record.x, record.y);
    z.track(record.goal, record.memory);
  }
}
