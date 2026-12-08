// Attachment offsets are in pixels relative to the instance origin.
export function worldAnchor(body, point) {
  if (!body) return point;
  const angle = (body.angle || 0) * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: body.x + c * point.x - s * point.y, y: body.y + s * point.x + c * point.y };
}

export function localAnchor(body, point) {
  if (!body) return { ...point };
  const angle = (body.angle || 0) * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle), dx = point.x - body.x, dy = point.y - body.y;
  return { x: c * dx + s * dy, y: c * dy - s * dx };
}
