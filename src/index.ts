import './config/env.js';
import { createServer } from 'http';
import { app, corsOptions } from './app.js';
import { createSocketServer } from './socket.js';

const httpServer = createServer(app);
app.set('io', createSocketServer(httpServer, corsOptions));

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => {
  console.log(`✅ CRM Backend running on http://localhost:${PORT}`);
});
