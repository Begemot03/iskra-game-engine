import { areas, depart, run } from "../systems/Campaign.js";
export default class Passage extends Sprite {
  prompt() { return "Перейти • " + areas[this.destination]; }
  use() {
    if (this.destination === "Docks" && run.day < 3)
      return emit("notice", "Вокзал затоплен. Вода спадёт к утру третьего дня.");
    if (this.needsTool && !run.flags.tool)
      return emit("notice", "Служебный проход заперт. Ключ висит в инструментальной на товарной станции.");
    depart(this.destination);
  }
}
