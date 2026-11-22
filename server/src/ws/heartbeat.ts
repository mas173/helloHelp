import WebSocket from 'ws';

interface ExtendedWebSocket extends WebSocket {
  isAlive: boolean;
}

export function setupHeartbeat(wss: WebSocket.Server): void {
  wss.on('connection', (ws: WebSocket) => {
    const extWs = ws as ExtendedWebSocket;
    extWs.isAlive = true;

    extWs.on('pong', () => {
      extWs.isAlive = true;
    });
  });

  const interval = setInterval(() => {
    wss.clients.forEach(client => {
      const extClient = client as ExtendedWebSocket;
      if (!extClient.isAlive) {
        extClient.terminate();
        return;
      }
      extClient.isAlive = false;
      extClient.ping();
    });
  }, 30_000);

  wss.on('close', () => {
    clearInterval(interval);
  });
}
