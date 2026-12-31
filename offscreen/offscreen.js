chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target !== 'offscreen' || message.action !== 'READ_CLIPBOARD') {
    return;
  }

  const textarea = document.getElementById('clipboard-helper');
  try {
    textarea.value = '';
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('paste');
    sendResponse({ ok, text: ok ? textarea.value : '' });
  } catch (err) {
    sendResponse({ ok: false, text: '', error: err.message });
  } finally {
    if (textarea) textarea.value = '';
  }
});