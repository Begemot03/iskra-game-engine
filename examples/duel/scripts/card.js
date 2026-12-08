export default class Card extends Text {
  onClick() { net.room?.send("play", this.slot); }
}
