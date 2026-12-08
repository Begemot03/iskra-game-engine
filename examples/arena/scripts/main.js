// The host owns the simulation. Guests send movement and draw bound instances.
const colors = ["#9de6fa", "#ffa982", "#c3ef88", "#e3b2ff"];
export default {
  async onStart() {
    const room = await net.lobby();
    this.room = room;
    this.players = new Map();
    this.input = new Map();
    this.score = 0;
    this.cooldown = 0;
    this.stage = "";
    room.onCommand("move", (id, data) => {
      if (Number.isFinite(data?.x) && Number.isFinite(data?.y)) {
        this.input.set(id, { x: clamp(data.x, -1, 1), y: clamp(data.y, -1, 1), time: performance.now() });
      }
    });
    room.on("status", status => {
      if (status === "closed") location.reload();
    });
    if (room.isHost) { room.set("score", 0); room.set("stage", "Courtyard"); }
    this.syncScene = () => {
      const stage = room.state.stage;
      if (!stage || this.stage === stage) return;
      this.stage = stage;
      game.goto(stage);
    };
    room.on("state", this.syncScene);
    this.syncScene();
  },

  onSceneStart(name) {
    const room = this.room;
    if (!room || !this.stage || name !== this.stage) return;
    this.players.clear();
    this.input.clear();
    this.ready = true;
    if (room.isHost) {
      game.all("Spark").forEach((obj, i) => room.publish(name + "Sparks", String(i), obj, ["x", "y"]));
    } else {
      for (const obj of game.all("Spark")) obj.destroy();
      room.bind(name + "Sparks", "Spark");
      room.bind(name + "Players", "Runner", { fields: ["x", "y", "textColor"] });
    }
  },

  onUpdate(dt) {
    const room = this.room;
    if (!room || !this.ready || game.scene !== this.stage) return;
    const finished = room.state.finished;
    const roster = room.players;
    game.find("Header").text = "СБОР ИСКР    /    " + (game.scene === "Courtyard" ? "Двор" : "Депо");
    game.find("Status").text = "Комната " + room.code + "     Игроки " + roster.length + "/4     Искры " + (room.state.score || 0);
    game.find("Hint").text = finished ? "Все искры собраны!" : room.status === "reconnecting" ? "Восстанавливаем связь…" :
      roster.length < 2 ? "Пригласите второго игрока по коду комнаты" : "WASD или стрелки · на сенсорном экране удерживайте край поля";
    if (finished || room.status !== "connected") return;
    let x = input.axisX, y = input.axisY;
    const pointer = input.pointers[0];
    if (pointer) {
      x = clamp((pointer.x - 400) / 120, -1, 1);
      y = clamp((pointer.y - 240) / 120, -1, 1);
    }
    this.cooldown -= dt;
    if (this.cooldown <= 0) {
      room.send("move", { x, y });
      this.cooldown = 0.08;
    }
    if (!room.isHost) return;
    for (const [id, obj] of this.players) {
      if (!roster.some(p => p.id === id)) { obj.destroy(); this.players.delete(id); this.input.delete(id); }
    }
    for (const [i, player] of roster.entries()) {
      let obj = this.players.get(player.id);
      if (!obj) {
        obj = spawn("Runner", 120 + i * 80, 230);
        obj.textColor = colors[i % colors.length];
        this.players.set(player.id, obj);
        room.publish(game.scene + "Players", player.id, obj, ["x", "y", "textColor"]);
      }
      const move = this.input.get(player.id);
      if (!player.connected || !move || performance.now() - move.time > 350 || roster.length < 2) continue;
      const speed = dt * 210 / Math.max(1, Math.hypot(move.x, move.y));
      obj.x = clamp(obj.x + move.x * speed, 20, 780);
      obj.y = clamp(obj.y + move.y * speed, 105, 415);
      for (const spark of game.all("Spark")) if (Math.hypot(obj.x - spark.x, obj.y - spark.y) < 28) {
        spark.destroy();
        room.set("score", ++this.score);
      }
    }
    if (!game.count("Spark")) {
      if (game.scene === "Courtyard") { this.ready = false; room.set("stage", "Depot"); }
      else room.set("finished", true);
    }
  },
};
