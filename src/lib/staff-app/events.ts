import "server-only";
import { acquireSseConnection } from "@/lib/sse-security";
import { subscribeToRestaurantEvents } from "@/lib/realtime";
import { requireStaffIdentity, type StaffIdentity } from "./auth";
import { StaffApiError } from "./errors";

export async function appEvents(request: Request, identity: StaffIdentity) {
  const lease = await acquireSseConnection(identity.access.user.id, identity.access.restaurant.id);
  if (!lease) throw new StaffApiError(429, "تعداد اتصال‌های زنده این حساب زیاد است؛ یک پنجره دیگر را ببندید.", "TOO_MANY_STREAMS");
  const encoder = new TextEncoder();
  let closeStream: (() => Promise<void>) | undefined;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let unsubscribe: (() => void | Promise<void>) | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const close = async () => {
        if (closed) return;
        closed = true;
        if (timer) clearTimeout(timer);
        await unsubscribe?.();
        await lease.release();
        request.signal.removeEventListener("abort", abort);
        try { controller.close(); } catch { /* disconnected client */ }
      };
      const abort = () => { void close(); };
      closeStream = close;
      const send = (type: string, payload: unknown) => {
        if (closed) return;
        try { controller.enqueue(encoder.encode(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`)); }
        catch { void close(); }
      };
      request.signal.addEventListener("abort", abort, { once: true });
      if (request.signal.aborted) { await close(); return; }
      try {
        unsubscribe = await subscribeToRestaurantEvents(identity.access.restaurant.id, event => {
          if (event.type !== "device.changed" && event.restaurantId === identity.access.restaurant.id) send("change", { type: event.type, entityId: event.entityId });
        });
        if (closed) { await unsubscribe(); return; }
        send("connected", { connected: true });
        const heartbeat = () => {
          timer = setTimeout(() => {
            void (async () => {
              if (closed) return;
              try {
                await requireStaffIdentity(request);
                await lease.refresh();
                send("heartbeat", { time: Date.now() });
                heartbeat();
              } catch { send("session_expired", {}); await close(); }
            })();
          }, 20_000);
        };
        heartbeat();
      } catch { await close(); }
    },
    async cancel() { await closeStream?.(); },
  });
  return new Response(body, { headers: {
    "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform",
    Connection: "keep-alive", "X-Accel-Buffering": "no",
  } });
}
