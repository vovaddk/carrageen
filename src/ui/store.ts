import { History } from '../core/history';
import type { Op, Recipe } from '../core/ops';
import type { EdgeId, SizeId, ZoneId } from '../core/price';

export type Change = 'recipe' | 'shelf' | 'order';

/** Everything the page shares. Parts subscribe and redraw themselves when they are on screen. */
class Store {
  readonly history = new History({ shelf: 0, ops: [] });
  order: { size: SizeId; edge: EdgeId; quantity: number; zone: ZoneId } = { size: 'scarf', edge: 'machine', quantity: 1, zone: 'uk' };
  /** True once the visitor has made or opened something of their own. */
  touched = false;
  readonly #listeners = new Set<(change: Change) => void>();

  get recipe(): Recipe {
    return this.history.now;
  }
  on(listener: (change: Change) => void): void {
    this.#listeners.add(listener);
  }
  tell(change: Change): void {
    for (const listener of this.#listeners) listener(change);
  }
  add(op: Op): void {
    this.touched = true;
    this.history.push({ ...this.recipe, ops: [...this.recipe.ops, op] });
    this.tell('recipe');
  }
  replace(ops: readonly Op[]): void {
    this.touched = true;
    this.history.push({ ...this.recipe, ops });
    this.tell('recipe');
  }
  /** Keep only the first part of the recipe that has just been opened or loaded. */
  cut(ops: readonly Op[]): void {
    this.touched = true;
    this.history.open({ ...this.recipe, ops }, true);
    this.tell('recipe');
  }
  open(recipe: Recipe): void {
    // Something of the visitor's own is on the bath: keep it one undo further back.
    if (this.touched) this.history.push(recipe);
    this.history.open(recipe, this.touched);
    this.tell('shelf');
    this.tell('recipe');
  }
  step(back: boolean): boolean {
    const shelf = this.recipe.shelf;
    if (!(back ? this.history.undo() : this.history.redo())) return false;
    this.touched = true;
    if (this.recipe.shelf !== shelf) this.tell('shelf');
    this.tell('recipe');
    return true;
  }
  setShelf(shelf: number): void {
    if (shelf === this.recipe.shelf) return;
    this.touched = true;
    this.history.push({ ...this.recipe, shelf });
    this.tell('shelf');
    this.tell('recipe');
  }
  setOrder(change: Partial<Store['order']>): void {
    Object.assign(this.order, change);
    this.tell('order');
  }
}

export const store = new Store();
