(() => {
  const state = {
    settings: { ...DEFAULTS },
    lastTickAt: Date.now(),
    pendingMs: 0,
    overlayOpen: false,
    overlayHeldClosed: false,
    ready: false,
    flushInFlight: false,
    sampling: false,
    audio: null,
  };

  function hostNode() {
    return document.fullscreenElement || document.documentElement;
  }

  function attachToHost(node) {
    const host = hostNode();
    if (node.parentElement !== host) host.appendChild(node);
  }

  function getActiveVideo() {
    if (location.pathname.startsWith("/shorts")) {
      return (
        document.querySelector("ytd-reel-video-renderer[is-active] video") ||
        document.querySelector("#shorts-player video") ||
        document.querySelector("video")
      );
    }
    return (
      document.querySelector("video.html5-main-video") ||
      document.querySelector("#movie_player video") ||
      document.querySelector("video")
    );
  }

  function isVideoPlaying() {
    const videos = [...document.querySelectorAll("video")];
    if (!videos.length) return false;
    return videos.some((video) => !video.paused && !video.ended && video.readyState >= 2);
  }

  function isTabFocused() {
    return document.visibilityState === "visible";
  }

  function liveTodayMs() {
    return (Number(state.settings.todayMs) || 0) + state.pendingMs;
  }

  function isOverLimit() {
    return liveTodayMs() >= thresholdMs(state.settings.thresholdMinutes);
  }

  function pauseAllVideos() {
    document.querySelectorAll("video").forEach((video) => {
      try {
        video.pause();
      } catch (_error) {
        // Ignore pause failures from detached players.
      }
    });
  }

  function defaultImageUrl() {
    return chrome.runtime.getURL("assets/overlay-character.jpg");
  }

  function overlayImageUrl() {
    return state.settings.overlayImageDataUrl || defaultImageUrl();
  }

  function defaultAudioUrl() {
    return chrome.runtime.getURL("assets/baka.mp3");
  }

  function overlayAudioUrl() {
    return state.settings.overlayAudioDataUrl || defaultAudioUrl();
  }

  function playNotificationSound() {
    try {
      if (!state.audio) state.audio = new Audio();
      state.audio.pause();
      state.audio.src = overlayAudioUrl();
      state.audio.currentTime = 0;
      const playResult = state.audio.play();
      if (playResult && typeof playResult.catch === "function") {
        playResult.catch(() => {});
      }
    } catch (_error) {
      // Autoplay can be blocked until the page has a user gesture.
    }
  }

  async function flushPending() {
    if (state.flushInFlight || state.pendingMs <= 0) return;
    const delta = state.pendingMs;
    state.pendingMs = 0;
    state.flushInFlight = true;
    try {
      const response = await chrome.runtime.sendMessage({
        type: "addWatchTime",
        ms: delta,
      });
      if (!response?.ok) throw new Error(response?.error || "Failed to save watch time");
      state.settings.todayMs = response.todayMs;
      state.settings.todayDate = localDateKey();
    } catch (_error) {
      state.pendingMs += delta;
    } finally {
      state.flushInFlight = false;
    }
  }

  async function resetIfNewDay() {
    const today = localDateKey();
    if (!state.settings.todayDate) {
      state.settings.todayDate = today;
      await chrome.storage.local.set({ todayDate: today });
      return;
    }
    if (state.settings.todayDate === today) return;
    state.settings.todayDate = today;
    state.settings.todayMs = 0;
    state.pendingMs = 0;
    await chrome.storage.local.set({ todayDate: today, todayMs: 0 });
    hideOverlay();
  }

  function ensureToggle() {
    let button = document.getElementById("yut-toggle");
    if (!button) {
      button = document.createElement("button");
      button.id = "yut-toggle";
      button.type = "button";
      button.innerHTML = '<span class="yut-dot"></span><span class="yut-label"></span>';
      button.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        await setTrackingEnabled(!state.settings.trackingEnabled);
      });
    }
    attachToHost(button);
    updateToggle();
    return button;
  }

  function updateToggle() {
    const button = document.getElementById("yut-toggle");
    if (!button) return;
    const enabled = Boolean(state.settings.trackingEnabled);
    button.dataset.enabled = String(enabled);
    button.title = enabled
      ? "Tracking is on. Click to pause for educational videos."
      : "Tracking is paused. Click to turn it back on.";
    const label = button.querySelector(".yut-label");
    if (label) {
      label.textContent = enabled
        ? `Tracking ON · ${formatDuration(liveTodayMs())}`
        : "Tracking paused";
    }
  }

  function ensureOverlay() {
    let overlay = document.getElementById("yut-overlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "yut-overlay";
      overlay.innerHTML = `
        <div class="yut-card">
          <img class="yut-art" alt="Time to stop watching YouTube" />
          <div>
            <p class="yut-kicker">Daily limit reached</p>
            <h1>Stop wasting time.</h1>
            <p class="yut-message"></p>
            <p class="yut-stats"></p>
            <div class="yut-actions">
              <button type="button" class="yut-stop">I'll stop</button>
              <button type="button" class="yut-edu">Educational video, pause tracking</button>
            </div>
          </div>
        </div>
      `;
      overlay.querySelector(".yut-stop").addEventListener("click", () => {
        pauseAllVideos();
        state.overlayHeldClosed = true;
        hideOverlay();
      });
      overlay.querySelector(".yut-edu").addEventListener("click", async () => {
        await setTrackingEnabled(false);
      });
    }
    attachToHost(overlay);
    overlay.querySelector(".yut-art").src = overlayImageUrl();
    overlay.querySelector(".yut-message").textContent =
      state.settings.notificationMessage || DEFAULTS.notificationMessage;
    overlay.querySelector(".yut-stats").textContent =
      `Watched today: ${formatDuration(liveTodayMs())} / ${formatLimit(state.settings.thresholdMinutes)} min`;
    return overlay;
  }

  function showOverlay() {
    if (!state.settings.trackingEnabled || !isOverLimit()) return;
    const overlay = ensureOverlay();
    const wasOpen = state.overlayOpen;
    overlay.dataset.open = "true";
    state.overlayOpen = true;
    state.overlayHeldClosed = false;
    pauseAllVideos();
    if (!wasOpen) playNotificationSound();
  }

  function hideOverlay() {
    const overlay = document.getElementById("yut-overlay");
    if (overlay) overlay.dataset.open = "false";
    state.overlayOpen = false;
  }

  function maybeShowOverlay() {
    if (!state.ready) return;
    if (!state.settings.trackingEnabled || !isOverLimit()) {
      state.overlayHeldClosed = false;
      hideOverlay();
      return;
    }
    if (!isTabFocused()) return;
    if (state.overlayOpen) {
      showOverlay();
      return;
    }
    if (state.overlayHeldClosed && !isVideoPlaying()) return;
    showOverlay();
  }

  function onMediaPlay(event) {
    if (!(event.target instanceof HTMLMediaElement)) return;
    maybeShowOverlay();
  }

  async function setTrackingEnabled(enabled) {
    state.settings.trackingEnabled = enabled;
    await chrome.storage.local.set({ trackingEnabled: enabled });
    updateToggle();
    if (!enabled) {
      state.overlayHeldClosed = false;
      hideOverlay();
    } else {
      maybeShowOverlay();
    }
  }

  function shouldCount() {
    return (
      state.ready &&
      state.settings.trackingEnabled &&
      !state.overlayOpen &&
      isTabFocused() &&
      isVideoPlaying()
    );
  }

  async function sample() {
    if (!state.ready || state.sampling) return;
    state.sampling = true;
    try {
      await sampleOnce();
    } finally {
      state.sampling = false;
    }
  }

  async function sampleOnce() {
    await resetIfNewDay();
    const now = Date.now();
    const elapsed = now - state.lastTickAt;
    state.lastTickAt = now;
    if (shouldCount() && elapsed > 0) {
      state.pendingMs += Math.min(elapsed, 2000);
    }
    if (state.pendingMs >= 1000) await flushPending();
    ensureToggle();
    maybeShowOverlay();
  }

  async function loadSettings() {
    const stored = await chrome.storage.local.get(DEFAULTS);
    state.settings = { ...DEFAULTS, ...stored };
    await resetIfNewDay();
    state.ready = true;
    state.lastTickAt = Date.now();
    ensureToggle();
    ensureOverlay();
    maybeShowOverlay();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const [key, change] of Object.entries(changes)) {
      if (key === "todayMs") continue;
      state.settings[key] = change.newValue;
    }
    if (changes.todayMs && typeof changes.todayMs.newValue === "number") {
      state.settings.todayMs = changes.todayMs.newValue;
    }
    updateToggle();
    if (document.getElementById("yut-overlay")) ensureOverlay();
    if (!state.settings.trackingEnabled) hideOverlay();
    else maybeShowOverlay();
  });

  document.addEventListener("visibilitychange", () => {
    state.lastTickAt = Date.now();
    flushPending();
    maybeShowOverlay();
  });
  window.addEventListener("focus", () => {
    state.lastTickAt = Date.now();
    maybeShowOverlay();
  });
  window.addEventListener("blur", () => {
    state.lastTickAt = Date.now();
    flushPending();
  });
  document.addEventListener("fullscreenchange", () => {
    ensureToggle();
    if (document.getElementById("yut-overlay")) ensureOverlay();
  });
  document.addEventListener("yt-navigate-finish", () => {
    ensureToggle();
    maybeShowOverlay();
  });
  document.addEventListener("play", onMediaPlay, true);
  document.addEventListener("playing", onMediaPlay, true);

  loadSettings();
  setInterval(sample, 250);
  window.addEventListener("pagehide", () => {
    flushPending();
  });
})();
