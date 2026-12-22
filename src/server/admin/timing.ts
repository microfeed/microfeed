type Phase = "auth" | "feed" | "collection" | "route";

/** Request-local wall times. Feed and collection reads can overlap. */
export class AdminTiming {
  private readonly start = performance.now();
  private readonly metrics: string[] = [];

  async measure<T>(phase: Phase, run: () => Promise<T>): Promise<T> {
    const start = performance.now();
    try {
      return await run();
    } finally {
      this.metrics.push(`mf_${phase};dur=${(performance.now() - start).toFixed(1)}`);
    }
  }

  apply(response: Response): Response {
    const total = (performance.now() - this.start).toFixed(1);
    const timed = new Response(response.body, response);
    timed.headers.append("Server-Timing", [...this.metrics, `mf_total;dur=${total}`].join(", "));
    return timed;
  }
}
