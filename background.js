importScripts("shared.js");

let writeChain = Promise.resolve();

async function readState() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}

async function ensureToday(state) {
  const today = localDateKey();
  if (!state.todayDate) {
    const next = { ...state, todayDate: today };
    await chrome.storage.local.set({ todayDate: today });
    return next;
  }
  if (state.todayDate === today) return state;
  const next = { ...state, todayDate: today, todayMs: 0 };
  await chrome.storage.local.set({ todayDate: today, todayMs: 0 });
  return next;
}

async function addWatchTime(ms) {
  const delta = Math.max(0, Number(ms) || 0);
  if (delta <= 0) return (await ensureToday(await readState())).todayMs;
  const state = await ensureToday(await readState());
  const todayMs = (Number(state.todayMs) || 0) + delta;
  await chrome.storage.local.set({ todayDate: localDateKey(), todayMs });
  return todayMs;
}

async function updateBadge() {
  const state = await ensureToday(await readState());
  const minutes = Math.floor(state.todayMs / 60000);
  const text = !state.trackingEnabled ? "II" : minutes > 0 ? String(minutes) : "";
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({
    color: state.trackingEnabled ? "#c62828" : "#546e7a",
  });
}

async function scheduleMidnightReset() {
  await chrome.alarms.clear("midnight-reset");
  await chrome.alarms.create("midnight-reset", {
    when: Date.now() + msUntilNextMidnight(),
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(null);
  const patch = {};
  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (stored[key] === undefined) patch[key] = value;
  }
  if (!stored.todayDate) patch.todayDate = localDateKey();
  if (Object.keys(patch).length) await chrome.storage.local.set(patch);
  await scheduleMidnightReset();
  await updateBadge();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureToday(await readState());
  await scheduleMidnightReset();
  await updateBadge();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "addWatchTime") return;
  writeChain = writeChain
    .then(() => addWatchTime(message.ms))
    .then((todayMs) => sendResponse({ ok: true, todayMs }))
    .catch((error) => sendResponse({ ok: false, error: String(error) }));
  return true;
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "midnight-reset") return;
  await chrome.storage.local.set({ todayDate: localDateKey(), todayMs: 0 });
  await scheduleMidnightReset();
  await updateBadge();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.todayMs || changes.trackingEnabled || changes.todayDate) {
    updateBadge();
  }
});

updateBadge();
scheduleMidnightReset();
