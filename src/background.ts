// Background service worker for the extension

chrome.runtime.onInstalled.addListener(() => {
  // Set default state
  chrome.storage.local.set({ highlightEnabled: false });
});

// Listen for messages from popup or content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_STATE") {
    chrome.storage.local.get(["highlightEnabled"], (result) => {
      sendResponse({ enabled: result.highlightEnabled ?? false });
    });
    return true; // Required for async sendResponse
  }

  if (message.type === "SET_STATE") {
    chrome.storage.local.set({ highlightEnabled: message.enabled }, () => {
      // Notify all tabs about the state change
      chrome.tabs.query({}, (tabs) => {
        tabs.forEach((tab) => {
          if (tab.id) {
            chrome.tabs
              .sendMessage(tab.id, {
                type: "STATE_CHANGED",
                enabled: message.enabled,
              })
              .catch(() => {
                // Tab might not have content script loaded
              });
          }
        });
      });
      sendResponse({ success: true });
    });
    return true;
  }
});
