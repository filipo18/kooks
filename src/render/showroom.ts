import type { WebGLRenderer } from 'three';
import type { Showing } from './dress.ts';
import type { Sky } from './sky.ts';

/** A surfer and a board on the beach, close enough to see their face, for the menus. */
export class Showroom {
  private readonly renderer: WebGLRenderer;

  constructor(renderer: WebGLRenderer, _sky: Sky) {
    this.renderer = renderer;
  }

  render(_showing: Showing, _dt: number): void {
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
  }
}
