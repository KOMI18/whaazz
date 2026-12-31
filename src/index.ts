import './config/env.js';
import { createServer } from 'http';
import { app, corsOptions } from './app.js';
import { settlePendingPayments } from './services/payment.service.js';
import { settlePendingOrders } from './services/order-payment.service.js';
import { settlePayouts } from './services/wallet.service.js';
import { createSocketServer } from './socket.js';

const httpServer = createServer(app);
app.set('io', createSocketServer(httpServer, corsOptions));

// Prend en compte les paiements validés après la fermeture de la page
setInterval(settlePendingPayments, 60_000);
setInterval(settlePendingOrders, 60_000);
setInterval(settlePayouts, 60_000);

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => {
  console.log(`✅ CRM Backend running on http://localhost:${PORT}`);
});
