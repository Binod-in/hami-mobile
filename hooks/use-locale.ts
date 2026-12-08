import { useCallback, useEffect, useState } from "react";
import { I18nManager, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import type { Locale } from "@/lib/i18n";

const STORAGE_KEY = "hami-locale";
const SUPPORTED: Locale[] = ["en", "ne"];

function detectLocale(): Locale {
  try {
    if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.language) {
      return navigator.language.toLowerCase().startsWith("ne") ? "ne" : "en";
    }
    const tag = (I18nManager.getConstants?.().localeIdentifier ?? "") as string;
    if (tag.toLowerCase().startsWith("ne")) return "ne";
  } catch {
    // Fall through to English.
  }
  return "en";
}

/** Question language: auto-detected, user-overridable, persisted. */
export function useLocale() {
  const [locale, setLocaleState] = useState<Locale>("en");

  useEffect(() => {
    void AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (saved === "en" || saved === "ne") setLocaleState(saved);
      else setLocaleState(detectLocale());
    });
  }, []);

  const setLocale = useCallback((next: Locale) => {
    if (!SUPPORTED.includes(next)) return;
    setLocaleState(next);
    void AsyncStorage.setItem(STORAGE_KEY, next);
  }, []);

  const toggle = useCallback(() => {
    setLocaleState((current) => {
      const next: Locale = current === "en" ? "ne" : "en";
      void AsyncStorage.setItem(STORAGE_KEY, next);
      return next;
    });
  }, []);

  return { locale, setLocale, toggle };
}
