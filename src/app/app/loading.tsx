import { LoadingScreen } from "@/components/brand/loading-screen";

/**
 * Branded workspace loading screen (owner mock, 2026-12-14): light tiger,
 * sequenced status/chevron loader and cached daily quote, with a
 * slow-connection state after ~8s. Per-route loading files keep the
 * content-shaped skeletons once the workspace itself has loaded.
 */
export default function AppLoading() {
  return <LoadingScreen />;
}
