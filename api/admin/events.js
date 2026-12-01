const { EventsRepository } = require('../lib/events-repository');

function unauthorized(res, msg) {
  res.status(401).json({ error: msg || 'Unauthorized: Incorrect password.' });
}

function createHandler(
  repository = new EventsRepository(),
  getAdminPassword = () => process.env.ADMIN_PASSWORD || ''
) {
  return async (req, res) => {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const adminPassword = getAdminPassword();
    if (!adminPassword) {
      return res.status(503).json({ error: 'Admin authentication is not configured.' });
    }

    const body = req.body || {};
    if (body.password !== adminPassword) {
      return unauthorized(res);
    }

    const action = body.action;

    if (action === 'verify') {
      return res.status(200).json({ success: true });
    }

    try {
      const result = await repository.applyMutation(action, body);
      res.status(200).json(result);
    } catch (err) {
      console.error('Admin events error:', err.message || err);
      const statusCode = err.statusCode || 500;
      res.status(statusCode).json({ error: `Failed to update events: ${err.message}` });
    }
  };
}

const handler = createHandler();
handler.createHandler = createHandler;
module.exports = handler;
