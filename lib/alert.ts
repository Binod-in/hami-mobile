import { Alert, Platform } from "react-native";

export type AlertButton = {
  text: string;
  style?: "cancel" | "destructive" | "default";
  onPress?: () => void;
};

/**
 * Cross-platform alert. React Native's Alert is a silent no-op on web, which
 * made every confirmation and error message vanish in the web build — so on
 * web this maps to window.alert (info) and window.confirm (cancel/action).
 * Native behaviour is unchanged.
 */
export function showAlert(title: string, message: string, buttons?: AlertButton[]): void {
  if (Platform.OS !== "web") {
    Alert.alert(title, message, buttons);
    return;
  }
  if (typeof window === "undefined") return;
  if (!buttons || buttons.length === 0) {
    window.alert(`${title}\n\n${message}`);
    return;
  }
  const cancel = buttons.find((button) => button.style === "cancel");
  const action = buttons.find((button) => button.style !== "cancel");
  if (window.confirm(`${title}\n\n${message}`)) action?.onPress?.();
  else cancel?.onPress?.();
}
