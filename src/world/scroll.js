// Scrolling through a full-page screenshot like someone reading the site: a pause at the top,
// then a screen or so at a time with a pause on each, a pause at the bottom, and a quick scroll
// back up. Used by the wall prints and laptops (stage.js `screen(..., { scroll })`).

const START = 2.5; // pause at the top (s)
const MOVE = 1.1; // each scroll
const HOLD = 1.8; // pause after each scroll
const END = 2.5; // pause at the bottom
const BACK = 1.6; // scroll back up
const STEP = 0.85; // each scroll, in screens

const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

/**
 * Drives a scrolling screen's window (uWin: x the top, y the height, as fractions of the page).
 * aspect: the screen's width / height. delay: seconds to start later than the others, so two
 * screens on one floor don't scroll in step. update(t) returns true when the window moved.
 */
export function scroller(texture, uWin, aspect, delay = 0) {
  let last = -1;
  const height = () => Math.min(1, texture.image.width / aspect / texture.image.height);
  // Sized as soon as the image arrives, so it shows the top of the page even with reduced motion
  // (when update never runs)
  (texture.userData.onReady ??= []).push(() => (uWin.y = height()));
  return (t) => {
    if (!texture.image?.width) return false;
    const win = height();
    const max = 1 - win;
    const steps = Math.max(1, Math.ceil(max / (win * STEP)));
    const period = START + steps * (MOVE + HOLD) + END + BACK;
    let s = (((t - delay) % period) + period) % period;
    let top;
    if (s < START) top = 0;
    else if ((s -= START) < steps * (MOVE + HOLD)) {
      const i = Math.floor(s / (MOVE + HOLD));
      const k = ease(Math.min(1, (s - i * (MOVE + HOLD)) / MOVE));
      top = (max * (i + k)) / steps;
    } else if ((s -= steps * (MOVE + HOLD)) < END) top = max;
    else top = max * (1 - ease((s - END) / BACK));
    uWin.y = win;
    if (Math.abs(top - last) < 1e-5) return false;
    last = top;
    uWin.x = top;
    return true;
  };
}
