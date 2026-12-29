const zoomAt = (e, times) => {
  const r = stage.getBoundingClientRect(),
    x = e.clientX - r.left,
    y = e.clientY - r.top,
    k = clamp(goal.k * times, 0.4, 5);
  fly(
    {
      x: x - ((x - goal.x) * k) / goal.k,
      y: y - ((y - goal.y) * k) / goal.k,
      k,
    },
    0,
    true,
  );
};
