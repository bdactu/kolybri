
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { Appearance, Platform } from "react-native";

import RootProviders from "./provider";
import AuthNavigator from "./router/AuthNavigator";

import { fonts } from "assets/fonts/fonts";
import { useThemeStore } from "./hooks/useThemeStore";

import {
    initNetworkListeners,
    teardownNetworkListeners,
} from "./services/networkListener";

import { useNotificationLifecycle } from "./services/notifications/useNotificationLifecycle";

import WhatsNewModal from "./components/modal/WhatsNewModal";
import { useWhatsNew } from "./hooks/useWhatsNew";
import { UpdateNotifier } from "./updates/components/UpdateNotifer";

if (Platform.OS !== "web") {
    SplashScreen.preventAutoHideAsync().catch(() => undefined);
}

function WhatsNewHost() {
    const { item, dismiss } = useWhatsNew();

    return <WhatsNewModal item={item} dismiss={dismiss} />;
}

export default function App() {
    const [fontLoaded, fontError] = useFonts(fonts);

    const setSystemTheme = useThemeStore(
        (state) => state.setSystemTheme
    );

    useNotificationLifecycle();

    useEffect(() => {
        const subscription = Appearance.addChangeListener(
            ({ colorScheme }) => {
                setSystemTheme(colorScheme ?? "dark");
            }
        );

        return () => subscription.remove();
    }, [setSystemTheme]);

    useEffect(() => {
        initNetworkListeners();

        return () => {
            teardownNetworkListeners();
        };
    }, []);

    useEffect(() => {
        if (__DEV__ && Platform.OS !== "web") {
            const { setupDevMenu } = require("./mock/guest/setupDevMenu");

            setupDevMenu();
        }
    }, []);

    useEffect(() => {
        if (fontLoaded || fontError) {
            if (Platform.OS !== "web") {
                SplashScreen.hideAsync().catch(() => undefined);
            }
        }
    }, [fontLoaded, fontError]);

    if (!fontLoaded && !fontError) {
        return null;
    }

    return (
        <RootProviders>
            <UpdateNotifier />
            <WhatsNewHost />
            <AuthNavigator />
        </RootProviders>
    );
}
