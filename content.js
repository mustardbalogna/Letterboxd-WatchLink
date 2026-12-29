(async () => {
  const prefs = await chrome.storage.local.get(watchPrefs.defaults);
  let refreshFilm;
  let sourceVersion = 0;
  const filmPath = /^\/film\/([\w%-]+)\/?$/i;
  const tileSelector = '[data-item-link^="/film/"], [data-film-slug], .film-poster, .poster-container, .poster, a[href*="/film/"]';
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  };

  function poster(target) {
    const tile = target.closest?.(tileSelector);
    if (!tile) return null;
    const data = tile.closest('[data-item-link], [data-film-slug]') || tile.querySelector('[data-item-link], [data-film-slug]') || tile;
    const link = tile.closest("a[href]") || tile.querySelector('a[href*="/film/"]');
    if (data === tile && tile.matches("a") && !tile.querySelector("img") && !tile.closest(".poster, .film-poster, .poster-container")) return null;
    const path = data.dataset.itemLink || (data.dataset.filmSlug && "/film/" + data.dataset.filmSlug + "/") || link?.pathname;
    const slug = path?.match(filmPath)?.[1];
    if (!slug) return null;
    return { tile: data, slug, title: data.dataset.itemName || data.querySelector("img")?.alt || slug.replaceAll("-", " ") };
  }

  function box(title, floating) {
    const section = el("section");
    section.className = "lb-watch-links " + (floating ? "lb-watch-float" : "lb-watch-inline");
    section.setAttribute("aria-label", "Streaming services");
    const header = el("header");
    header.append(el("h3", "Where to watch"));
    if (floating) header.append(el("p", title));
    const body = el("div", "Checking availability…");
    body.className = "lb-watch-body";
    body.setAttribute("aria-live", "polite");
    section.append(header, body);
    return { section, body };
  }

  // Tries each logo URL in turn; falls back to the service's initial if none load.
  function logo(provider, name) {
    const initial = () => {
      const badge = el("span", (name || "?").trim().charAt(0).toUpperCase());
      badge.className = "lb-watch-logo";
      badge.setAttribute("aria-hidden", "true");
      return badge;
    };
    const urls = [...(provider.logos || [])];
    if (!urls.length) return initial();
    const img = el("img");
    img.className = "lb-watch-logo";
    img.alt = "";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.onerror = () => {
      if (urls.length) img.src = urls.shift();
      else img.replaceWith(initial());
    };
    img.src = urls.shift();
    return img;
  }

  function render(body, providers) {
    providers = watchListings.combine(providers);
    body.replaceChildren();
    const regionName = prefs.region && watchPrefs.country.of(prefs.region);
    if (!providers.length) body.textContent = "No services listed for " + (regionName || "this region") + ".";
    const selected = new Set((prefs.favorites[prefs.region] || []).map(watchPrefs.key));
    const favorite = provider => selected.has(watchPrefs.key(provider.service));
    const ordered = [...providers].sort((a, b) => Number(favorite(b)) - Number(favorite(a)));
    const allSameRegion = providers.length && providers[0].region && providers.every(p => p.region === providers[0].region);
    const footerRegion = regionName || (allSameRegion ? providers[0].region : "");
    let previousGroup;
    for (const provider of ordered) {
      const group = favorite(provider) ? "Your services" : "Other services";
      if (group !== previousGroup && favorite(ordered[0])) {
        const heading = el("h4", group);
        heading.className = "lb-watch-group";
        body.append(heading);
      }
      previousGroup = group;
      const row = el("div");
      row.className = "lb-watch-row";
      const service = el("div");
      service.className = "lb-watch-name";
      const suffix = " " + provider.region;
      const name = provider.region && provider.service.endsWith(suffix) ? provider.service.slice(0, -suffix.length) : provider.service;
      const label = name || provider.name;
      const strong = el("strong", label);
      strong.title = label;
      service.append(logo(provider, label), strong);
      if (!footerRegion && provider.region) {
        const locale = el("span", provider.region);
        locale.className = "lb-watch-locale";
        service.append(locale);
      }
      if (favorite(provider)) row.classList.add("lb-watch-favorite");
      row.append(service);
      const links = el("span");
      links.className = "lb-watch-actions";
      for (const { text, url, paid } of provider.options) {
        if (!url) {
          const label = el("span", text);
          if (paid) label.className = "lb-watch-paid";
          links.append(label);
          continue;
        }
        const a = el("a", text);
        if (paid) a.className = "lb-watch-paid";
        a.href = url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.setAttribute("aria-label", provider.name + " — " + text + " (opens in a new tab)");
        links.append(a);
      }
      row.append(links);
      body.append(row);
    }
    if (providers.length) {
      const source = providers[0].partial ? "Limited Letterboxd listings" : "JustWatch";
      body.append(el("small", footerRegion ? footerRegion + " · " + source : "Letterboxd · JustWatch"));
      if (providers[0].listingUrl) addCatalogueLink(body, providers[0].listingUrl, regionName);
    }
  }

  function addCatalogueLink(body, url, regionName) {
    const link = el("a", "View listings for " + regionName + " on TMDB ↗");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const line = el("div");
    line.append(link);
    body.append(line);
  }

  async function fill(body, slug, live = () => null) {
    const region = prefs.region;
    const version = sourceVersion;
    const current = live;
    const existing = current();
    if (existing) render(body, existing);
    try {
      const providers = await watchListings.get(slug, region);
      if (region === prefs.region && version === sourceVersion) render(body, providers.length ? providers : current() || providers);
    } catch (error) {
      if (region !== prefs.region || version !== sourceVersion) return;
      const updated = current();
      if (updated?.length) {
        render(body, region ? updated.map(provider => ({ ...provider, partial: true, listingUrl: error.listingUrl })) : updated);
        return;
      }
      const retry = el("button", "Retry");
      retry.type = "button";
      retry.onclick = () => {
        body.textContent = "Checking availability…";
        fill(body, slug, live);
      };
      const where = region ? " for " + watchPrefs.country.of(region) : "";
      body.replaceChildren("Couldn’t load streaming services" + where + ". ", retry);
      if (region && error.listingUrl) addCatalogueLink(body, error.listingUrl, watchPrefs.country.of(region));
    }
  }

  let active, card, opening, closing;
  function hide() {
    clearTimeout(opening);
    clearTimeout(closing);
    card?.remove();
    card = active = null;
  }
  function place() {
    if (!card) return;
    const rect = active.tile.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight || !active.tile.isConnected) return hide();
    const w = card.offsetWidth, h = card.offsetHeight;
    const left = rect.right + w + 8 <= innerWidth ? rect.right + 5 : rect.left - w - 5;
    card.style.left = Math.max(6, Math.min(innerWidth - w - 6, left)) + "px";
    card.style.top = Math.max(6, Math.min(innerHeight - h - 6, rect.top)) + "px";
  }
  function enter(event) {
    if (event.pointerType === "touch") return;
    if (card?.contains(event.target)) { clearTimeout(closing); return; }
    const film = poster(event.target);
    if (!film) return;
    clearTimeout(closing);
    if (active?.tile === film.tile && active.slug === film.slug) return;
    hide();
    active = film;
    const region = prefs.region;
    const { section, body } = box(film.title, true);
    function show() {
      if (active !== film || region !== prefs.region || section.isConnected) return;
      card = section;
      document.body.append(card);
      place();
    }
    const known = watchListings.cached(film.slug, region);
    if (known) {
      render(body, known);
      show();
      return;
    }
    opening = setTimeout(async () => {
      // Give a quick lookup time to finish before painting a loading message.
      const loading = setTimeout(show, 450);
      await fill(body, film.slug);
      clearTimeout(loading);
      show();
      if (card === section) place();
    }, 75);
  }
  function leave(event) {
    if (!active) return;
    const next = event.relatedTarget;
    if (next instanceof Node && (active.tile.contains(next) || card?.contains(next))) return;
    if (!card) return hide();
    clearTimeout(closing);
    closing = setTimeout(hide, 240);
  }
  document.addEventListener("pointerover", enter);
  document.addEventListener("pointerout", leave);
  document.addEventListener("focusin", enter);
  document.addEventListener("focusout", leave);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && active) hide();
    if (e.key === "Tab" && !e.shiftKey && card && active.tile.contains(document.activeElement)) {
      const first = card.querySelector("a,button");
      if (first) { e.preventDefault(); first.focus(); }
    }
  });
  window.addEventListener("scroll", place, true);
  window.addEventListener("resize", place);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.tmdbToken) { sourceVersion++; watchListings.invalidate(); }
    for (const key of Object.keys(watchPrefs.defaults)) {
      if (changes[key]) prefs[key] = changes[key].newValue ?? watchPrefs.defaults[key];
    }
    refreshFilm?.();
    if (active && !card) hide();
    if (active && card) {
      const body = card.querySelector(".lb-watch-body");
      body.textContent = "Checking availability…";
      fill(body, active.slug).finally(place);
    }
  });

  const slug = location.pathname.match(filmPath)?.[1];
  if (!slug) return;
  const { section, body } = box("", false);
  const panelSelector = '.watch-panel, [data-on-load="csi-availability"]';
  const trailerSelector = ".watch-panel .js-watch-panel-trailer a[href]";
  const trailer = el("button", "Trailer");
  trailer.type = "button";
  trailer.className = "lb-watch-trailer";
  trailer.onclick = () => document.querySelector(trailerSelector)?.click();
  section.querySelector("header").append(trailer);
  function syncTrailer() {
    trailer.hidden = !document.querySelector(trailerSelector);
  }
  syncTrailer();
  function positionFilm() {
    const wrapper = document.querySelector("#film-page-wrapper") || document;
    const left = wrapper.querySelector("#js-poster-col, .col-poster-large");
    const right = wrapper.querySelector("aside.sidebar");
    const side = prefs.placement === "left" ? left : right;
    if (prefs.placement !== "top" && side?.getBoundingClientRect().width > 0) {
      const nativePanel = prefs.placement === "left" && side.querySelector(panelSelector);
      if (nativePanel) {
        if (nativePanel.previousElementSibling !== section) nativePanel.before(section);
        return;
      }
      const anchor = side.querySelector(prefs.placement === "left" ? ".poster-list" : ".actions-panel");
      if (anchor && anchor.nextElementSibling !== section) anchor.after(section);
      else if (!anchor && section.parentElement !== side) side.prepend(section);
      return;
    }
    // Mount outside the site's height-constrained masthead, including on narrow layouts.
    const masthead = wrapper.querySelector(".production-masthead");
    if (masthead) {
      if (masthead.nextElementSibling !== section) masthead.after(section);
    } else {
      const container = wrapper.querySelector(".col-main, main, #content") || document.body;
      if (section.parentElement !== container) container.append(section);
    }
  }
  window.addEventListener("resize", positionFilm);
  function live() {
    const root = document.querySelector(panelSelector);
    const providers = root && watchListings.inRegion(watchListings.parse(root), prefs.region);
    if (root && !providers.length && (root.matches(".watch-panel.-empty") || root.querySelector(".watch-panel.-empty"))) return [];
    return providers?.length ? providers : null;
  }
  const observer = new MutationObserver(records => {
    if (!records.some(r => r.target.closest?.(panelSelector) || [...r.addedNodes].some(n => n.matches?.(panelSelector) || n.querySelector?.(panelSelector)))) return;
    positionFilm();
    syncTrailer();
    const providers = live();
    if (providers) fill(body, slug, live);
  });
  observer.observe(document.body, { subtree: true, childList: true });
  refreshFilm = () => {
    positionFilm();
    body.textContent = "Checking availability…";
    fill(body, slug, live);
  };
  refreshFilm();
})();
