import { createContext, useContext, type ReactNode } from "react";
import { DICTS, type Dict } from "./dict";
import type { Lang } from "@duopick/shared";

type StringKeys = { [K in keyof Dict]: Dict[K] extends string ? K : never }[keyof Dict];

export interface I18n {
  lang: Lang;
  d: Dict;
  t: (key: StringKeys, vars?: Record<string, string | number>) => string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const d = DICTS[lang] ?? DICTS.en;
  const t: I18n["t"] = (key, vars) =>
    (d[key] as string).replace(/\{(\w+)\}/g, (_, k) => String(vars?.[k] ?? ""));
  return <Ctx.Provider value={{ lang, d, t }}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n outside provider");
  return v;
}
