export default {
  async onStart() {
    const room = await net.lobby();
    this.room = room;
    this.hand = [];
    room.onMessage("hand", cards => { this.hand = cards; });
    room.on("status", status => {
      if (status === "connected") room.send("hand");
      if (status === "closed") location.reload();
    });
    room.send("hand");
  },
  onUpdate() {
    const room = this.room;
    if (!room) return;
    const table = room.state.table;
    if (!table) return;
    game.find("Status").text = "Комната " + room.code + "     Игроки " + room.players.length + "/2";
    game.find("Total").text = String(table.total);
    game.find("Turn").text = room.status === "reconnecting" ? "Восстанавливаем связь…" : table.winner ?
      (table.winner === room.id ? "Вы выиграли" : "Соперник выиграл") : !table.turn ? "Ждём второго игрока" :
      table.turn === room.id ? "Ваш ход" : "Ход соперника";
    for (let i = 0; i < 3; i++) {
      const card = game.find("Card" + i);
      card.text = this.hand[i] === undefined ? "—" : "+ " + this.hand[i];
      card.opacity = table.turn === room.id ? 1 : 0.55;
      if (input.pressed("Digit" + (i + 1))) room.send("play", i);
    }
    game.find("Again").visible = !!table.winner;
    if (table.winner && input.pressed("space")) room.send("again");
  },
};
