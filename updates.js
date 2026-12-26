export async function setupUpdates({
  serviceWorker, checkButton, applyButton, status, lifecycle, connectivity,
  isOnline, confirmUpdate, reload
}) {
  let registration, applying = false, reloadAvailable = false, reloaded = false, checking = false, lastCheck = 0;
  let hadController = Boolean(serviceWorker?.controller);
  const watched = new WeakSet();
  applyButton.hidden = true;
  checkButton.disabled = true;

  if (!serviceWorker) {
    status.textContent = 'Offline updates require HTTPS or localhost and a supported browser.';
    return;
  }
  const finishReload = () => {
    if (!reloaded) { reloaded = true; reload(); }
  };
  const showReady = () => {
    applyButton.hidden = false;
    applyButton.disabled = false;
    applyButton.textContent = reloadAvailable ? 'Reload to update' : 'Update now';
    status.textContent = reloadAvailable ? 'An update was applied in another tab. Reload to use it.' : 'An update is ready to install.';
  };
  const watch = worker => {
    if (!worker || watched.has(worker)) return;
    watched.add(worker);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && (serviceWorker.controller || registration.active)) showReady();
      if (worker.state === 'activated') {
        if (applying) finishReload();
        else if (!hadController) status.textContent = 'Offline support is ready.';
      }
      if (worker.state === 'redundant') {
        applying = false;
        applyButton.disabled = false;
        status.textContent = 'Update failed. Check your connection and try again.';
      }
    });
  };
  const check = async () => {
    if (!registration || checking || applying) return;
    if (reloadAvailable || registration.waiting) { showReady(); return; }
    if (!isOnline()) {
      status.textContent = 'Offline. Updates can be checked when a connection is available.';
      return;
    }
    checking = true;
    lastCheck = Date.now();
    checkButton.disabled = true;
    status.textContent = 'Checking for updates…';
    try {
      await registration.update();
      if (registration.waiting) showReady();
      else if (registration.installing) {
        watch(registration.installing);
        status.textContent = 'Downloading an update…';
      } else status.textContent = 'No update available.';
    } catch (error) {
      status.textContent = `Unable to check for updates: ${error.message}`;
    } finally {
      checking = false;
      checkButton.disabled = false;
    }
  };
  checkButton.addEventListener('click', check);
  applyButton.addEventListener('click', () => {
    if (!confirmUpdate()) return;
    if (reloadAvailable) { finishReload(); return; }
    const worker = registration?.waiting;
    if (!worker) {
      applyButton.hidden = true;
      status.textContent = 'The update is no longer waiting. Check again.';
      return;
    }
    applying = true;
    applyButton.disabled = true;
    status.textContent = 'Installing update…';
    watch(worker);
    try { worker.postMessage({ type: 'SKIP_WAITING' }); }
    catch (error) {
      applying = false;
      applyButton.disabled = false;
      status.textContent = `Unable to install update: ${error.message}`;
    }
  });
  serviceWorker.addEventListener('controllerchange', () => {
    const previous = hadController;
    hadController = Boolean(serviceWorker.controller);
    if (applying) finishReload();
    else if (previous) { reloadAvailable = true; showReady(); }
  });
  try {
    registration = await serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    registration.addEventListener('updatefound', () => watch(registration.installing));
    watch(registration.installing);
    checkButton.disabled = false;
    if (registration.waiting) showReady();
    else await check();
    connectivity.addEventListener('online', check);
    lifecycle.addEventListener('visibilitychange', () => {
      if (lifecycle.visibilityState === 'visible' && Date.now() - lastCheck >= 60000) check();
    });
  } catch (error) {
    status.textContent = `Offline installation unavailable: ${error.message}`;
  }
}
