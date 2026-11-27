// Relay for a private game room. The room code itself is the shared secret.
// Never use predictable codes or publicly share a code for an active game.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/' && request.method === 'GET') {
      return new Response('Robot Ring relay is online. Connect with WebSocket.', { headers: {'content-type':'text/plain; charset=utf-8','cache-control':'no-store'} });
    }
    const match = url.pathname.match(/^\/room\/([a-f0-9]{32})$/i);
    const role = url.searchParams.get('role');
    if (!match || !['game','controller'].includes(role)) return new Response('Not found', {status:404});
    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('WebSocket required', {status:426});
    return env.ROOMS.get(env.ROOMS.idFromName(match[1].toLowerCase())).fetch(request);
  }
};

export class RobotRoom {
  constructor(ctx) { this.ctx = ctx; }
  async fetch(request) {
    const role = new URL(request.url).searchParams.get('role');
    if (!['game','controller'].includes(role)) return new Response('Invalid role', {status:400});
    const sockets = this.ctx.getWebSockets();
    if (sockets.some(s => s.deserializeAttachment()?.role === role)) return new Response('Role already connected', {status:409});
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.serializeAttachment({role});
    this.ctx.acceptWebSocket(server);
    this.notify();
    return new Response(null, {status:101, webSocket:client});
  }
  notify(excludeRole = null) {
    const sockets = this.ctx.getWebSockets().filter(s => s.deserializeAttachment()?.role !== excludeRole);
    const roles = sockets.map(s => s.deserializeAttachment()?.role);
    const message = JSON.stringify({type:'peers',game:roles.includes('game'),controller:roles.includes('controller')});
    for (const s of sockets) try { s.send(message); } catch (_) {}
  }
  async webSocketMessage(ws, raw) {
    if (ws.deserializeAttachment()?.role !== 'controller' || typeof raw !== 'string' || raw.length > 512) return;
    let d; try { d = JSON.parse(raw); } catch (_) { return; }
    if (!d || d.type !== 'input' || typeof d.x !== 'number' || typeof d.y !== 'number' || !Number.isFinite(d.x) || !Number.isFinite(d.y) || Math.abs(d.x)>1 || Math.abs(d.y)>1 || !['','jab','cross','uppercut','hook'].includes(d.attack)) return;
    const safe = JSON.stringify({type:'input',x:d.x,y:d.y,attack:d.attack});
    for (const peer of this.ctx.getWebSockets()) if (peer.deserializeAttachment()?.role === 'game') try { peer.send(safe); } catch (_) {}
  }
  async webSocketClose(ws) { try { ws.close(); } catch (_) {} this.notify(ws.deserializeAttachment()?.role); }
  async webSocketError(ws) { try { ws.close(1011,'Connection error'); } catch (_) {} this.notify(ws.deserializeAttachment()?.role); }
}
