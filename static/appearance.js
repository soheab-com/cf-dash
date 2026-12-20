// Restore the design before first paint. Keep photo data separate from small preferences.
(() => {
  const root = document.documentElement;
  const key = "cf-dash.appearance";
  const photoKey = "cf-dash.wallpaper";
  const themes = ["material", "glass", "classic"];
  const images = ["off", "aurora", "lake", "summit", "mist", "custom"];
  const colors = ["iris", "berry", "lagoon", "citrus", "ocean", "forest", "crimson", "amber", "slate", "custom"];
  const schemes = ["system", "light", "dark"];
  const sizes = [[.75, "Smallest"], [.8125, "Smaller"], [.875, "Small"], [1, "Default"], [1.125, "Large"], [1.25, "Larger"], [1.5, "Extra large"], [1.75, "Huge"]];
  const darkQuery = matchMedia("(prefers-color-scheme: dark)");
  let tint = 45, photo = "", scheme = "system", custom = "#6045ba", size = 3, zoom = false;
  const walls = {};
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (themes.includes(saved?.theme)) root.dataset.theme = saved.theme;
    if (Number.isInteger(saved?.tint) && saved.tint >= 0 && saved.tint <= 100) tint = saved.tint;
    if (/^#[0-9a-f]{6}$/i.test(saved?.custom)) custom = saved.custom.toLowerCase();
    if (colors.includes(saved?.color)) root.dataset.color = saved.color;
    if (schemes.includes(saved?.scheme)) scheme = saved.scheme;
    if (Number.isInteger(saved?.size) && sizes[saved.size]) size = saved.size;
    zoom = saved?.zoom === true;
    const data = localStorage.getItem(photoKey);
    if (data?.startsWith("data:image/")) photo = data;
    for (const theme of themes) {
      const wall = saved?.walls?.[theme];
      if (images.includes(wall?.image) && (wall.image !== "custom" || photo)) {
        walls[theme] = { image: wall.image, blur: Math.max(0, Math.min(24, Number(wall.blur) || 0)) };
      }
    }
  } catch { /* Storage may be disabled. */ }
  root.dataset.color ||= "iris";

  // A custom color becomes a full palette: a seed dark enough for white text, a pale petal and a spark.
  const hsl = (h, s, l) => {
    s /= 100; l /= 100;
    const f = n => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0), f(8), f(4)];
  };
  const hex = rgb => "#" + rgb.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
  const luminance = rgb => rgb.map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);
  function palette(color) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) h = 60 * (max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
    h = (h + 360) % 360;
    let l = (max + min) / 2 * 100;
    const s = d ? d / (1 - Math.abs(2 * l / 100 - 1)) * 100 : 0;
    // Seed text sits on white and on the pale petal, so it must pass 4.5:1 against the petal.
    const petal = hsl(h, Math.min(s, 85), 90);
    const pale = luminance(petal) + .05;
    while (l > 5 && pale / (luminance(hsl(h, s, l)) + .05) < 4.6) l -= 1;
    return {
      "--seed": hex(hsl(h, s, l)),
      "--petal": hex(petal),
      "--spark": hex(hsl((h + 45) % 360, Math.min(s, 70), 86)),
    };
  }
  function paint() {
    const vars = palette(custom);
    for (const [name, value] of Object.entries(vars)) {
      if (root.dataset.color === "custom") root.style.setProperty(name, value);
      else root.style.removeProperty(name);
    }
    return vars;
  }
  function applyScheme() {
    root.dataset.scheme = scheme === "system" ? (darkQuery.matches ? "dark" : "light") : scheme;
  }
  function applyText() {
    root.style.fontSize = sizes[size][0] * 100 + "%";
    root.toggleAttribute("data-big-text", sizes[size][0] >= 1.25);
  }
  const viewport = document.querySelector('meta[name="viewport"]');
  function applyZoom() {
    root.dataset.zoom = zoom ? "on" : "off";
    viewport.content = "width=device-width, initial-scale=1, viewport-fit=cover" + (zoom ? "" : ", maximum-scale=1, user-scalable=no");
  }
  // iOS Safari ignores user-scalable=no, so pinch gestures are cancelled directly.
  for (const type of ["gesturestart", "gesturechange"]) {
    document.addEventListener(type, e => { if (!zoom) e.preventDefault(); }, { passive: false });
  }
  paint();
  applyScheme();
  applyText();
  applyZoom();
  const current = () => walls[root.dataset.theme] ??= {
    image: root.dataset.theme === "glass" ? "aurora" : "off", blur: 0,
  };
  root.style.setProperty("--glass-tint", tint + "%");
  root.dataset.wall = current().image;

  document.addEventListener("DOMContentLoaded", () => {
    const find = s => document.querySelector(s);
    const dialog = find("#looks");
    const slider = find("#glass-tint");
    const blur = find("#wall-blur");
    const photoInput = find("#photo");
    const storageNote = find("#storage-note");
    const tabs = [...dialog.querySelectorAll('[role="tab"]')];
    const message = text => {
      storageNote.textContent = text;
      storageNote.hidden = !text;
    };
    slider.value = tint;
    const picker = find("#custom-color");
    const sizeInput = find("#text-size");
    const zoomInput = find("#allow-zoom");
    picker.value = custom;
    sizeInput.value = size;
    zoomInput.checked = zoom;
    function showSize() {
      const name = sizes[size][1];
      sizeInput.setAttribute("aria-valuetext", name);
      find("#text-size-name").textContent = name;
    }
    function save() {
      try {
        const { theme, color } = root.dataset;
        localStorage.setItem(key, JSON.stringify({ theme, color, custom, scheme, size, zoom, tint, walls }));
      } catch {
        message("Storage unavailable. This choice lasts until you reload.");
      }
    }
    function syncBar() {
      find('meta[name="theme-color"]').content = root.dataset.theme === "classic" ? "#f6821f" : getComputedStyle(document.body).backgroundColor;
    }
    function sync() {
      const { theme, color } = root.dataset;
      const wall = current();
      root.dataset.wall = wall.image;
      const layer = find(".wallpaper");
      layer.dataset.image = wall.image;
      layer.style.setProperty("--wall-blur", wall.blur + "px");
      const custom = photo ? `url("${photo}")` : "none";
      for (const b of dialog.querySelectorAll("[data-design]")) b.setAttribute("aria-pressed", b.dataset.design === theme);
      for (const b of dialog.querySelectorAll("[data-color]")) b.setAttribute("aria-pressed", b.dataset.color === color);
      for (const b of dialog.querySelectorAll("[data-scheme-choice]")) b.setAttribute("aria-pressed", b.dataset.schemeChoice === scheme);
      const swatch = find("#custom-swatch");
      for (const [name, value] of Object.entries(paint())) swatch.style.setProperty(name, value);
      showSize();
      for (const b of dialog.querySelectorAll("[data-image]")) b.setAttribute("aria-pressed", b.dataset.image === wall.image);
      find('[data-image="custom"] span').style.backgroundImage = custom;
      layer.style.backgroundImage = wall.image === "custom" ? custom : "";
      find("#photo-controls").hidden = !photo;
      find("#softness").hidden = wall.image === "off";
      blur.value = wall.blur;
      find("#accents").hidden = theme !== "material";
      find("#glass-options").hidden = theme !== "glass";
      syncBar();
    }
    for (const [i, tab] of tabs.entries()) {
      tab.onclick = () => {
        for (const item of tabs) {
          item.setAttribute("aria-selected", item === tab);
          item.tabIndex = item === tab ? 0 : -1;
          document.getElementById(item.getAttribute("aria-controls")).hidden = item !== tab;
        }
        dialog.scrollTop = 0;
      };
      tab.onkeydown = e => {
        const index = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (index == null) return;
        e.preventDefault();
        const next = tabs[(index + tabs.length) % tabs.length];
        next.click();
        next.focus();
      };
    }
    dialog.onclick = e => {
      const option = e.target.closest("button[data-design],button[data-color],button[data-image],button[data-scheme-choice]");
      if (!option) return;
      const { design, color, image, schemeChoice } = option.dataset;
      if (color === "custom") picker.showPicker ? picker.showPicker() : picker.click();
      if (schemeChoice) {
        scheme = schemeChoice;
        applyScheme();
      }
      if (image === "custom" && !photo) return photoInput.click();
      if (design) root.dataset.theme = design;
      if (color) root.dataset.color = color;
      if (image) current().image = image;
      sync();
      save();
      if (design || image) document.dispatchEvent(new Event("designchange"));
    };
    slider.oninput = () => {
      tint = slider.valueAsNumber;
      root.style.setProperty("--glass-tint", tint + "%");
    };
    blur.oninput = () => {
      current().blur = blur.valueAsNumber;
      find(".wallpaper").style.setProperty("--wall-blur", blur.value + "px");
    };
    slider.onchange = blur.onchange = save;
    picker.oninput = () => {
      custom = picker.value.toLowerCase();
      root.dataset.color = "custom";
      sync();
    };
    picker.onchange = save;
    picker.onclick = () => {
      root.dataset.color = "custom";
      sync();
      save();
    };
    sizeInput.oninput = () => {
      size = sizeInput.valueAsNumber;
      applyText();
      showSize();
    };
    sizeInput.onchange = save;
    zoomInput.onchange = () => {
      zoom = zoomInput.checked;
      applyZoom();
      save();
    };

    find("#change-photo").onclick = () => photoInput.click();
    find("#remove-photo").onclick = () => {
      try { localStorage.removeItem(photoKey); }
      catch { return message("This browser could not remove the photo."); }
      photo = "";
      for (const wall of Object.values(walls)) if (wall.image === "custom") wall.image = "off";
      message("");
      sync();
      save();
      document.dispatchEvent(new Event("designchange"));
    };
    photoInput.onchange = async () => {
      const file = photoInput.files[0];
      if (!file) return;
      photoInput.value = "";
      const wall = current();
      const url = URL.createObjectURL(file);
      try {
        message("Preparing photo…");
        const img = new Image();
        img.src = url;
        await img.decode();
        const scale = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL("image/jpeg", .82);
        localStorage.setItem(photoKey, data);
        photo = data;
        wall.image = "custom";
        message("");
        sync();
        save();
        document.dispatchEvent(new Event("designchange"));
      } catch (error) {
        message(error.name === "QuotaExceededError" ? "Storage is full. Try a smaller image." : "Could not save this photo. Try a JPEG or PNG and allow browser storage.");
      } finally { URL.revokeObjectURL(url); }
    };
    darkQuery.addEventListener("change", () => {
      applyScheme();
      syncBar();
    });
    sync();
  });
})();
