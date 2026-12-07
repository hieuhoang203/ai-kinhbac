import { NextRequest } from "next/server";
import { getFulfilledResultAsync, subscribePaymentEvent } from "@/lib/payos-server";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orderCode: string }> }
) {
  const { orderCode: rawCode } = await context.params;
  const orderCode = Number(rawCode);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      // If webhook already arrived (in RAM or Upstash Redis across serverless instances), push immediately
      const existing = await getFulfilledResultAsync(orderCode);
      if (existing) {
        sendEvent("paid", { orderCode, status: "PAID", fulfillment: existing });
        controller.close();
        return;
      }

      sendEvent("connected", { orderCode, status: "PENDING" });

      const unsubscribe = subscribePaymentEvent(orderCode, (payload) => {
        sendEvent("paid", payload);
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      });

      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          clearInterval(heartbeat);
          unsubscribe();
        }
      }, 25_000);

      req.signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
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
