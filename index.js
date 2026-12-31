
import { Platform } from "react-native";
import { registerRootComponent } from "expo";

import { initLogger } from "./src/utils/logger";
import App from "./src/App.jsx";

initLogger();

// Les tâches en arrière-plan sont réservées aux plateformes natives.
// Le navigateur ne doit pas charger expo-background-task.
if (Platform.OS !== "web") {
    require("./src/services/notifications/backgroundNotificationTask");
}

registerRootComponent(App);
