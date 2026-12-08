const slot = "ferry-checkpoint-v1";

export function readCheckpoint() {
  const s = storage.load(slot);
  return s?.version === 1 && s.bag && s.flags && s.loot && Array.isArray(s.letters) ? s : null;
}
export function checkpoint(state) {
  storage.save(slot, state);
  storage.flush().catch(() => emit("notice", "Не удалось записать смену. Проверьте доступ к локальному хранилищу."));
}
export function changeVolume() {
  const levels = [0, 0.25, 0.5, 0.75, 1];
  audio.volume = levels[(levels.indexOf(audio.volume) + 1) % levels.length];
  storage.save("volume", audio.volume);
}
