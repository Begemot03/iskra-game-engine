export const capacity = 5;
export const supplies = { wrap: "Бинт", meal: "Паёк", tin: "Банка-приманка" };

export function loadCount(bag) {
  return Object.values(bag).reduce((sum, n) => sum + n, 0);
}
export function take(bag, item) {
  if (loadCount(bag) >= capacity) return false;
  bag[item]++;
  return true;
}
export function spend(bag, item) {
  if (!bag[item]) return false;
  bag[item]--;
  return true;
}
