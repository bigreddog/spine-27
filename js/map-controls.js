const icons = {
  enter: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5"/></svg>',
  exit: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 8h5V3m8 0v5h5M8 21v-5H3m18 0h-5v5"/></svg>',
  location: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>',
};

export class MapPanelControls {
  constructor(onLocation) {
    this.onLocation = onLocation;
    this.locationActive = false;
    this.locationDisabled = false;
    this.locationMessage = '';
    this.locationMessageVisible = false;
    this.windowFullscreen = false;
    this.wasFullscreen = false;
    this.inertState = [];
    document.addEventListener('fullscreenchange', () => this.syncFullscreen());
    document.addEventListener('webkitfullscreenchange', () => this.syncFullscreen());
    document.addEventListener('keydown', event => this.handleKey(event));
  }

  attach(map) {
    this.control?.remove();
    this.map = map;
    this.target = map.getContainer();
    this.control = L.control({ position: 'topright' });
    this.control.onAdd = () => {
      const root = L.DomUtil.create('div', 'map-action-controls');
      const bar = L.DomUtil.create('div', 'leaflet-bar map-action-bar', root);
      this.fullscreenButton = this.button(bar, 'Enter map fullscreen', icons.enter, () => {
        this.toggleFullscreen().catch(error => this.setNote(`Map view could not change: ${error.message}`));
      });
      this.locationButton = this.button(bar, 'Show current location', icons.location, this.onLocation);
      this.locationStatus = L.DomUtil.create('p', 'map-control-status', root);
      this.locationStatus.id = 'map-location-status';
      this.locationStatus.setAttribute('role', 'status');
      this.note = L.DomUtil.create('p', 'map-control-status', root);
      this.note.setAttribute('role', 'status');
      this.note.hidden = true;
      L.DomEvent.disableClickPropagation(root);
      L.DomEvent.disableScrollPropagation(root);
      return root;
    };
    this.control.addTo(map);
    this.setLocationState(this.locationActive, this.locationDisabled);
    this.setLocationStatus(this.locationMessage, this.locationMessageVisible);
    this.syncFullscreen();
    if (this.windowFullscreen) this.setNote('Map expanded within this window; browser fullscreen is unavailable.');
  }

  button(parent, label, icon, action) {
    const button = L.DomUtil.create('button', 'map-tool-button', parent);
    button.type = 'button';
    button.innerHTML = icon;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-controls', this.target.id);
    button.setAttribute('aria-pressed', 'false');
    button.title = label;
    button.addEventListener('click', action);
    return button;
  }

  setLocationState(active, disabled) {
    this.locationActive = active;
    this.locationDisabled = disabled;
    if (!this.locationButton) return;
    const label = active ? 'Stop current location' : 'Show current location';
    this.locationButton.setAttribute('aria-label', label);
    this.locationButton.setAttribute('aria-pressed', String(active));
    this.locationButton.title = disabled ? 'Current location is disabled in simulation' : label;
    this.locationButton.disabled = disabled;
  }

  setLocationStatus(message, visible) {
    this.locationMessage = message;
    this.locationMessageVisible = visible;
    if (!this.locationStatus) return;
    if (this.locationStatus.textContent !== message) this.locationStatus.textContent = message;
    this.locationStatus.hidden = !(visible || this.isFullscreen() && this.locationDisabled);
  }

  setNote(message) {
    if (!this.note) return;
    this.note.textContent = message;
    this.note.hidden = !message;
  }

  isFullscreen() {
    return this.windowFullscreen || this.target && (document.fullscreenElement === this.target || document.webkitFullscreenElement === this.target);
  }

  syncFullscreen() {
    if (!this.target || !this.fullscreenButton) return;
    const active = !!this.isFullscreen(), label = active ? 'Exit map fullscreen' : 'Enter map fullscreen';
    this.target.dataset.fullscreenMode = active ? this.windowFullscreen ? 'window' : 'native' : 'off';
    this.fullscreenButton.setAttribute('aria-label', label);
    this.fullscreenButton.setAttribute('aria-pressed', String(active));
    this.fullscreenButton.title = label;
    this.fullscreenButton.innerHTML = active ? icons.exit : icons.enter;
    this.locationStatus.setAttribute('aria-live', active ? 'polite' : 'off');
    this.setLocationStatus(this.locationMessage, this.locationMessageVisible);
    if (active && !this.wasFullscreen) this.inertBackground();
    if (this.wasFullscreen && !active) {
      for (const [element, inert] of this.inertState) element.inert = inert;
      this.inertState = [];
      this.setNote('');
      this.fullscreenButton.focus({ preventScroll: true });
      if (this.scrollPosition) window.scrollTo({ left: this.scrollPosition.x, top: this.scrollPosition.y, behavior: 'instant' });
      this.scrollPosition = null;
    }
    this.wasFullscreen = active;
    requestAnimationFrame(() => this.map?.invalidateSize({ animate: false }));
  }

  async toggleFullscreen() {
    if (this.isFullscreen()) { await this.exitFullscreen(); return; }
    this.scrollPosition = { x: window.scrollX, y: window.scrollY };
    const request = this.target.requestFullscreen || this.target.webkitRequestFullscreen;
    if (request) {
      try {
        await request.call(this.target, { navigationUI: 'hide' });
        this.syncFullscreen();
        return;
      } catch {
        this.enterWindowFullscreen();
        return;
      }
    }
    this.enterWindowFullscreen();
  }

  async exitFullscreen() {
    if (this.windowFullscreen) { this.exitWindowFullscreen(); return; }
    if (!this.isFullscreen()) return;
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    await exit.call(document);
    this.syncFullscreen();
  }

  enterWindowFullscreen() {
    this.windowFullscreen = true;
    this.previousOverflow = document.body.style.overflow;
    this.previousPosition = this.target.style.position;
    document.body.style.overflow = 'hidden';
    // Leaflet normally gives its container an inline relative position.
    this.target.style.position = 'fixed';
    this.target.classList.add('map-immersive');
    this.setNote('Map expanded within this window; browser fullscreen is unavailable.');
    this.syncFullscreen();
  }

  inertBackground() {
    let node = this.target;
    while (node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling === node) continue;
        this.inertState.push([sibling, sibling.inert]);
        sibling.inert = true;
      }
      node = node.parentElement;
      if (node === document.body) break;
    }
  }

  exitWindowFullscreen() {
    this.windowFullscreen = false;
    this.target.classList.remove('map-immersive');
    this.target.style.position = this.previousPosition;
    document.body.style.overflow = this.previousOverflow;
    this.syncFullscreen();
  }

  handleKey(event) {
    if (!this.isFullscreen()) return;
    if (event.key === 'Escape' && this.windowFullscreen) {
      event.preventDefault();
      this.exitWindowFullscreen();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...this.target.querySelectorAll('button:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])')].filter(e => e.getClientRects().length);
    if (!focusable.length) return;
    if (event.shiftKey && (document.activeElement === focusable[0] || document.activeElement === this.target)) {
      event.preventDefault(); focusable.at(-1).focus();
    } else if (!event.shiftKey && document.activeElement === focusable.at(-1)) {
      event.preventDefault(); focusable[0].focus();
    }
  }
}
