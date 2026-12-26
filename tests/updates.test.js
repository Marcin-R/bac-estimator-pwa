import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setupUpdates } from '../updates.js';

class Button extends EventTarget {
  disabled = false;
  hidden = false;
  textContent = '';
  click() { this.dispatchEvent(new Event('click')); }
}
class Worker extends EventTarget {
  state = 'installed';
  messages = [];
  postMessage(message) { this.messages.push(message); }
  transition(state) { this.state = state; this.dispatchEvent(new Event('statechange')); }
}
function fixture({ firstInstall = false } = {}) {
  const serviceWorker = new EventTarget();
  serviceWorker.controller = firstInstall ? null : {};
  const registration = new EventTarget();
  registration.active = firstInstall ? null : {};
  registration.waiting = null;
  registration.installing = null;
  registration.update = async () => {};
  serviceWorker.register = async () => registration;
  const checkButton = new Button(), applyButton = new Button(), status = { textContent: '' };
  const lifecycle = new EventTarget(), connectivity = new EventTarget();
  lifecycle.visibilityState = 'visible';
  let reloads = 0, allow = true, online = true;
  const ready = setupUpdates({ serviceWorker, checkButton, applyButton, status, lifecycle, connectivity,
    isOnline: () => online, confirmUpdate: () => allow, reload: () => { reloads++; } });
  return { serviceWorker, registration, checkButton, applyButton, status, ready,
    setOnline: value => { online = value; }, setAllow: value => { allow = value; }, reloads: () => reloads };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

describe('Given a PWA update', () => {
  it('only activates a downloaded update when the user confirms', async () => {
    const f = fixture();
    await f.ready;
    const worker = new Worker();
    f.registration.installing = worker;
    f.registration.dispatchEvent(new Event('updatefound'));
    f.registration.waiting = worker;
    worker.transition('installed');
    assert.equal(f.applyButton.hidden, false);
    f.setAllow(false);
    f.applyButton.click();
    assert.deepEqual(worker.messages, []);
    f.setAllow(true);
    f.applyButton.click();
    assert.deepEqual(worker.messages, [{ type: 'SKIP_WAITING' }]);
    worker.transition('activated');
    f.serviceWorker.dispatchEvent(new Event('controllerchange'));
    assert.equal(f.reloads(), 1);
  });
  it('reports an offline check and keeps a downloaded update available', async () => {
    const f = fixture();
    await f.ready;
    f.setOnline(false);
    f.checkButton.click();
    await settle();
    assert.match(f.status.textContent, /offline/i);
    const worker = new Worker();
    f.registration.waiting = worker;
    f.checkButton.click();
    await settle();
    assert.equal(f.applyButton.hidden, false);
    f.applyButton.click();
    assert.deepEqual(worker.messages, [{ type: 'SKIP_WAITING' }]);
  });
  it('offers to reload instead of interrupting another open tab', async () => {
    const f = fixture();
    await f.ready;
    f.serviceWorker.dispatchEvent(new Event('controllerchange'));
    assert.equal(f.reloads(), 0);
    assert.equal(f.applyButton.hidden, false);
    f.applyButton.click();
    assert.equal(f.reloads(), 1);
  });
  it('does not present the first installation as an update', async () => {
    const f = fixture({ firstInstall: true });
    const worker = new Worker();
    f.registration.installing = worker;
    await f.ready;
    worker.transition('installed');
    assert.equal(f.applyButton.hidden, true);
    worker.transition('activated');
    assert.match(f.status.textContent, /offline support is ready/i);
  });
  it('reports an update download that fails before it can be installed', async () => {
    const f = fixture();
    await f.ready;
    const worker = new Worker();
    f.registration.installing = worker;
    f.registration.dispatchEvent(new Event('updatefound'));
    worker.transition('redundant');
    assert.match(f.status.textContent, /failed/i);
  });
});
