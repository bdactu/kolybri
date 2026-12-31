
import { useEffect } from "react";

export function useNotificationLifecycle(): void {
    useEffect(() => {
        // Les notifications natives et les tâches en arrière-plan
        // seront désactivées sur la version Web.
        return undefined;
    }, []);
}
