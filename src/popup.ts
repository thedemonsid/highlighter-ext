// Popup script for toggling the extension

const toggle = document.getElementById("toggleHighlight") as HTMLInputElement;
const statusEl = document.getElementById("status") as HTMLElement;
const indicator = document.getElementById("indicator") as HTMLElement;

// Load initial state
chrome.runtime.sendMessage({ type: "GET_STATE" }, (response) => {
  if (response) {
    toggle.checked = response.enabled;
    updateStatus(response.enabled);
  }
});

// Handle toggle change
toggle.addEventListener("change", () => {
  const enabled = toggle.checked;
  chrome.runtime.sendMessage({ type: "SET_STATE", enabled }, () => {
    updateStatus(enabled);
  });
});

function updateStatus(enabled: boolean): void {
  statusEl.textContent = enabled ? "ACTIVE" : "OFF";
  statusEl.classList.toggle("active", enabled);
  indicator.classList.toggle("active", enabled);
}
