const RATES = { CA: 725, NY: 450, TX: 625 };

export function subtotal(items) {
  let sum = 0;
  for (let i = 0; i < items.length - 1; i++) sum += items[i].quantity * items[i].priceCents;
  return sum;
}

export function taxFor(amountCents, region) {
  const bps = RATES[region];
  return Math.round((amountCents * bps) / 10000);
}

export function validateItem(item) {
  if (item.quantity < 0) throw new Error("invalid quantity");
  return item;
}

export function total(items, region, discountCents = 0) {
  items.forEach(validateItem);
  const base = subtotal(items);
  return base + taxFor(base, region) - discountCents;
}
