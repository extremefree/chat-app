import { createServer } from 'http';
import { parse } from 'url';
import next from 'next';
import { WebSocketServer } from 'ws';
import type { IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import {
  setupChatHandler,
  broadcastClearMessages,
  broadcastRecallMessage,
  kickByUsername,
  broadcastAdminChange,
  broadcastUserMuted,
  broadcastUserDeleted,
  broadcastAnnouncement,
  getOnlineClientsSnapshot,
} from './ws-handlers/chat';

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOSTNAME || 'localhost';
const PORT = parseInt(process.env.DEPLOY_RUN_PORT || process.env.PORT || '5000', 10);

// Create Next.js app
const app = next({ dev, hostname, port: PORT });
const handle = app.getRequestHandler();

// ─── 跨模块广播桥接：供 API Routes 使用 ────────────
globalThis.__chatBroadcast = {
  broadcastClearMessages,
  broadcastRecallMessage,
  kickByUsername,
  broadcastAdminChange,
  broadcastUserMuted,
  broadcastUserDeleted,
  broadcastAnnouncement,
  getOnlineClients: getOnlineClientsSnapshot,
};

// ─── WS 路由注册 ────────────────────────────────
const wssMap = new Map<string, WebSocketServer>();

function registerWsEndpoint(path: string): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });
  wssMap.set(path, wss);
  return wss;
}

function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
  const { pathname } = new URL(req.url!, `http://${req.headers.host}`);
  const wss = wssMap.get(pathname);
  if (wss) {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  } else if (!dev) {
    socket.destroy();
  }
}

// ─── 注册端点 & 绑定业务逻辑 ──────────────────────
const chatWss = registerWsEndpoint('/ws/chat');
setupChatHandler(chatWss);

app.prepare().then(() => {
  const server = createServer(async (req, res) => {
    try {
      const parsedUrl = parse(req.url!, true);
      await handle(req, res, parsedUrl);
    } catch (err) {
      console.error('Error occurred handling', req.url, err);
      res.statusCode = 500;
      res.end('Internal server error');
    }
  });
  server.once('error', err => {
    console.error(err);
    process.exit(1);
  });

  server.on('upgrade', handleUpgrade);

  server.listen(PORT, () => {
    console.log(
      `> Server listening at http://${hostname}:${PORT} as ${
        dev ? 'development' : process.env.NODE_ENV
      }`,
    );
  });
});
