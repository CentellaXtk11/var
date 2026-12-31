/**
 * VAR⭐ - Background Service Worker
 * Manifest V3 ephemeral service worker handling context menus, commands, clipboard, and tabs.
 */

let creatingOffscreen = null;

async function ensureOffscreenDocument() {
  if (!creatingOffscreen) {
    creatingOffscreen = (async () => {
      const url = chrome.runtime.getURL('offscreen/offscreen.html');
      const exists = chrome.runtime.getContexts
        ? (await chrome.runtime.getContexts({
            contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url]
          })).length > 0
        : (await self.clients.matchAll({ includeUncontrolled: true })).some(client => client.url === url);
      if (!exists) {
        await chrome.offscreen.createDocument({
          url: 'offscreen/offscreen.html',
          reasons: ['CLIPBOARD'],
          justification: 'Read clipboard text for user-requested editor actions'
        });
      }
    })().finally(() => { creatingOffscreen = null; });
  }
  await creatingOffscreen;
}

async function readClipboardViaOffscreen() {
  try {
    await ensureOffscreenDocument();
    const res = await chrome.runtime.sendMessage({
      target: 'offscreen',
      action: 'READ_CLIPBOARD'
    });
    return typeof res?.text === 'string' ? res.text : '';
  } catch (err) {
    console.debug('[VAR⭐] Offscreen clipboard read failed:', err);
    return '';
  }
}

// Initialize default settings and context menus on install
chrome.runtime.onInstalled.addListener(async () => {
  const defaults = {
    unblockPaste: true,
    bypassBlur: true,
    showFloatingWidget: false,
    typingSpeed: 20,
    enableAllSites: true
  };

  try {
    const current = await chrome.storage.local.get(Object.keys(defaults));
    const missing = Object.fromEntries(Object.entries(defaults).filter(([key]) => !(key in current)));
    if (Object.keys(missing).length) await chrome.storage.local.set(missing);
  } catch (err) {
    console.warn('[VAR⭐] Could not initialize settings:', err);
  }

  const menus = [
    { id: 'bmsce-root', title: 'VAR⭐' },
    { parentId: 'bmsce-root', id: 'bmsce-force-paste', title: 'Force Paste Clipboard (Alt+V)' },
    { parentId: 'bmsce-root', id: 'bmsce-simulate-type', title: 'Simulate Human Typing (Alt+T)' }
  ];
  try {
    await chrome.contextMenus.removeAll();
    for (const menu of menus) {
      await new Promise((resolve, reject) => {
        chrome.contextMenus.create({ ...menu, contexts: ['all'] }, () => {
          const error = chrome.runtime.lastError;
          if (error) reject(new Error(error.message));
          else resolve();
        });
      });
    }
  } catch (err) {
    console.warn('[VAR⭐] Could not register context menus:', err);
  }
});

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (tab?.id == null) return;

  try {
    if (info.menuItemId === 'bmsce-force-paste') {
      await chrome.tabs.sendMessage(tab.id, { action: 'FORCE_PASTE' }, { frameId: info.frameId ?? 0 });
    } else if (info.menuItemId === 'bmsce-simulate-type') {
      await chrome.tabs.sendMessage(tab.id, { action: 'SIMULATE_TYPE' }, { frameId: info.frameId ?? 0 });
    }
  } catch (err) {
    console.debug('[VAR⭐] Failed to send context action to tab:', err);
  }
});

// Runs in each accessible frame. Only the innermost focused document may edit.
function editSelection(command) {
  if (!document.hasFocus()) return false;
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) {
    focused = focused.shadowRoot.activeElement;
  }
  if (focused?.matches('iframe, frame')) return false;
  return document.execCommand(command);
}

async function freezeScreenBeforeAction(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: () => window.__bmsce_freeze_screen?.(3500)
    });
  } catch (err) {
    console.debug('[VAR⭐] Screen freeze hook unavailable:', err.message);
  }
}

async function exitFullscreen(tab) {
  await freezeScreenBeforeAction(tab.id);

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: async () => {
        if (typeof window.__bmsce_exit_fullscreen === 'function') {
          await window.__bmsce_exit_fullscreen();
        } else if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
          await document.webkitExitFullscreen();
        }
      }
    });
  } catch (err) {
    console.debug('[VAR⭐] Page fullscreen unavailable:', err.message);
  }

  const win = await chrome.windows.get(tab.windowId);
  if (win.state === 'fullscreen') {
    await chrome.windows.update(win.id, { state: 'maximized' });
  }
}

async function enterFullscreen(tab) {
  const win = await chrome.windows.get(tab.windowId);
  if (win.state !== 'fullscreen') {
    await chrome.windows.update(win.id, { state: 'fullscreen' });
  }
}

chrome.commands.onCommand.addListener(async (command, sourceTab) => {
  try {
    const tab = sourceTab ?? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    if (tab?.id == null) return;

    if (command === 'cut' || command === 'copy') {
      const frames = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: editSelection,
        args: [command]
      });
      if (!frames.some((frame) => frame.result)) {
        console.info('[VAR⭐] No focused frame handled', command);
      }
    } else if (command === 'exit-fullscreen') {
      await exitFullscreen(tab);
    } else if (command === 'enter-fullscreen') {
      await enterFullscreen(tab);
    } else if (command === 'switch-tabs') {
      await freezeScreenBeforeAction(tab.id);
      const tabs = await chrome.tabs.query({ windowId: tab.windowId });
      tabs.sort((a, b) => a.index - b.index);
      const current = tabs.findIndex((item) => item.id === tab.id);
      if (current >= 0 && tabs.length > 1) {
        const nextTab = tabs[(current + 1) % tabs.length];
        await chrome.tabs.update(nextTab.id, { active: true });
      }
    } else if (command === 'force-paste') {
      await chrome.tabs.sendMessage(tab.id, { action: 'FORCE_PASTE' }, { frameId: 0 });
    } else if (command === 'simulate-typing') {
      await chrome.tabs.sendMessage(tab.id, { action: 'SIMULATE_TYPE' }, { frameId: 0 });
    }
  } catch (err) {
    console.debug('[VAR⭐] Command dispatch failed:', command, err);
  }
});

// Generic message passing handler
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target === 'offscreen') return;

  (async () => {
    try {
      if (message.action === 'GET_ACTIVE_TAB') {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        sendResponse({ tab });
      } else if (message.action === 'READ_CLIPBOARD') {
        const text = await readClipboardViaOffscreen();
        sendResponse({ text });
      } else {
        sendResponse({ status: 'ok' });
      }
    } catch (err) {
      sendResponse({ error: err.message });
    }
  })();
  return true;
});