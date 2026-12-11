(() => {
  // Only a completion signal crosses tabs: listeners reload the grant through authenticated APIs.
  try {
    if (typeof BroadcastChannel === 'function') {
      const channel = new BroadcastChannel('agentflow-knowledge-oauth');
      channel.postMessage({ type: 'knowledge-oauth-completed' });
      channel.close();
    }
  } catch (_) {}
  const showManual = (): void => {
    const closing = document.getElementById('closing');
    const manual = document.getElementById('manual');
    if (closing) closing.hidden = true;
    if (manual) manual.hidden = false;
  };
  const closePage = document.getElementById('closePage');
  if (closePage) closePage.onclick = (): void => { window.close(); setTimeout(showManual, 300); };
  // Browsers may refuse to close a tab the script did not open; then the page stays as a hint.
  try { window.close(); } catch (_) {}
  setTimeout(showManual, 500);
})();
