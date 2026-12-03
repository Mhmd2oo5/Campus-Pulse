// Read-only routes return the existing resourceService SELECT shapes.
export const resourceApi = Object.freeze({
  listUrl: '/api/resources',
  detailUrl: id => `/api/resources/${encodeURIComponent(id)}`,
});
