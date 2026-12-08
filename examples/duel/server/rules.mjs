// A card stays in its owner's hand until the server accepts the move.
/**
 * @param {NetServerRoom} room
 * @returns {NetServerRules}
 */
export default function rules(room) {
  const hands = new Map();
  let total = 0, turn = "", winner = "";
  function publish() { room.set("table", { total, turn, winner }); }
  function hand(id) { room.sendTo(id, "hand", hands.get(id)); }
  function deal() {
    total = 0;
    winner = "";
    turn = hands.size === 2 ? hands.keys().next().value : "";
    for (const id of hands.keys()) {
      hands.set(id, Array.from({ length: 3 }, () => 1 + Math.floor(Math.random() * 5)));
      hand(id);
    }
    publish();
  }
  return {
    join(id) { hands.set(id, []); deal(); },
    resume: hand,
    leave(id) { hands.delete(id); deal(); },
    command(id, name, index) {
      if (name === "hand") { hand(id); return; }
      if (name === "again" && winner) { deal(); return; }
      const cards = hands.get(id);
      if (name !== "play" || turn !== id || winner || !cards || !Number.isInteger(index) || index < 0 || index >= cards.length) return;
      total += cards[index];
      cards[index] = 1 + Math.floor(Math.random() * 5);
      const other = [...hands.keys()].find(player => player !== id);
      if (total >= 21) winner = total === 21 ? id : other;
      turn = winner ? "" : other;
      hand(id);
      publish();
    },
  };
}
