const apiKeyInput = document.getElementById("apiKey");
const saveBtn = document.getElementById("saveBtn");
const statusEl = document.getElementById("status");

init();
saveBtn.addEventListener("click", onSave);

async function init() {
  const { googlePlacesApiKey } = await chrome.storage.sync.get(["googlePlacesApiKey"]);
  if (googlePlacesApiKey) {
    apiKeyInput.value = googlePlacesApiKey;
  }
}

async function onSave() {
  const googlePlacesApiKey = apiKeyInput.value.trim();
  await chrome.storage.sync.set({ googlePlacesApiKey });
  setStatus("Saved", false);
}

function setStatus(message, isError) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? "#c00" : "#0a7f3f";
}
