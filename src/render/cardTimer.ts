import type { WebGLRenderer } from 'three';

/** Asks the graphics card itself how long each step took. Chromium only, and only where the driver allows it. */
export class CardTimer {
  /** Every measured time of each step, ms. */
  readonly times = new Map<string, number[]>();
  private readonly gl: WebGL2RenderingContext;
  private readonly timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private waiting: { name: string; query: WebGLQuery }[] = [];

  constructor(renderer: WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.timer = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  run(name: string, step: () => void): void {
    if (!this.timer) return step();
    const query = this.gl.createQuery()!;
    this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT, query);
    step();
    this.gl.endQuery(this.timer.TIME_ELAPSED_EXT);
    this.waiting.push({ name, query });
  }

  collect(): void {
    if (!this.timer) return;
    const broken = this.gl.getParameter(this.timer.GPU_DISJOINT_EXT) as boolean;
    this.waiting = this.waiting.filter(({ name, query }) => {
      if (!this.gl.getQueryParameter(query, this.gl.QUERY_RESULT_AVAILABLE)) return true;
      if (!broken) {
        const list = this.times.get(name) ?? [];
        list.push((this.gl.getQueryParameter(query, this.gl.QUERY_RESULT) as number) / 1e6);
        if (list.length > 600) list.shift();
        this.times.set(name, list);
      }
      this.gl.deleteQuery(query);
      return false;
    });
  }

  /** The middle value of each step. */
  middles(): Record<string, number> {
    return Object.fromEntries([...this.times].map(([name, list]) => [name, [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]]));
  }
}
