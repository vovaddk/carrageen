import type { Recipe } from './ops';

/** Undo by keeping earlier recipes. Operations never change, so the copies share them. */
export class History {
  #past: Recipe[] = [];
  #future: Recipe[] = [];
  #now: Recipe;
  /** How many steps of the past were there before the recipe now on show arrived. */
  #before = 0;
  constructor(first: Recipe) {
    this.#now = first;
  }
  get now(): Recipe {
    return this.#now;
  }
  get canUndo(): boolean {
    return this.#past.length > 0;
  }
  get canRedo(): boolean {
    return this.#future.length > 0;
  }
  push(next: Recipe): void {
    this.#past.push(this.#now);
    this.#before = this.#past.length;
    this.#now = next;
    this.#future = [];
  }
  /**
   * Open a recipe whose own operations can be undone one at a time.
   * With `keep`, whatever came before the recipe now on show stays reachable further back.
   */
  open(recipe: Recipe, keep = false): void {
    if (!keep) this.#before = 0;
    this.#past = [...this.#past.slice(0, this.#before), ...recipe.ops.map((_, i) => ({ ...recipe, ops: recipe.ops.slice(0, i) }))];
    this.#future = [];
    this.#now = recipe;
  }
  undo(): boolean {
    const last = this.#past.pop();
    if (!last) return false;
    this.#future.push(this.#now);
    this.#now = last;
    return true;
  }
  redo(): boolean {
    const next = this.#future.pop();
    if (!next) return false;
    this.#past.push(this.#now);
    this.#now = next;
    return true;
  }
}
