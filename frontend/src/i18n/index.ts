import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import de from "./de.json";
import en from "./en.json";

export type Language = "de" | "en";

export function browserLanguage(languages: readonly string[]): Language {
  for (const language of languages) {
    const primary = language.slice(0, 2).toLowerCase();
    if (primary === "de" || primary === "en") return primary;
  }
  return "de";
}

void i18n.use(initReactI18next).init({
  resources: { de: { translation: de }, en: { translation: en } },
  lng: browserLanguage(navigator.languages),
  fallbackLng: "de",
  interpolation: { escapeValue: false },
});

document.documentElement.lang = i18n.language;
i18n.on("languageChanged", (language) => {
  document.documentElement.lang = language;
});

export default i18n;
