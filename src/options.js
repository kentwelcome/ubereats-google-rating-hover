const apiKeyInput = document.getElementById("apiKey");
const fetchModeSelect = document.getElementById("fetchMode");
const saveBtn = document.getElementById("saveBtn");
const statusEl = document.getElementById("status");

init();
saveBtn.addEventListener("click", onSave);

async function init() {
  const { googlePlacesApiKey, fetchMode } = await chrome.storage.sync.get([
    "googlePlacesApiKey",
    "fetchMode"
  ]);

  if (googlePlacesApiKey) {
    apiKeyInput.value = googlePlacesApiKey;
  }

  fetchModeSelect.value = normalizeFetchMode(fetchMode);
}

async function onSave() {
  const googlePlacesApiKey = apiKeyInput.value.trim();
  const fetchMode = normalizeFetchMode(fetchModeSelect.value);

  await chrome.storage.sync.set({ googlePlacesApiKey, fetchMode });
  setStatus("Saved", false);
}

function normalizeFetchMode(value) {
  return value === "click" ? "click" : "hover";
}

function setStatus(message, isError) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? "#c00" : "#0a7f3f";
}
