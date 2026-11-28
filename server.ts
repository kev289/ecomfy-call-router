import { createServer } from "node:http";
import next from "next";
import { WebSocketServer } from "ws";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT ?? 3000);

const app = next({ dev, port });
await app.prepare(); // Next debe estar listo antes de recibir peticiones
const handle = app.getRequestHandler();
const handleNextUpgrade = app.getUpgradeHandler();

const server = createServer((req, res) => handle(req, res));
// noServer: nosotros decidimos qué conexiones van a ws
const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  if (pathname === "/ws") {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
    return;
  }
  handleNextUpgrade(req, socket, head); // p. ej. la recarga en caliente
});

wss.on("connection", (ws) => ws.send(JSON.stringify({ type: "connected" })));

server.listen(port, () => console.log(`http://localhost:${port}`));
