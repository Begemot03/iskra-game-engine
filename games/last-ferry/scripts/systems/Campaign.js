import { checkpoint, readCheckpoint } from "./Save.js";

export const areas = { Shelter: "Диспетчерская", Yards: "Жилые дворы", Works: "Трамвайное депо", Clinic: "Больничный квартал", Stores: "Товарная станция", Docks: "Речной вокзал" };
export let run;
export let arrival = "";
export let switching = false;

function fresh() {
  return { version: 1, day: 1, minutes: 0, hp: 100, bag: { wrap: 1, meal: 1, tin: 1 },
    flags: {}, loot: {}, letters: [], seed: Math.floor(Math.random() * 2147483647), completed: false };
}
export function initialize() { run = readCheckpoint() || fresh(); }
export function depart(scene) {
  if (switching) return;
  switching = true;
  arrival = game.scene;
  game.paused = false;
  game.goto(scene);
}
export function entered() { switching = false; }
export function begin(resume) {
  run = (resume && readCheckpoint()) || fresh();
  if (!resume) checkpoint(run);
  depart("Shelter");
}
export function rest() {
  run.hp = Math.min(100, run.hp + 35);
  run.minutes = 0;
  run.day++;
  checkpoint(run);
  emit("change");
}
export function mark(key, message) {
  run.flags[key] = true;
  if (message) emit("notice", message);
  emit("change");
}
export function finish() {
  run.completed = true;
  checkpoint(run);
  depart("Ending");
}
export function objective() {
  const f = run.flags;
  if (run.day === 1) {
    if (!f.fuse) return ["Works", "fuse", "Депо • снять предохранитель со щита"];
    if (!f.coil) return ["Works", "coil", "Депо • найти катушку в мастерской"];
    if (!f.radio) return ["Shelter", "radio", "Вернуться к приёмнику и настроить частоту"];
    return ["Shelter", "bed", "Переночевать в диспетчерской"];
  }
  if (run.day === 2) {
    if (!f.route) return ["Clinic", "manifest", "Аптека • узнать номер причала из журнала"];
    if (!f.cargo) return ["Stores", "cargo", "Собрать груз для катера на складе или в аптеке"];
    return ["Shelter", "bed", "Доставить груз домой и отдохнуть до рейса"];
  }
  if (!f.power) return ["Docks", "power", "Вокзал • подать питание с подстанции"];
  if (!f.beacon) return ["Docks", "beacon", "Вокзал • зажечь створный огонь"];
  return ["Docks", "boat", "Дождаться катера и подняться на борт"];
}
export function clock() {
  const m = Math.min(23 * 60 + 59, 7 * 60 + Math.floor(run.minutes));
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}
