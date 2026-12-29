(async () => {
  const region = document.querySelector("#region");
  const list = document.querySelector("#services");
  const status = document.querySelector("#status");
  const settings = await chrome.storage.local.get(watchPrefs.defaults);
  const disconnect = document.querySelector("#disconnect");
  const connection = document.querySelector("#connection");
  disconnect.hidden = !(await chrome.storage.local.get("tmdbToken")).tmdbToken;
  if (!disconnect.hidden) connection.textContent = "TMDB connected on this browser.";
  document.querySelector("#tmdb").onsubmit = async event => {
    event.preventDefault();
    const input = document.querySelector("#token");
    const token = input.value.trim();
    const button = event.currentTarget.querySelector("button");
    button.disabled = disconnect.disabled = true;
    connection.textContent = "Checking token…";
    try {
      const response = await fetch("https://api.themoviedb.org/3/authentication", {
        headers: { Authorization: "Bearer " + token }, credentials: "omit", redirect: "error", signal: AbortSignal.timeout(10000)
      });
      if (response.status === 401 || response.status === 403) {
        connection.textContent = "TMDB rejected this token. Check your API Read Access Token.";
        return;
      }
      if (!response.ok || !(await response.json()).success) throw new Error();
      await chrome.storage.local.set({ tmdbToken: token });
      input.value = "";
      disconnect.hidden = false;
      connection.textContent = "TMDB connected on this browser.";
    } catch { connection.textContent = "Couldn’t connect to TMDB. Try again."; }
    finally { button.disabled = disconnect.disabled = false; }
  };
  disconnect.onclick = async () => {
    try {
      await chrome.storage.local.remove("tmdbToken");
      disconnect.hidden = true;
      connection.textContent = "TMDB disconnected.";
    } catch { connection.textContent = "Couldn’t disconnect. Try again."; }
  };
  const regions = [...watchPrefs.regions].sort((a, b) => watchPrefs.country.of(a).localeCompare(watchPrefs.country.of(b)));
  for (const code of regions) region.add(new Option(watchPrefs.country.of(code), code));
  region.value = settings.region;
  const placement = document.querySelector("#placement");
  for (const radio of placement.querySelectorAll("input")) radio.checked = radio.value === settings.placement;
  placement.onchange = event => save({ placement: event.target.value });
  function selected() { return settings.favorites[region.value] || []; }
  function draw() {
    document.querySelector("#services-region").textContent = "For " + (region.value ? watchPrefs.country.of(region.value) : "Letterboxd default");
    list.replaceChildren();
    const chosen = new Set(selected().map(watchPrefs.key));
    const names = new Map();
    for (const name of [...watchPrefs.services, ...selected()]) {
      if (!names.has(watchPrefs.key(name))) names.set(watchPrefs.key(name), name);
    }
    for (const [id, name] of names) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = name;
      input.checked = chosen.has(id);
      label.append(input, name);
      list.append(label);
    }
  }
  let hideStatus;
  function notify(message, error = false) {
    status.textContent = message;
    status.classList.toggle("error", error);
    status.classList.add("show");
    clearTimeout(hideStatus);
    hideStatus = setTimeout(() => status.classList.remove("show"), error ? 6000 : 1600);
  }
  async function save(update) {
    try { await chrome.storage.local.set(update); notify("Settings saved"); }
    catch { notify("Couldn’t save settings. Reopen settings and try again.", true); }
  }
  region.onchange = () => { draw(); save({ region: region.value }); };
  list.onchange = () => {
    settings.favorites[region.value] = Array.from(list.querySelectorAll(":checked"), input => input.value);
    save({ favorites: settings.favorites });
  };
  document.querySelector("#add").onsubmit = event => {
    event.preventDefault();
    const input = document.querySelector("#custom");
    const typed = input.value.trim();
    if (!typed) return;
    const name = [...watchPrefs.services, ...selected()].find(s => watchPrefs.key(s) === watchPrefs.key(typed)) || typed;
    settings.favorites[region.value] = [...new Set([...selected(), name])];
    input.value = "";
    draw();
    save({ favorites: settings.favorites });
  };
  draw();
})();
