// Shared by the deck preview and games that let players choose a back.
const cardBacks = new Map([
  ["back", "Emerald"],
  ["back-arcade", "Arcade"],
  ["back-sunset", "Sunset"],
  ["back-circuit", "Circuit"],
  ["back-kitsune", "Kitsune"],
]);

function preferredCardBack() {
  try {
    const id = localStorage.getItem("card-back");
    if (cardBacks.has(id)) return id;
  } catch (e) {}
  return "back";
}
