/**
 * Link di ricerca pre-filtrati per marketplace senza API (o come alternativa
 * all'annuncio eBay) e per i negozi del nuovo, con tag di affiliazione dove configurati.
 * NB: i formati URL sono quelli pubblici dei siti; vanno ricontrollati periodicamente.
 */
import type { MarketplaceLink } from "@duopick/shared";
import type { Bindings } from "../env";

const q = encodeURIComponent;
const slug = (s: string) => encodeURIComponent(s.trim().toLowerCase().replace(/\s+/g, "-"));

type Builder = (query: string) => string;

const VINTED_TLD: Record<string, string> = {
  IT: "it", FR: "fr", ES: "es", DE: "de", AT: "at", BE: "be", NL: "nl", PL: "pl", PT: "pt", IE: "ie", GB: "co.uk",
};

const EBAY_DOMAIN: Record<string, string> = {
  IT: "ebay.it", DE: "ebay.de", FR: "ebay.fr", ES: "ebay.es", AT: "ebay.at", BE: "befr.ebay.be", NL: "ebay.nl",
  IE: "ebay.ie", GB: "ebay.co.uk", CH: "ebay.ch", PL: "ebay.pl", US: "ebay.com", CA: "ebay.ca", AU: "ebay.com.au",
};

/** Rotation id eBay Partner Network per marketplace (necessari per tracciare i link di ricerca). */
const EPN_ROTATION: Record<string, string> = {
  US: "711-53200-19255-0", IT: "724-53478-19255-0", DE: "707-53477-19255-0", FR: "709-53476-19255-0",
  ES: "1185-53479-19255-0", GB: "710-53481-19255-0", AU: "705-53470-19255-0", CA: "706-53473-19255-0",
  AT: "5221-53469-19255-0", BE: "1553-53471-19255-0", CH: "5222-53480-19255-0", IE: "5282-53468-19255-0",
  NL: "1346-53482-19255-0", PL: "4908-226936-19255-0",
};

const AMAZON_DOMAIN: Record<string, string> = {
  IT: "amazon.it", DE: "amazon.de", AT: "amazon.de", CH: "amazon.de", FR: "amazon.fr", BE: "amazon.com.be",
  ES: "amazon.es", PT: "amazon.es", NL: "amazon.nl", PL: "amazon.pl", GB: "amazon.co.uk", IE: "amazon.co.uk",
  US: "amazon.com", CA: "amazon.ca", AU: "amazon.com.au", BR: "amazon.com.br", MX: "amazon.com.mx",
};

const BACKMARKET_LOCALE: Record<string, [domain: string, path: string]> = {
  IT: ["backmarket.it", "it-it"], FR: ["backmarket.fr", "fr-fr"], ES: ["backmarket.es", "es-es"],
  DE: ["backmarket.de", "de-de"], AT: ["backmarket.at", "de-at"], BE: ["backmarket.be", "fr-be"],
  NL: ["backmarket.nl", "nl-nl"], PT: ["backmarket.pt", "pt-pt"], GB: ["backmarket.co.uk", "en-gb"],
  IE: ["backmarket.ie", "en-ie"], US: ["backmarket.com", "en-us"],
};

/** Marketplace locali dell'usato per paese (oltre a eBay, aggiunto a parte). */
const LOCAL_USED: Record<string, [name: string, build: Builder][]> = {
  IT: [["Subito", (s) => `https://www.subito.it/annunci-italia/vendita/usato/?q=${q(s)}`]],
  ES: [["Wallapop", (s) => `https://es.wallapop.com/app/search?keywords=${q(s)}`]],
  FR: [["Leboncoin", (s) => `https://www.leboncoin.fr/recherche?text=${q(s)}`]],
  DE: [["Kleinanzeigen", (s) => `https://www.kleinanzeigen.de/s-${slug(s)}/k0`]],
  AT: [["willhaben", (s) => `https://www.willhaben.at/iad/kaufen-und-verkaufen/marktplatz?keyword=${q(s)}`]],
  NL: [["Marktplaats", (s) => `https://www.marktplaats.nl/q/${q(s)}/`]],
  BE: [["2dehands", (s) => `https://www.2dehands.be/q/${q(s)}/`]],
  PL: [["OLX", (s) => `https://www.olx.pl/oferty/q-${slug(s)}/`]],
  PT: [["OLX", (s) => `https://www.olx.pt/ads/q-${slug(s)}/`]],
  GB: [["Gumtree", (s) => `https://www.gumtree.com/search?search_category=all&q=${q(s)}`]],
  CH: [["Ricardo", (s) => `https://www.ricardo.ch/de/s/${q(s)}`]],
  US: [["OfferUp", (s) => `https://offerup.com/search?q=${q(s)}`]],
  CA: [["Kijiji", (s) => `https://www.kijiji.ca/b-canada/${slug(s)}/k0l0`]],
  AU: [["Gumtree", (s) => `https://www.gumtree.com.au/s-${slug(s)}/k0`]],
  BR: [
    ["Mercado Livre", (s) => `https://lista.mercadolivre.com.br/${slug(s)}`],
    ["OLX", (s) => `https://www.olx.com.br/brasil?q=${q(s)}`],
  ],
  MX: [["Mercado Libre", (s) => `https://listado.mercadolibre.com.mx/${slug(s)}`]],
};

const ELECTRONICS_RE =
  /phone|smartphone|laptop|notebook|tablet|ipad|console|computer|pc|headphone|earbud|watch|camera|tv|monitor|electronic|audio|speaker|gpu|macbook/i;

function amazonTag(env: Pick<Bindings, "AMAZON_TAGS">, country: string): string | undefined {
  if (!env.AMAZON_TAGS) return undefined;
  try {
    return (JSON.parse(env.AMAZON_TAGS) as Record<string, string>)[country];
  } catch {
    return undefined;
  }
}

export function ebaySearchUrl(env: Pick<Bindings, "EBAY_CAMPAIGN_ID">, country: string, query: string, used: boolean): LinkWithMeta | null {
  const domain = EBAY_DOMAIN[country];
  if (!domain) return null;
  const host = domain.startsWith("befr.") ? domain : `www.${domain}`;
  const u = new URL(`https://${host}/sch/i.html`);
  u.searchParams.set("_nkw", query);
  u.searchParams.set("LH_ItemCondition", used ? "3000" : "1000");
  const rot = EPN_ROTATION[country];
  const affiliate = Boolean(env.EBAY_CAMPAIGN_ID && rot);
  if (affiliate) {
    u.searchParams.set("mkcid", "1");
    u.searchParams.set("mkrid", rot!);
    u.searchParams.set("siteid", "0");
    u.searchParams.set("campid", env.EBAY_CAMPAIGN_ID!);
    u.searchParams.set("toolid", "10001");
    u.searchParams.set("mkevt", "1");
  }
  return { name: "eBay", url: u.toString(), affiliate };
}

export type LinkWithMeta = MarketplaceLink & { affiliate: boolean };

export function usedLinks(env: Pick<Bindings, "EBAY_CAMPAIGN_ID">, country: string, query: string, category: string): LinkWithMeta[] {
  const out: LinkWithMeta[] = [];
  const ebay = ebaySearchUrl(env, country, query, true);
  if (ebay) out.push(ebay);
  for (const [name, build] of LOCAL_USED[country] ?? []) out.push({ name, url: build(query), affiliate: false });
  const vinted = VINTED_TLD[country];
  if (vinted) out.push({ name: "Vinted", url: `https://www.vinted.${vinted}/catalog?search_text=${q(query)}`, affiliate: false });
  const bm = BACKMARKET_LOCALE[country];
  if (bm && ELECTRONICS_RE.test(`${category} ${query}`)) {
    out.push({ name: "Back Market", url: `https://www.${bm[0]}/${bm[1]}/search?q=${q(query)}`, affiliate: false });
  }
  out.push({ name: "Facebook Marketplace", url: `https://www.facebook.com/marketplace/search/?query=${q(query)}`, affiliate: false });
  return out;
}

export function newLinks(env: Pick<Bindings, "AMAZON_TAGS">, country: string, lang: string, query: string): LinkWithMeta[] {
  const out: LinkWithMeta[] = [];
  const amz = AMAZON_DOMAIN[country];
  if (amz) {
    const tag = amazonTag(env, country);
    out.push({ name: "Amazon", url: `https://www.${amz}/s?k=${q(query)}${tag ? `&tag=${q(tag)}` : ""}`, affiliate: Boolean(tag) });
  }
  if (country === "IT") out.push({ name: "Trovaprezzi", url: `https://www.trovaprezzi.it/categoria.aspx?libera=${q(query)}&id=-1`, affiliate: false });
  if (country === "DE" || country === "AT") {
    out.push({ name: "idealo", url: `https://www.idealo.${country.toLowerCase()}/preisvergleich/MainSearchProductCategory.html?q=${q(query)}`, affiliate: false });
  }
  out.push({
    name: "Google Shopping",
    url: `https://www.google.com/search?tbm=shop&q=${q(query)}&gl=${country.toLowerCase()}&hl=${lang}`,
    affiliate: false,
  });
  return out;
}
