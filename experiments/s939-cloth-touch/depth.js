/* Solid-cylinder depth clipping for the orthographic canvas. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ClothDepth = api;
})(globalThis, function () {
  'use strict';

  function bounds(points) {
    return {
      left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
      top: Math.min(...points.map(p => p.y)), bottom: Math.max(...points.map(p => p.y)),
    };
  }
  function overlaps(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }
  function plane(a, b, c) {
    const x1 = b.x - a.x, y1 = b.y - a.y, z1 = b.z - a.z;
    const x2 = c.x - a.x, y2 = c.y - a.y, z2 = c.z - a.z;
    const det = x1 * y2 - x2 * y1;
    if (Math.abs(det) < 1e-12) return null;
    const x = (z1 * y2 - z2 * y1) / det;
    const y = (x1 * z2 - x2 * z1) / det;
    return p => a.z + x * (p.x - a.x) + y * (p.y - a.y);
  }

  function solidFacet(points) {
    const depth = plane(...points);
    if (!depth) return null;
    let area = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      area += a.x * b.y - b.x * a.y;
    }
    const sign = Math.sign(area);
    const halfPlanes = points.map((a, i) => {
      const b = points[(i + 1) % points.length];
      return p => sign * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
    });
    // Inside the projected face AND behind its true interpolated depth.
    halfPlanes.push(p => depth(p) - p.z);
    return { box: bounds(points), halfPlanes };
  }

  function mix(a, b, t) {
    return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z) };
  }

  function occludedPolygons(points, facets) {
    const box = bounds(points);
    const cuts = [];
    for (const facet of facets) {
      if (!overlaps(box, facet.box)) continue;
      let polygon = points;
      for (const halfPlane of facet.halfPlanes) {
        const next = [];
        for (let i = 0; i < polygon.length; i++) {
          const a = polygon[i], b = polygon[(i + 1) % polygon.length];
          const da = halfPlane(a), db = halfPlane(b);
          if (da >= 0) next.push(a);
          if ((da >= 0) !== (db >= 0)) next.push(mix(a, b, da / (da - db)));
        }
        polygon = next;
        if (polygon.length < 3) break;
      }
      if (polygon.length >= 3) cuts.push(polygon);
    }
    return cuts;
  }

  // Intersect each segment with the same opaque half planes. Return the
  // complement of their union, so threads use the same depth as cloth faces.
  function visibleSegments(points, facets) {
    const [a, b] = points;
    const box = bounds(points);
    const cuts = [];
    for (const facet of facets) {
      if (!overlaps(box, facet.box) && !(box.left <= facet.box.right && box.right >= facet.box.left &&
          box.top <= facet.box.bottom && box.bottom >= facet.box.top)) continue;
      let low = 0, high = 1;
      for (const halfPlane of facet.halfPlanes) {
        const da = halfPlane(a), db = halfPlane(b);
        if (da < 0 && db < 0) { low = 1; high = 0; break; }
        if (da < 0) low = Math.max(low, da / (da - db));
        if (db < 0) high = Math.min(high, da / (da - db));
        if (low >= high) break;
      }
      if (low < high) cuts.push([low, high]);
    }
    cuts.sort((a, b) => a[0] - b[0]);
    const lines = [];
    let start = 0;
    for (const [low, high] of cuts) {
      if (low > start) lines.push([mix(a, b, start), mix(a, b, low)]);
      start = Math.max(start, high);
    }
    if (start < 1) lines.push([mix(a, b, start), b]);
    return lines;
  }

  return { solidFacet, occludedPolygons, visibleSegments };
});
