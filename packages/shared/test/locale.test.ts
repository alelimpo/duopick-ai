import { describe, expect, it } from "vitest";
import { detectLocale } from "../src";

describe("detectLocale", () => {
  it("usa il paese da IP Cloudflare quando valido", () => {
    expect(detectLocale("it", "GB")).toEqual({ lang: "it", country: "GB", currency: "GBP" });
  });
  it("usa la regione del language_code", () => {
    expect(detectLocale("pt-br", null)).toEqual({ lang: "pt", country: "BR", currency: "BRL" });
  });
  it("deduce il paese naturale della lingua", () => {
    expect(detectLocale("it", undefined)).toEqual({ lang: "it", country: "IT", currency: "EUR" });
  });
  it("ripiega su en/US per lingue non supportate", () => {
    expect(detectLocale("ru", "XX")).toEqual({ lang: "en", country: "US", currency: "USD" });
  });
  it("en senza paese → US", () => {
    expect(detectLocale("en", null).country).toBe("US");
  });
});
