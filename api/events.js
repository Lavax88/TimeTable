const { EventsRepository } = require('./lib/events-repository');

function createHandler(repository = new EventsRepository()) {
  return async (req, res) => {
    try {
      const data = await repository.getData();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.status(200).json(data);
    } catch (err) {
      console.error('Edge Config read failed:', err.message || err);
      res.status(503).json({ error: 'Schedule events temporarily unavailable.' });
    }
  };
}

const handler = createHandler();
handler.createHandler = createHandler;
module.exports = handler;
