// Keyboards, gamepads and a touch stick, each read as one "device".
const keys = new Set();
const pressedThisFrame = new Set();
addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Period'].includes(e.code)) e.preventDefault();
  if (!keys.has(e.code)) pressedThisFrame.add(e.code);
  keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

const KB = {
  kb1: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], jump: ['Space'], shove: ['KeyF', 'ShiftLeft', 'KeyE'] },
  kb2: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], jump: ['Slash', 'Numpad0'], shove: ['Period', 'ShiftRight', 'NumpadDecimal'] },
};
const any = (list, set) => list.some(k => set.has(k));

// touch state
export const touch = { x: 0, z: 0, jump: false, shove: false, jumpEdge: false, shoveEdge: false, active: false };
export function setupTouch(el) {
  const stick = el.querySelector('#stick'), knob = stick.querySelector('i');
  let id = null, cx = 0, cy = 0;
  const R = 52;
  stick.addEventListener('pointerdown', e => { id = e.pointerId; const r = stick.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; stick.setPointerCapture(id); move(e); });
  const move = e => {
    if (e.pointerId !== id) return;
    let dx = e.clientX - cx, dy = e.clientY - cy; const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    knob.style.transform = `translate(${dx}px,${dy}px)`; touch.x = dx / R; touch.z = dy / R;
  };
  stick.addEventListener('pointermove', move);
  const up = e => { if (e.pointerId !== id) return; id = null; touch.x = touch.z = 0; knob.style.transform = ''; };
  stick.addEventListener('pointerup', up); stick.addEventListener('pointercancel', up);
  for (const [sel, k] of [['#tjump', 'jump'], ['#tshove', 'shove']]) {
    const b = el.querySelector(sel);
    b.addEventListener('pointerdown', e => { e.preventDefault(); touch[k] = true; touch[k + 'Edge'] = true; });
    const off = () => { touch[k] = false; };
    b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
  }
}

const padPrev = {};
function padState(i) {
  const gp = (navigator.getGamepads ? navigator.getGamepads() : [])[i];
  if (!gp || !gp.connected) return null;
  const b = n => !!(gp.buttons[n] && gp.buttons[n].pressed);
  let x = gp.axes[0] || 0, z = gp.axes[1] || 0;
  if (Math.hypot(x, z) < 0.2) { x = 0; z = 0; }
  if (b(14)) x = -1; if (b(15)) x = 1; if (b(12)) z = -1; if (b(13)) z = 1;
  const jump = b(0), shove = b(2) || b(1) || b(5) || b(7), start = b(9);
  const prev = padPrev[i] || {};
  const s = { x, z, jump, shove, jumpEdge: jump && !prev.jump, shoveEdge: shove && !prev.shove, startEdge: start && !prev.start };
  padPrev[i] = { jump, shove, start };
  return s;
}

const cache = {};
// Call once per frame before reading devices.
export function pollInput() {
  for (const id of ['kb1', 'kb2']) {
    const m = KB[id];
    let x = (any(m.right, keys) ? 1 : 0) - (any(m.left, keys) ? 1 : 0);
    let z = (any(m.down, keys) ? 1 : 0) - (any(m.up, keys) ? 1 : 0);
    cache[id] = { x, z, jump: any(m.jump, keys), shove: any(m.shove, keys), jumpEdge: any(m.jump, pressedThisFrame), shoveEdge: any(m.shove, pressedThisFrame) };
  }
  for (let i = 0; i < 4; i++) cache['pad' + i] = padState(i);
  cache.touch = { x: touch.x, z: touch.z, jump: touch.jump, shove: touch.shove, jumpEdge: touch.jumpEdge, shoveEdge: touch.shoveEdge };
  touch.jumpEdge = touch.shoveEdge = false;
  cache.startEdge = pressedThisFrame.has('Enter') || pressedThisFrame.has('NumpadEnter') || [0, 1, 2, 3].some(i => cache['pad' + i] && cache['pad' + i].startEdge);
  pressedThisFrame.clear();
}
export function read(id) { return cache[id] || { x: 0, z: 0 }; }
export function startPressed() { return !!cache.startEdge; }
// Which devices pressed jump this frame (for joining).
export function joinPresses() { return Object.keys(cache).filter(k => cache[k] && cache[k].jumpEdge && k !== 'touch'); }
export function deviceLabel(id) {
  return { kb1: 'Keyboard 1', kb2: 'Keyboard 2', touch: 'Touch', pad0: 'Gamepad 1', pad1: 'Gamepad 2', pad2: 'Gamepad 3', pad3: 'Gamepad 4' }[id] || id;
}
