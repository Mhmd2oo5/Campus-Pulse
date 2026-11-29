// No admin HTTP routes or session contract exist yet. Do not guess URLs here.
// Future adapters must use authenticated APIs with server-enforced admin roles.
// See frontend/ADMIN-INTEGRATION.md for the internal callback contract.
export const adminApi = Object.freeze({
  getSession: null,
  getAllResources: null,
  getAllReports: null,
  createResource: null,
  updateResource: null,
  setResourceActiveStatus: null,
  setReportModerated: null,
});
