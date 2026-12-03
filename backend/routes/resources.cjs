const express = require('express');

// Read-only student directory. Dependency injection keeps route tests off MySQL.
function createResourceRouter(service = require('../services/resourceService.cjs')) {
  const router = express.Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.get('/', async (_req, res) => {
    try { res.json(await service.getAllResources({ includeInactive: false })); }
    catch { res.status(500).json({ error: 'Unable to load campus resources.' }); }
  });
  router.get('/:id', async (req, res) => {
    if (!/^[1-9]\d*$/.test(req.params.id) || Number(req.params.id) > 4294967295) {
      return res.status(400).json({ error: 'Invalid resource id.' });
    }
    try {
      const resource = await service.getResourceById(Number(req.params.id), { includeInactive: false });
      if (!resource) return res.status(404).json({ error: 'Resource not found.' });
      res.json(resource);
    } catch { res.status(500).json({ error: 'Unable to load this resource.' }); }
  });
  return router;
}
module.exports = { createResourceRouter };
