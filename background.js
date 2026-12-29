async function apiProviders({ media, id, region }, token) {
  const response = await fetch("https://api.themoviedb.org/3/" + media + "/" + id + "/watch/providers", {
    headers: { Authorization: "Bearer " + token }, credentials: "omit",
    redirect: "error", signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("TMDB API request failed");
  const data = await response.json();
  if (!data.results || typeof data.results !== "object" || Array.isArray(data.results)) throw new Error("Invalid provider response");
  const country = data.results[region];
  if (!country) return [];
  const types = { flatrate: "Subscription", free: "Free", ads: "With ads", rent: "Rent", buy: "Buy" };
  const providers = new Map();
  const logos = new Map();
  for (const [type, text] of Object.entries(types)) {
    for (const { provider_name: name, logo_path: logo } of country[type] || []) {
      if (!name) continue;
      const options = providers.get(name) || new Map();
      options.set(type, { text, paid: type === "rent" || type === "buy" });
      providers.set(name, options);
      if (!logos.has(name) && typeof logo === "string" && /^\/[\w-]+\.(?:png|jpe?g|svg|webp)$/i.test(logo)) {
        logos.set(name, "https://image.tmdb.org/t/p/w92" + logo);
      }
    }
  }
  const listingUrl = "https://www.themoviedb.org/" + media + "/" + id + "/watch?locale=" + region;
  return Array.from(providers, ([name, options]) => ({ name, service: name, region, listingUrl, logo: logos.get(name), options: [...options.values()] }));
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== "regional-watch") return;
  const { id, region } = message;
  if (!["movie", "tv"].includes(message.media) || !/^\d+$/.test(id) || !/^[A-Z]{2}$/.test(region)) return;
  (async () => {
    try {
      const { tmdbToken } = await chrome.storage.local.get("tmdbToken");
      if (tmdbToken) {
        try { reply({ providers: await apiProviders(message, tmdbToken) }); return; }
        catch { /* Continue with the existing watch-page lookup if the API is unavailable. */ }
      }
      const url = new URL("https://www.themoviedb.org/" + message.media + "/" + id + "/watch");
      url.searchParams.set("locale", region);
      url.searchParams.set("language", "en-US");
      const response = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error();
      reply({ html: await response.text() });
    } catch { reply({ error: true }); }
  })();
  return true;
});
