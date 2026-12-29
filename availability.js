const watchListings = (() => {
  const cache = new Map();
  const pending = new Map();
  let generation = 0;
  const clean = value => value?.replace(/\s+/g, " ").trim() || "";

  function linkText(link) {
    const nodes = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
    const words = [];
    while (nodes.nextNode()) words.push(nodes.currentNode.textContent);
    return clean(words.join(" "));
  }

  function offerKind(value) {
    if (/\brent(?:al)?\b/i.test(value) && /\b(buy|purchase)\b/i.test(value)) return "Rent or buy";
    if (/\brent(?:al)?\b/i.test(value)) return "Rent";
    if (/\b(buy|purchase|own)\b/i.test(value)) return "Buy";
    if (/\b(subscription|subscribe|flatrate|included|prime)\b/i.test(value)) return "Subscription";
    if (/\bfree\b/i.test(value)) return "Free";
    return "";
  }

  function readOffer(a) {
    const href = a.getAttribute("href").trim();
    if (!href || href.startsWith("#")) return null;
    let url;
    try { url = new URL(href, location.origin); } catch { return null; }
    if (!["http:", "https:"].includes(url.protocol)) return null;
    const fallback = a.matches(".label");
    const caption = fallback ? "" : linkText(a);
    const evidence = [caption, a.title, a.getAttribute("aria-label"), a.className].join(" ");
    let kind = fallback ? "" : offerKind(evidence);
    // A second format in the same group may say only “HD” or “4K”.
    if (!kind && /^(SD|HD|UHD|4K)$/i.test(caption)) {
      const first = a.closest(".group")?.querySelector("a.link");
      if (first) kind = offerKind([linkText(first), first.title, first.className].join(" "));
    }
    let text = caption || (fallback ? "" : clean(a.title)) || "Watch";
    const paid = ["Rent", "Buy", "Rent or buy"].includes(kind);
    if (paid && !offerKind(text)) text = /^(SD|HD|UHD|4K)$/i.test(text) ? kind + " " + text : kind;
    if (kind === "Subscription" && (!caption || /^watch$/i.test(text))) text = "Watch with subscription";
    return { text, url: url.href, paid, fallback };
  }

  function parse(root) {
    const providers = new Map();
    for (const row of root.querySelectorAll(".services > .service")) {
      const name = clean(row.querySelector(".label .name")?.textContent)
        || clean(row.querySelector(".brand")?.getAttribute("alt"))
        || clean(row.querySelector(".label .title")?.textContent);
      if (!name || row.matches(".-empty, .-obsolete")) continue;
      const localeNode = row.querySelector(".locale");
      const locale = clean(localeNode?.textContent);
      const countryLabel = clean(locale || localeNode?.title || row.dataset.country);
      const region = countryLabel || name.match(/\s([A-Z]{2})$/)?.[1] || "";
      const label = [name, countryLabel].filter(Boolean).join(" ");
      const provider = providers.get(label) || { name: label, service: name, region, options: new Map() };
      for (const a of row.querySelectorAll("a.link[href], a.label[href], .options a[href]")) {
        const offer = readOffer(a);
        if (offer) provider.options.set([offer.fallback, offer.text, offer.url].join("|"), offer);
      }
      providers.set(label, provider);
    }
    return Array.from(providers.values(), ({ name, service, region, options }) => {
      const all = [...options.values()];
      const offers = all.filter(option => !option.fallback);
      return { name, service, region, options: offers.length ? offers : all };
    });
  }

  function inRegion(providers, region) {
    if (!region) return providers;
    const country = watchPrefs.country.of(region).toUpperCase();
    return providers.filter(provider => {
      const label = provider.region.toUpperCase();
      return label === region || label === country || (region === "GB" && ["UK", "GREAT BRITAIN"].includes(label));
    });
  }

  async function fetchListings(slug) {
    const path = "/csi/film/" + slug + "/availability/?esiAllowUser=true&esiAllowCountry=true";
    const response = await fetch(path, { signal: AbortSignal.timeout(12000), credentials: "same-origin" });
    if (!response.ok) throw new Error("Availability request failed");
    const html = new DOMParser().parseFromString(await response.text(), "text/html");
    const panel = html.querySelector(".watch-panel, #watch, .services");
    if (!panel) throw new Error("Unrecognized availability response");
    return parse(html);
  }

  async function regionalListings(slug, region) {
    let page = document;
    if (location.pathname.replace(/\/$/, "") !== "/film/" + slug) {
      const response = await fetch("/film/" + slug + "/", { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error("Film lookup failed");
      page = new DOMParser().parseFromString(await response.text(), "text/html");
    }
    const reference = page.querySelector('a[href*="themoviedb.org/movie/"], a[href*="themoviedb.org/tv/"]')
      ?.getAttribute("href")?.match(/themoviedb\.org\/(movie|tv)\/(\d+)/);
    const media = page.body.dataset.tmdbType || reference?.[1];
    const id = page.body.dataset.tmdbId || reference?.[2];
    if (!id || !media) throw new Error("Missing TMDB reference");
    const listingUrl = "https://www.themoviedb.org/" + media + "/" + id + "/watch?locale=" + encodeURIComponent(region);
    try {
      const result = await chrome.runtime.sendMessage({ type: "regional-watch", media, id, region });
      if (Array.isArray(result?.providers)) return result.providers;
      if (!result?.html) throw new Error("Regional lookup failed");
      return parseRegional(result.html, region);
    } catch (error) {
      error.listingUrl = listingUrl;
      throw error;
    }
  }

  function parseRegional(html, region) {
    const root = new DOMParser().parseFromString(html, "text/html");
    if (root.querySelector(".no_offers") && !root.querySelector(".ott_provider .providers a[href]")) return [];
    if (!root.querySelector("#ott_country_filter")) throw new Error("Unknown listing format");
    const providers = new Map();
    let verified = false;
    for (const a of root.querySelectorAll(".ott_provider .providers a[href]")) {
      const url = new URL(a.href, "https://www.themoviedb.org");
      if (url.origin !== "https://click.justwatch.com" || url.searchParams.get("uct_country")?.toUpperCase() !== region) continue;
      verified = true;
      const label = a.getAttribute("aria-label") || "";
      const name = label.slice(label.lastIndexOf(" on ") + 4).trim();
      const text = clean(a.closest(".ott_provider").querySelector("h3")?.textContent);
      if (!label.includes(" on ") || !name || !text) continue;
      const options = providers.get(name) || new Map();
      if (!options.has(text)) options.set(text, { text, url: url.href, paid: /rent|buy|purchase/i.test(text) });
      providers.set(name, options);
    }
    if (!verified && root.querySelector(".ott_provider .providers a[href]")) throw new Error("Country could not be verified");
    return Array.from(providers, ([name, options]) => ({ name, service: name, options: [...options.values()] }));
  }

  async function load(slug, region) {
    if (!region) return fetchListings(slug);
    try {
      return await regionalListings(slug, region);
    } catch (lookupError) {
      let listings;
      try { listings = await get(slug); }
      catch { throw lookupError; }
      const matches = inRegion(listings, region);
      if (!listings.length || matches.length) return matches.map(provider => ({ ...provider, partial: true, listingUrl: lookupError.listingUrl }));
      throw lookupError;
    }
  }

  function cached(slug, region) {
    const entry = cache.get([generation, slug, region].join("|"));
    return entry && entry.until > Date.now() ? entry.providers : undefined;
  }

  async function get(slug, region = "") {
    const key = [generation, slug, region].join("|");
    const known = cached(slug, region);
    if (known) return known;
    if (pending.has(key)) return pending.get(key);
    const request = load(slug, region);
    pending.set(key, request);
    try {
      const providers = await request;
      if (cache.size >= 150) cache.delete(cache.keys().next().value);
      cache.set(key, { providers, until: Date.now() + 600000 });
      return providers;
    } finally {
      pending.delete(key);
    }
  }
  function invalidate() { generation++; cache.clear(); }
  return { get, cached, parse, inRegion, invalidate };
})();
