export const cigaretteItem = name => /cigarette|cigg/i.test(name);
export function menuRows(menu = {}) {
  return Object.entries(menu).map(([name, value]) => {
    const price = typeof value === "number" ? value : value?.price;
    const valid = Number.isInteger(price) && price >= 0 && (typeof value === "number" || typeof value?.available === "boolean");
    return { name, price: valid ? price : 0, valid, available: valid && (typeof value === "number" || value.available),
      category: typeof value?.category === "string" && value.category || "Snacks", lowStock: !!value?.low_stock, photoId: value?.photo_id || null };
  });
}
export function addCartLine(cart, name, mrp = null) {
  const row = cart.find(row => row.item === name && row.mrp === mrp && !row.notes);
  if (row) return cart.map(item => item.id === row.id ? { ...item, qty: Math.min(100, item.qty + 1) } : item);
  if (cart.length >= 100) return cart;
  return [...cart, { id: crypto.randomUUID(), item: name, mrp, qty: 1, notes: "" }];
}
export const cartPayload = cart => cart.map(({ item, qty, mrp, notes }) => ({ item, qty, mrp: mrp ?? null, ...(notes ? { notes } : {}) }));
export function cartAmount(cart, menu) {
  const prices = new Map(menuRows(menu).map(row => [row.name, row.price]));
  return cart.reduce((sum, row) => sum + (cigaretteItem(row.item) ? Number(row.mrp || 0) + 3 : prices.get(row.item) || 0) * row.qty, 0);
}
