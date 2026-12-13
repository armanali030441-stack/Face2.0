import "server-only";
import { AppError } from "@/lib/errors";
import type { RealtimeRoomAdapter } from "@/lib/realtime/types";

let adapter: RealtimeRoomAdapter | undefined;

export function registerRealtimeAdapter(value: RealtimeRoomAdapter) {
  if (adapter) {
    throw new AppError(
      "A real-time adapter is already registered.",
      500,
      "DUPLICATE_REALTIME_ADAPTER",
    );
  }
  adapter = value;
}

export function getRealtimeAdapter() {
  if (!adapter) {
    throw new AppError(
      "No real-time provider adapter is installed.",
      503,
      "REALTIME_ADAPTER_UNAVAILABLE",
    );
  }
  return adapter;
}
