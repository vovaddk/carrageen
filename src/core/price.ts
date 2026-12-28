/** All money is whole pence. */
export type SizeId = 'scarf' | 'pocket' | 'long';
export type EdgeId = 'machine' | 'rolled' | 'fringe';
export type ZoneId = 'uk' | 'europe' | 'world';

export type Size = {
  readonly id: SizeId; readonly name: string; readonly measure: string;
  /** Centimetres, and the window on the pattern (the square is 1 wide) that gets printed. */
  readonly cm: readonly [number, number]; readonly window: readonly [number, number];
  readonly price: number; readonly edges: Partial<Record<EdgeId, number>>;
};

export const SIZES: readonly Size[] = [
  { id: 'scarf', name: 'Scarf', measure: '90 × 90 cm', cm: [90, 90], window: [1, 1], price: 16500, edges: { machine: 0, rolled: 2800 } },
  { id: 'pocket', name: 'Pocket square', measure: '33 × 33 cm', cm: [33, 33], window: [1, 1], price: 4800, edges: { machine: 0, rolled: 1200 } },
  { id: 'long', name: 'Long scarf', measure: '180 × 45 cm', cm: [180, 45], window: [1.6, 0.4], price: 19500, edges: { machine: 0, rolled: 3600, fringe: 2200 } },
];

export const EDGES: Record<EdgeId, { name: string; about: string }> = {
  machine: { name: 'Machine hem', about: 'Flat and narrow, thread matched to the jar.' },
  rolled: { name: 'Hand-rolled hem', about: 'Rolled and stitched by hand, slightly plump.' },
  fringe: { name: 'Knotted fringe', about: 'Short ends only, for the long scarf.' },
};

export const ZONES: Record<ZoneId, { name: string; price: number }> = {
  uk: { name: 'United Kingdom', price: 600 },
  europe: { name: 'Europe', price: 1400 },
  world: { name: 'Rest of the world', price: 2200 },
};

export const FREE_DELIVERY_FROM = 25000;
export const MAX_QUANTITY = 6;

export type Order = { size: SizeId; edge: EdgeId; quantity: number; zone: ZoneId };
export type Quote = { each: number; first: number; more: number; goods: number; delivery: number; total: number };

export const sizeOf = (id: SizeId): Size => SIZES.find((s) => s.id === id)!;

/** An edge the size does not offer falls back to the machine hem. */
export const edgeFor = (size: SizeId, edge: EdgeId): EdgeId => (sizeOf(size).edges[edge] === undefined ? 'machine' : edge);

/** The first piece pays for the test strip, so further prints of the same pattern cost 15% less. */
export function quote(order: Order): Quote {
  const size = sizeOf(order.size);
  const each = size.price + size.edges[edgeFor(order.size, order.edge)]!;
  const quantity = Math.min(MAX_QUANTITY, Math.max(1, Math.floor(order.quantity) || 1));
  const more = Math.round(each * 0.85) * (quantity - 1);
  const goods = each + more;
  const delivery = goods >= FREE_DELIVERY_FROM ? 0 : ZONES[order.zone].price;
  return { each, first: each, more, goods, delivery, total: goods + delivery };
}

export function money(pence: number): string {
  const pounds = pence / 100;
  return `£${pounds.toLocaleString('en-GB', { minimumFractionDigits: Number.isInteger(pounds) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
