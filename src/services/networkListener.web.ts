
import { onlineManager } from "@tanstack/react-query";
import { useNetworkStore } from "@/hooks/useNetworkStore";

let initialized = false;

function updateNetworkStatus() {
    const isOnline =
        typeof navigator !== "undefined" ? navigator.onLine : true;

    onlineManager.setOnline(isOnline);

    useNetworkStore.getState().setActiveNetworkStatus({
        isConnected: isOnline,
        isInternetReachable: isOnline,
        type: isOnline ? "web" : "none",
        inAirplaneMode: null,
    });
}

export async function initNetworkListeners(): Promise<void> {
    if (initialized || typeof window === "undefined") {
        return;
    }

    initialized = true;

    updateNetworkStatus();

    window.addEventListener("online", updateNetworkStatus);
    window.addEventListener("offline", updateNetworkStatus);
}

export function teardownNetworkListeners(): void {
    if (!initialized || typeof window === "undefined") {
        return;
    }

    window.removeEventListener("online", updateNetworkStatus);
    window.removeEventListener("offline", updateNetworkStatus);

    initialized = false;
}
