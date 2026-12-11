// Turns wheel, swipe and keyboard input into single "next floor" / "previous floor" steps.

function canScroll(el, dir) {
  if (!el || el.scrollHeight <= el.clientHeight + 1) return false;
  return dir > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0;
}

export class Navigator {
  #acc = 0;
  #lastWheel = 0;
  #needsQuiet = false;
  #touch = null;

  /**
   * @param {object} o
   * @param {(delta: number) => void} o.step   move by +1 / -1
   * @param {(index: 'first'|'last') => void} o.jump
   * @param {() => boolean} o.isBusy
   * @param {() => boolean} [o.isZoomed]  while true, swipes pan the zoomed view instead
   * @param {string} o.scrollerSelector  element that may scroll natively (e.g. the text panel on mobile)
   */
  constructor({ step, jump, isBusy, isZoomed = () => false, scrollerSelector }) {
    this.o = { step, jump, isBusy, isZoomed, scrollerSelector };
    window.addEventListener('wheel', this.#onWheel, { passive: false });
    window.addEventListener('keydown', this.#onKey);
    window.addEventListener('touchstart', this.#onTouchStart, { passive: true });
    window.addEventListener('touchend', this.#onTouchEnd, { passive: true });
  }

  destroy() {
    window.removeEventListener('wheel', this.#onWheel);
    window.removeEventListener('keydown', this.#onKey);
    window.removeEventListener('touchstart', this.#onTouchStart);
    window.removeEventListener('touchend', this.#onTouchEnd);
  }

  #scroller(target) {
    return target instanceof Element ? target.closest(this.o.scrollerSelector) : null;
  }

  #onWheel = (e) => {
    if (e.ctrlKey) return; // pinch-zoom
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    const dy = e.deltaY * unit;
    if (canScroll(this.#scroller(e.target), Math.sign(dy))) return;
    e.preventDefault();

    // One step per gesture: after a step, wait for the wheel (and trackpad inertia) to go quiet.
    const now = performance.now();
    const gap = now - this.#lastWheel;
    this.#lastWheel = now;
    if (gap > 200) {
      this.#needsQuiet = false;
      this.#acc = 0;
    }
    if (this.#needsQuiet) return;
    if (this.o.isBusy()) {
      this.#needsQuiet = true;
      return;
    }
    this.#acc += dy;
    if (Math.abs(this.#acc) >= 40) {
      this.#needsQuiet = true;
      this.#acc = 0;
      this.o.step(dy > 0 ? 1 : -1);
    }
  };

  #onKey = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target;
    if (t instanceof Element && t.closest('input, textarea, select, [contenteditable]')) return;
    const onControl = t instanceof Element && t.closest('button, a');
    let delta = 0;
    switch (e.key) {
      case 'ArrowDown':
      case 'PageDown':
        delta = 1;
        break;
      case 'ArrowUp':
      case 'PageUp':
        delta = -1;
        break;
      case ' ':
        if (onControl) return; // let Space press the focused button
        delta = e.shiftKey ? -1 : 1;
        break;
      case 'Home':
        e.preventDefault();
        this.o.jump('first');
        return;
      case 'End':
        e.preventDefault();
        this.o.jump('last');
        return;
      default:
        return;
    }
    if (canScroll(this.#scroller(t), delta)) return;
    e.preventDefault();
    if (!this.o.isBusy()) this.o.step(delta);
  };

  #onTouchStart = (e) => {
    if (e.touches.length > 1) {
      this.#touch = null; // a pinch, not a swipe
      return;
    }
    const scroller = this.#scroller(e.target);
    const scrollable = scroller && scroller.scrollHeight > scroller.clientHeight + 1;
    this.#touch = scrollable ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  #onTouchEnd = (e) => {
    if (!this.#touch) return;
    const t = e.changedTouches[0];
    const dx = this.#touch.x - t.clientX;
    const dy = this.#touch.y - t.clientY;
    this.#touch = null;
    if (e.touches.length > 0 || this.o.isZoomed()) return;
    if (Math.abs(dy) < 50 || Math.abs(dy) < Math.abs(dx)) return;
    if (!this.o.isBusy()) this.o.step(dy > 0 ? 1 : -1);
  };
}
