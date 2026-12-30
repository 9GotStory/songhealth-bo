// jsdom has no modal dialogs. This does what browsers do, as far as the pages rely on it: focus moves
// in and back out, Escape closes, and `close` is told afterwards.
const openers = new WeakMap<HTMLDialogElement, Element | null>();

const closeOnEscape = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    document.querySelector<HTMLDialogElement>('dialog[open]')?.close();
  }
};

// The tests of the scripts run without a page.
if (typeof HTMLDialogElement !== 'undefined') {
  HTMLDialogElement.prototype.showModal = function () {
    openers.set(this, document.activeElement);
    this.open = true;
    this.querySelector<HTMLElement>('button, a[href], input')?.focus();
    document.addEventListener('keydown', closeOnEscape);
  };

  HTMLDialogElement.prototype.close = function () {
    if (!this.open) {
      return;
    }
    this.open = false;
    document.removeEventListener('keydown', closeOnEscape);
    const opener = openers.get(this);
    if (opener instanceof HTMLElement) {
      opener.focus();
    }
    setTimeout(() => this.dispatchEvent(new Event('close')));
  };
}
