const watchListings = (() => {
  const cache = new Map();
  const pending = new Map();
  let generation = 0;
  const clean = value => value?.replace(/\s+/g, " ").trim() || "";
  const logoHosts = /^(?:[\w-]+\.ltrbxd\.com|images\.justwatch\.com|image\.tmdb\.org|media\.themoviedb\.org)$/;

  function logoUrl(value, base) {
    try {
      const url = new URL(value?.trim() || "", base);
      return url.protocol === "https:" && logoHosts.test(url.hostname) ? url.href : "";
    } catch { return ""; }
  }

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
      const provider = providers.get(label) || { name: label, service: name, region, logo: logoUrl(row.querySelector(".brand img")?.getAttribute("src"), location.origin), options: new Map() };
      for (const a of row.querySelectorAll("a.link[href], a.label[href], .options a[href]")) {
        const offer = readOffer(a);
        if (offer) provider.options.set([offer.fallback, offer.text, offer.url].join("|"), offer);
      }
      providers.set(label, provider);
    }
    return Array.from(providers.values(), ({ name, service, region, logo, options }) => {
      const all = [...options.values()];
      const offers = all.filter(option => !option.fallback);
      return { name, service, region, logo, options: offers.length ? offers : all };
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

  // Letterboxd's compact panel is a curated subset of services, which can differ per account. Its "All services"
  // link names the film (productionUID) and its JustWatch link the visitor's country, for the full list.
  async function fetchPanel(slug) {
    const path = "/csi/film/" + slug + "/availability/?esiAllowUser=true&esiAllowCountry=true";
    const response = await fetch(path, { signal: AbortSignal.timeout(12000), credentials: "same-origin" });
    if (!response.ok) throw new Error("Availability request failed");
    const html = new DOMParser().parseFromString(await response.text(), "text/html");
    const panel = html.querySelector(".watch-panel, #watch, .services");
    if (!panel) throw new Error("Unrecognized availability response");
    let uid = "";
    try { uid = new URL(html.querySelector(".js-film-availability-link[data-url]").dataset.url, location.origin).searchParams.get("productionUID") || ""; } catch { /* No full list. */ }
    const site = html.querySelector("a.jw-branding[href]")?.getAttribute("href")?.match(/^https:\/\/www\.justwatch\.com\/([a-z]{2})\//)?.[1].toUpperCase();
    return { providers: parse(html), uid, country: site === "UK" ? "GB" : site || "" };
  }

  const offerTypes = new Map([["flatrate", "Play"], ["stream", "Play"], ["free", "Free"], ["ads", "Free"], ["rent", "Rent"], ["buy", "Buy"]]);
  // Every service JustWatch lists for the film in one country, as in Letterboxd's "All services" window.
  async function fullListings(uid, region) {
    const locale = watchPrefs.alpha3.get(region);
    if (!/^film:\d+$/.test(uid) || !locale) throw new Error("Full listings unavailable");
    const path = "/s/production-availabilities?productionUID=" + encodeURIComponent(uid) + "&locale=" + locale;
    const response = await fetch(path, { signal: AbortSignal.timeout(12000), credentials: "same-origin", headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("Availability request failed");
    const data = await response.json();
    if (!data?.best || typeof data.best !== "object") throw new Error("Unrecognized availability response");
    const providers = new Map();
    for (const format of ["best", "hd", "sd", "4k"]) {
      for (const type of ["stream", "rent", "buy"]) {
        const entries = data[format]?.[type];
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
          const name = clean(typeof entry?.name === "string" ? entry.name : "");
          const text = offerTypes.get(entry?.type);
          if (!name || !text || entry.locale !== locale || typeof entry.viewUrl !== "string") continue;
          let url;
          try { url = new URL(entry.viewUrl, location.origin); } catch { continue; }
          if (!["http:", "https:"].includes(url.protocol)) continue;
          const logo = typeof entry.icon === "string" ? logoUrl(entry.icon, location.origin) : "";
          const provider = providers.get(name) || { name, service: name, region, logo, options: new Map() };
          if (!provider.options.has(text)) provider.options.set(text, { text, url: url.href, paid: text === "Rent" || text === "Buy" });
          providers.set(name, provider);
        }
      }
    }
    return Array.from(providers.values(), provider => ({ ...provider, options: [...provider.options.values()] }));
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
    const logos = new Map();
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
      if (!logos.get(name)) logos.set(name, logoUrl(a.querySelector("img")?.getAttribute("src"), "https://www.themoviedb.org"));
    }
    if (!verified && root.querySelector(".ott_provider .providers a[href]")) throw new Error("Country could not be verified");
    return Array.from(providers, ([name, options]) => ({ name, service: name, logo: logos.get(name), options: [...options.values()] }));
  }

  async function load(slug, region) {
    if (!region) {
      const { providers, uid, country } = await panel(slug);
      try {
        const full = await fullListings(uid, country);
        const listed = new Set(full.map(provider => watchPrefs.key(provider.service)));
        // The full list replaces the panel's rows for the visitor's country; other countries' rows stay.
        return [...full, ...providers.filter(provider => !(inRegion([provider], country).length && listed.has(watchPrefs.key(provider.service))))];
      } catch { return providers; }
    }
    let full;
    try {
      full = await fullListings((await panel(slug)).uid, region);
      if (full.length) return full;
    } catch { /* Try TMDB, then the panel's rows for the region. */ }
    try {
      return await regionalListings(slug, region);
    } catch (lookupError) {
      let listings;
      try { listings = await get(slug); }
      catch { if (full) return full; throw lookupError; }
      const matches = inRegion(listings, region);
      if (matches.length) return matches.map(provider => ({ ...provider, partial: true, listingUrl: lookupError.listingUrl }));
      if (full || !listings.length) return [];
      throw lookupError;
    }
  }

  // One row per service and region, named as in watchPrefs.services (e.g. Amazon Video, Amazon Prime Video
  // and its ad tier are all one "Amazon Prime Video" row; "Netflix Standard with Ads" is shown as Netflix).
  // If any listing can be watched without paying extra, only that is shown instead of rent or buy.
  // `logos` lists logo URLs to try in order: the service's fixed logo, then the listings' own (ad-free first).
  function combine(providers) {
    const names = new Map(watchPrefs.services.map(name => [watchPrefs.key(name), name]));
    const groups = new Map();
    for (const provider of providers) {
      const key = watchPrefs.key(provider.service) + "|" + (provider.region || "");
      groups.set(key, [...(groups.get(key) || []), provider]);
    }
    const included = option => !option.paid && !option.fallback;
    const adTier = row => watchPrefs.plain(row.service) !== row.service;
    const named = (row, options, rows) => {
      const service = names.get(watchPrefs.key(row.service)) || watchPrefs.plain(row.service);
      const name = row.name.startsWith(row.service) ? service + row.name.slice(row.service.length) : row.name;
      const own = [...rows].sort((a, b) => Number(adTier(a)) - Number(adTier(b))).map(r => r.logo);
      const logos = [...new Set([watchPrefs.logos.get(watchPrefs.brand(row.service)), ...own].map(url => logoUrl(url)).filter(Boolean))];
      return { ...row, service, name, options, logos };
    };
    return Array.from(groups.values(), rows => {
      const watch = rows.filter(row => row.options.some(included)).sort((a, b) => Number(adTier(a)) - Number(adTier(b)))[0];
      if (watch) return named(watch, [watch.options.find(included)], rows);
      if (rows.length === 1) return named(rows[0], rows[0].options, rows);
      const paid = rows.filter(row => row.options.some(option => option.paid));
      const kept = paid.length ? paid : rows;
      const options = kept.flatMap(row => row.options).filter(option => !paid.length || option.paid);
      return named(kept[0], [...new Map(options.map(option => [option.text + "|" + option.url, option])).values()], rows);
    });
  }

  function cached(slug, region) {
    const entry = cache.get([generation, slug, region].join("|"));
    return entry && entry.until > Date.now() ? entry.value : undefined;
  }

  function remember(parts, loader) {
    const key = [generation, ...parts].join("|");
    const entry = cache.get(key);
    if (entry && entry.until > Date.now()) return Promise.resolve(entry.value);
    if (pending.has(key)) return pending.get(key);
    const request = loader().then(value => {
      if (cache.size >= 150) cache.delete(cache.keys().next().value);
      cache.set(key, { value, until: Date.now() + 600000 });
      return value;
    }).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  }
  function panel(slug) { return remember([slug, "#panel"], () => fetchPanel(slug)); }
  function get(slug, region = "") { return remember([slug, region], () => load(slug, region)); }
  function invalidate() { generation++; cache.clear(); }
  return { get, cached, parse, inRegion, combine, invalidate };
})();
