const DEFAULTS = {
  thresholdMinutes: 60,
  notificationMessage:
    "Hey! You've hit your YouTube limit. Stop wasting time and go do something useful!",
  overlayImageDataUrl: "",
  overlayAudioDataUrl: "",
  trackingEnabled: true,
  todayDate: "",
  todayMs: 0,
};

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function msUntilNextMidnight(now = new Date()) {
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  return Math.max(1000, next.getTime() - now.getTime());
}

function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  }
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

function clampThreshold(value) {
  const minutes = Number(value);
  if (!Number.isFinite(minutes)) return DEFAULTS.thresholdMinutes;
  const clamped = Math.min(24 * 60, Math.max(0.01, minutes));
  return Math.round(clamped * 100) / 100;
}

function thresholdMs(minutes) {
  return clampThreshold(minutes) * 60 * 1000;
}

function formatLimit(minutes) {
  const value = clampThreshold(minutes);
  return Number.isInteger(value) ? String(value) : String(value);
}
