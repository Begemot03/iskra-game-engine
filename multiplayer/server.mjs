import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import libs from "./colyseus.cjs";

const { Server, Room, WebSocketTransport, Schema, MapSchema, defineTypes } = libs;
const config = JSON.parse(await readFile(new URL("./room.json", import.meta.url)));
const createRules = config.mode === "server" ? (await import("./rules.mjs")).default : null;
if (config.mode === "server" && typeof createRules !== "function") throw new Error("rules.mjs должен экспортировать функцию комнаты");
const keyOK = key => typeof key === "string" && /^[\w./:-]{1,128}$/.test(key) && !(key in Object.prototype || key === "prototype");

class World extends Schema {
  constructor() {
    super();
    this.host = "";
    this.players = new MapSchema();
    this.values = new MapSchema();
  }
}
defineTypes(World, { host: "string", players: { map: "boolean" }, values: { map: "string" } });

class GameRoom extends Room {
  onUncaughtException(error, hook) {
    console.error("Ошибка правил комнаты", this.roomId, hook, error);
  }
  onCreate() {
    this.maxClients = config.capacity;
    this.state = new World();
    this.sizes = new Map();
    this.bytes = 0;
    this.rules = createRules?.({
      set: (key, value) => this.write(key, value),
      remove: key => this.write(key, undefined),
      sendTo: (id, name, data) => this.clients.getById(id)?.send("event", { name, data }),
      clock: this.clock,
    });
    this.onMessage("cmd", (client, msg) => {
      if (!this.accept(client) || !msg || !keyOK(msg.name)) return;
      if (createRules) return this.rules?.command?.(client.sessionId, msg.name, msg.data);
      else this.clients.getById(this.state.host)?.send("command", { id: client.sessionId, name: msg.name, data: msg.data });
    });
    this.onMessage("patch", (client, changes) => {
      if (!this.accept(client) || client.sessionId !== this.state.host || !Array.isArray(changes)) return;
      for (const row of changes) {
        if (!Array.isArray(row) || row.length > 2 || !keyOK(row[0])) continue;
        try { this.write(row[0], row[1]); } catch { client.leave(4008); return; }
      }
    });
    this.onMessage("private", (client, msg) => {
      if (this.accept(client) && client.sessionId === this.state.host && msg && keyOK(msg.name) && typeof msg.id === "string")
        this.clients.getById(msg.id)?.send("event", { name: msg.name, data: msg.data });
    });
  }

  accept(client) {
    const now = Date.now();
    if (!client.userData || now >= client.userData.until) client.userData = { until: now + 1000, count: 0 };
    if (++client.userData.count <= 150) return true;
    client.leave(4008);
    return false;
  }

  write(key, value) {
    if (!keyOK(key)) throw new Error("Недопустимое имя поля комнаты");
    const json = value === undefined ? undefined : JSON.stringify(value);
    const size = json === undefined ? 0 : Buffer.byteLength(json) + key.length;
    const bytes = this.bytes - (this.sizes.get(key) || 0) + size;
    if (size > 16384 || bytes > 262144) throw new Error("Превышен размер состояния комнаты");
    this.bytes = bytes;
    if (json === undefined) {
      this.sizes.delete(key);
      this.state.values.delete(key);
    } else {
      this.sizes.set(key, size);
      this.state.values.set(key, json);
    }
  }

  onJoin(client) {
    const id = client.sessionId;
    if (!createRules && !this.state.host) this.state.host = id;
    this.state.players.set(id, true);
    this.rules?.join?.(id);
  }

  async onLeave(client, consented) {
    const id = client.sessionId;
    this.state.players.set(id, false);
    if (!consented && !this.ending) {
      try {
        await this.allowReconnection(client, 15);
        this.state.players.set(id, true);
        this.rules?.resume?.(id);
        return;
      } catch { /* место освобождается после истечения срока */ }
    }
    this.state.players.delete(id);
    this.rules?.leave?.(id);
    if (id === this.state.host) {
      this.ending = true;
      void this.disconnect();
    }
  }
}

const preview = process.argv.includes("--preview");
if (preview) process.stdin.resume().on("end", () => process.exit());
const http = createServer((_request, response) => { response.writeHead(404); response.end(); });
const server = new Server({ greet: false, transport: new WebSocketTransport({ server: http, maxPayload: 32768 }) });
server.define("game", GameRoom);
await server.listen(preview ? 0 : Number(process.env.PORT || 8787), preview ? "127.0.0.1" : process.env.HOST || "0.0.0.0");
console.log("ISKRA_PORT=" + http.address().port);
