import { Server as HttpServer } from 'http';
import { CorsOptions } from 'cors';
import { Server } from 'socket.io';
import prisma from './config/prisma.js';
import { COOKIE_NAME, verifySession } from './utils/session.js';

// Un ancien cookie peut coexister avec le nouveau : on teste toutes les valeurs reçues.
const userFromCookies = (header = ''): string | null => {
  const tokens = header
    .split(';')
    .map((c) => c.trim())
    .filter((c) => c.startsWith(`${COOKIE_NAME}=`))
    .map((c) => c.slice(COOKIE_NAME.length + 1));
  for (const token of tokens) {
    try {
      return verifySession(token);
    } catch {
      // valeur suivante
    }
  }
  return null;
};

export const createSocketServer = (httpServer: HttpServer, cors: CorsOptions) => {
  const io = new Server(httpServer, { cors });

  io.use((socket, next) => {
    const userId = userFromCookies(socket.handshake.headers.cookie);
    if (!userId) return next(new Error('Non authentifié'));
    socket.data.userId = userId;
    next();
  });

  io.on('connection', (socket) => {
    socket.on('join_instance', async (instanceName: unknown) => {
      if (typeof instanceName !== 'string') return;
      try {
        const agent = await prisma.agent.findFirst({
          where: { instanceName, userId: socket.data.userId },
          select: { id: true },
        });
        if (agent) await socket.join(instanceName);
      } catch (error) {
        console.error('Erreur join_instance:', error);
      }
    });
  });

  return io;
};
