import { describe, expect, it } from "vitest";
import { SUPPORTED_LANGS } from "@duopick/shared";
import { DICTS } from "./dict";

describe("i18n", () => {
  it("ha un dizionario per ogni lingua supportata", () => {
    for (const l of SUPPORTED_LANGS) expect(DICTS[l]).toBeDefined();
  });
  it("ogni dizionario ha tutte le chiavi dell'italiano", () => {
    const keys = Object.keys(DICTS.it).sort();
    for (const l of SUPPORTED_LANGS) expect(Object.keys(DICTS[l]).sort()).toEqual(keys);
  });
  it("ogni lingua ha 4 messaggi di caricamento", () => {
    for (const l of SUPPORTED_LANGS) expect(DICTS[l].recommending).toHaveLength(4);
  });
});
