// Restore the design before first paint. Keep photo data separate from small preferences.
(() => {
  const root = document.documentElement;
  const key = "cf-dash.appearance";
  const photoKey = "cf-dash.wallpaper";
  const themes = ["material", "glass", "classic"];
  const images = ["off", "aurora", "lake", "summit", "mist", "custom"];
  let tint = 45, photo = "";
  const walls = {};
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (themes.includes(saved?.theme)) root.dataset.theme = saved.theme;
    if (Number.isInteger(saved?.tint) && saved.tint >= 0 && saved.tint <= 100) tint = saved.tint;
    if (["iris", "berry", "lagoon", "citrus"].includes(saved?.color)) root.dataset.color = saved.color;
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
    function save() {
      try {
        const { theme, color } = root.dataset;
        localStorage.setItem(key, JSON.stringify({ theme, color, tint, walls }));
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
      const option = e.target.closest("button[data-design],button[data-color],button[data-image]");
      if (!option) return;
      const { design, color, image } = option.dataset;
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
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", syncBar);
    sync();
  });
})();
