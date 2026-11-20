/**
 * Homepage "gravity fabric": a grid behind the hero that bends towards the
 * pointer. Frames are only drawn while the grid is moving, never while the tab
 * is hidden, and the pointer has no effect when reduced motion is requested.
 * The line colour comes from the --fabric-line CSS custom property.
 */
(() => {
  const canvas = document.querySelector('.home-hero__fabric');
  if (!canvas) return;

  const context = canvas.getContext('2d');
  if (!context) return;

  const spacing = 80;
  const radius = 400;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const mouse = { x: -1000, y: -1000, active: false };
  let points = [];
  let rows = 0;
  let columns = 0;
  let frame = 0;
  let layoutFrame = 0;

  function initialize() {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * pixelRatio);
    canvas.height = Math.round(window.innerHeight * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    columns = Math.ceil(window.innerWidth / spacing) + 1;
    rows = Math.ceil(window.innerHeight / spacing) + 1;
    points = Array.from({ length: columns }, (_, column) =>
      Array.from({ length: rows }, (_, row) => ({
        originalX: column * spacing,
        originalY: row * spacing,
        x: column * spacing,
        y: row * spacing,
      })),
    );
    schedule();
  }

  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(render);
  }

  function scheduleLayout() {
    if (layoutFrame) return;
    layoutFrame = requestAnimationFrame(() => {
      layoutFrame = 0;
      initialize();
    });
  }

  function render() {
    frame = 0;
    let moving = false;

    for (const column of points) {
      for (const point of column) {
        const deltaX = mouse.x - point.originalX;
        const deltaY = mouse.y - point.originalY;
        const distance = Math.hypot(deltaX, deltaY);
        const force =
          mouse.active && !reducedMotion.matches && distance < radius
            ? ((radius - distance) / radius) ** 2 * 0.8
            : 0;
        const targetX = point.originalX + deltaX * force;
        const targetY = point.originalY + deltaY * force;

        if (Math.abs(targetX - point.x) + Math.abs(targetY - point.y) > 0.05) {
          point.x += (targetX - point.x) * 0.15;
          point.y += (targetY - point.y) * 0.15;
          moving = true;
        } else {
          point.x = targetX;
          point.y = targetY;
        }
      }
    }

    context.clearRect(0, 0, window.innerWidth, window.innerHeight);
    context.beginPath();
    // Read each frame so theme changes (the .dark class) apply immediately.
    context.strokeStyle = getComputedStyle(canvas).getPropertyValue('--fabric-line');
    context.lineWidth = 1;

    for (let row = 0; row < rows; row += 1) {
      context.moveTo(points[0][row].x, points[0][row].y);
      for (let column = 1; column < columns; column += 1) {
        context.lineTo(points[column][row].x, points[column][row].y);
      }
    }

    for (let column = 0; column < columns; column += 1) {
      context.moveTo(points[column][0].x, points[column][0].y);
      for (let row = 1; row < rows; row += 1) {
        context.lineTo(points[column][row].x, points[column][row].y);
      }
    }

    context.stroke();
    if (moving) schedule();
  }

  function resetPointer() {
    mouse.active = false;
    schedule();
  }

  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      mouse.x = event.clientX;
      mouse.y = event.clientY;
      mouse.active = true;
      schedule();
    },
    { passive: true },
  );
  document.documentElement.addEventListener('pointerleave', resetPointer);
  window.addEventListener('blur', resetPointer);
  window.addEventListener('resize', scheduleLayout, { passive: true });
  document.addEventListener('visibilitychange', schedule);
  reducedMotion.addEventListener('change', schedule);
  window.addEventListener('themeChanged', schedule);
  document.addEventListener('DOMContentLoaded', schedule);

  initialize();
})();
