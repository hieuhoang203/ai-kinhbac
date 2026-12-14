import { NextRequest } from "next/server";
import { getFulfilledResultAsync, subscribePaymentEvent } from "@/lib/payos-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orderCode: string }> }
) {
  const { orderCode: rawCode } = await context.params;
  const orderCode = Number(rawCode);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;

      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          closed = true;
        }
      };

      // If webhook already arrived (in RAM, Redis, or PostgreSQL), push immediately
      const existing = await getFulfilledResultAsync(orderCode);
      if (existing) {
        sendEvent("paid", { orderCode, status: "PAID", fulfillment: existing });
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
        return;
      }

      sendEvent("connected", { orderCode, status: "PENDING" });

      let crossInstancePoller: ReturnType<typeof setInterval> | null = null;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      let maxLifetimeTimer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (crossInstancePoller) clearInterval(crossInstancePoller);
        if (heartbeat) clearInterval(heartbeat);
        if (maxLifetimeTimer) clearTimeout(maxLifetimeTimer);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      const unsubscribe = subscribePaymentEvent(orderCode, (payload) => {
        sendEvent("paid", payload);
        cleanup();
      });

      // Cross-instance Serverless bridge: poll Redis/PostgreSQL every 2.5s so webhooks
      // handled on a different Vercel Lambda still push `paid` in real time!
      crossInstancePoller = setInterval(async () => {
        if (closed) return;
        try {
          const found = await getFulfilledResultAsync(orderCode);
          if (found) {
            sendEvent("paid", { orderCode, status: "PAID", fulfillment: found });
            cleanup();
          }
        } catch {
          // ignore transient poll errors
        }
      }, 2500);

      heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          cleanup();
        }
      }, 20_000);

      // Gracefully close before Vercel's 60s function timeout so EventSource auto-reconnects cleanly
      maxLifetimeTimer = setTimeout(() => {
        cleanup();
      }, 50_000);

      req.signal.addEventListener("abort", cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
