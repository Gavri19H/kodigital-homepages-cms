import { DurableObject } from "cloudflare:workers";

export interface WarmEnv {
  DB: D1Database;
  D1_WARM: DurableObjectNamespace<D1Warm>;
}

const hints = ["enam", "wnam"] as const;
type Hint = (typeof hints)[number];

function logError(operation: string, hint: Hint | undefined, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.log(JSON.stringify({ evt: "d1-warm-error", hint, operation, message: message.slice(0, 200) }));
}

export class D1Warm extends DurableObject<WarmEnv> {
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const hint = url.searchParams.get("hint");
    if (request.method !== "GET" || url.pathname !== "/ensure" || (hint !== "enam" && hint !== "wnam")) {
      return new Response(null, { status: 404 });
    }

    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.put("hint", hint);
      await this.ctx.storage.setAlarm(Date.now());
    }
    return new Response(null, { status: 204 });
  }

  override async alarm(): Promise<void> {
    let hint: Hint | undefined;
    try {
      hint = await this.ctx.storage.get<Hint>("hint");
      const start = Date.now();
      const { meta } = await this.env.DB.withSession("first-unconstrained").prepare("SELECT 1").run();
      console.log(JSON.stringify({
        evt: "d1-warm",
        hint,
        served_by_region: meta.served_by_region,
        served_by_primary: meta.served_by_primary,
        ms: Date.now() - start,
      }));
    } catch (error) {
      logError("read", hint, error);
    }

    try {
      await this.ctx.storage.setAlarm(Date.now() + 30_000);
    } catch (error) {
      // The next cron tick can restore a missing alarm.
      logError("rearm", hint, error);
    }
  }
}

export default {
  fetch(_request: Request): Response {
    return new Response(null, { status: 404 });
  },

  async scheduled(_controller, env): Promise<void> {
    await Promise.all(hints.map(async hint => {
      try {
        const id = env.D1_WARM.idFromName(`warm:${hint}`);
        const stub = env.D1_WARM.get(id, { locationHint: hint });
        const response = await stub.fetch(`https://warm/ensure?hint=${hint}`);
        if (!response.ok) logError("ensure", hint, `HTTP ${response.status} ${response.statusText}`.trimEnd());
      } catch (error) {
        logError("ensure", hint, error);
      }
    }));
  },
} satisfies ExportedHandler<WarmEnv>;
