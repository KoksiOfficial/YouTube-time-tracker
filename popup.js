const els = {
  status: document.getElementById("status-line"),
  today: document.getElementById("today-label"),
  limit: document.getElementById("limit-label"),
  bar: document.getElementById("bar-fill"),
  toggle: document.getElementById("tracking-toggle"),
  threshold: document.getElementById("threshold"),
  message: document.getElementById("message"),
  preview: document.getElementById("image-preview"),
  imageInput: document.getElementById("image-input"),
  resetImage: document.getElementById("reset-image"),
  audioPreview: document.getElementById("audio-preview"),
  audioInput: document.getElementById("audio-input"),
  resetAudio: document.getElementById("reset-audio"),
  resetToday: document.getElementById("reset-today"),
};

function defaultImageUrl() {
  return chrome.runtime.getURL("assets/overlay-character.jpg");
}

function defaultAudioUrl() {
  return chrome.runtime.getURL("assets/baka.mp3");
}

async function readState() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  const state = { ...DEFAULTS, ...stored };
  const today = localDateKey();
  if (state.todayDate !== today) {
    state.todayDate = today;
    state.todayMs = 0;
    await chrome.storage.local.set({ todayDate: today, todayMs: 0 });
  }
  return state;
}

function setText(node, value) {
  if (node && node.textContent !== value) node.textContent = value;
}

function setMediaSrc(node, value) {
  if (!node) return;
  if (node.dataset.src === value) return;
  node.dataset.src = value;
  node.src = value;
}

function render(state) {
  const limitMs = thresholdMs(state.thresholdMinutes);
  const ratio = Math.min(100, (state.todayMs / limitMs) * 100);
  const todayLabel = formatDuration(state.todayMs);
  const limitLabel = `/ ${formatLimit(state.thresholdMinutes)} min`;
  const toggleLabel = state.trackingEnabled ? "Tracking ON" : "Tracking paused";
  const toggleColor = state.trackingEnabled ? "#ff4d6d" : "#546e7a";
  const statusLabel = state.trackingEnabled
    ? "Counting while a YouTube tab is focused."
    : "Tracking is paused. Educational videos will not add time.";
  setText(els.today, todayLabel);
  setText(els.limit, limitLabel);
  if (els.bar.style.width !== `${ratio}%`) els.bar.style.width = `${ratio}%`;
  setText(els.toggle, toggleLabel);
  if (els.toggle.style.background !== toggleColor) els.toggle.style.background = toggleColor;
  setText(els.status, statusLabel);
  if (document.activeElement !== els.threshold) {
    const thresholdValue = String(clampThreshold(state.thresholdMinutes));
    if (els.threshold.value !== thresholdValue) els.threshold.value = thresholdValue;
  }
  if (document.activeElement !== els.message) {
    const messageValue = state.notificationMessage || DEFAULTS.notificationMessage;
    if (els.message.value !== messageValue) els.message.value = messageValue;
  }
  setMediaSrc(els.preview, state.overlayImageDataUrl || defaultImageUrl());
  setMediaSrc(els.audioPreview, state.overlayAudioDataUrl || defaultAudioUrl());
}

async function refresh() {
  render(await readState());
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const maxSide = 1200;
        const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      };
      image.onerror = () => reject(new Error("Could not load image"));
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

els.toggle.addEventListener("click", async () => {
  const state = await readState();
  await chrome.storage.local.set({ trackingEnabled: !state.trackingEnabled });
  await refresh();
});

async function saveThreshold() {
  const raw = Number(els.threshold.value);
  if (!Number.isFinite(raw) || raw <= 0) return;
  const thresholdMinutes = clampThreshold(raw);
  const state = await readState();
  const limitMs = thresholdMs(thresholdMinutes);
  els.limit.textContent = `/ ${formatLimit(thresholdMinutes)} min`;
  els.bar.style.width = `${Math.min(100, (state.todayMs / limitMs) * 100)}%`;
  await chrome.storage.local.set({ thresholdMinutes });
}

els.threshold.addEventListener("input", () => {
  saveThreshold();
});

els.threshold.addEventListener("change", () => {
  saveThreshold();
});

els.message.addEventListener("change", async () => {
  const notificationMessage =
    els.message.value.trim() || DEFAULTS.notificationMessage;
  await chrome.storage.local.set({ notificationMessage });
  await refresh();
});

els.imageInput.addEventListener("change", async () => {
  const file = els.imageInput.files && els.imageInput.files[0];
  if (!file) return;
  try {
    const overlayImageDataUrl = await compressImage(file);
    await chrome.storage.local.set({ overlayImageDataUrl });
    await refresh();
  } catch (error) {
    els.status.textContent = error.message;
  } finally {
    els.imageInput.value = "";
  }
});

els.resetImage.addEventListener("click", async () => {
  await chrome.storage.local.set({ overlayImageDataUrl: "" });
  await refresh();
});

function readAudio(file) {
  if (file.size > 2_500_000) {
    return Promise.reject(new Error("Audio file must be under 2.5 MB"));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read audio"));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

els.audioInput.addEventListener("change", async () => {
  const file = els.audioInput.files && els.audioInput.files[0];
  if (!file) return;
  try {
    const overlayAudioDataUrl = await readAudio(file);
    await chrome.storage.local.set({ overlayAudioDataUrl });
    await refresh();
  } catch (error) {
    els.status.textContent = error.message;
  } finally {
    els.audioInput.value = "";
  }
});

els.resetAudio.addEventListener("click", async () => {
  await chrome.storage.local.set({ overlayAudioDataUrl: "" });
  await refresh();
});

els.resetToday.addEventListener("click", async () => {
  await chrome.storage.local.set({ todayDate: localDateKey(), todayMs: 0 });
  await refresh();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local") refresh();
});

refresh();
setInterval(refresh, 1000);
