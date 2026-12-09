import type { ServerResponse } from 'node:http';

/** Server-Sent Events hub: tells every open client which data changed so it can refetch. */
export function createEventHub() {
  const clients = new Set<ServerResponse>();

  const send = (res: ServerResponse, event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const ping = setInterval(() => {
    for (const res of clients) res.write(': ping\n\n');
  }, 25_000);
  ping.unref();

  return {
    add(res: ServerResponse) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 2000\n\n');
      clients.add(res);
      res.on('close', () => clients.delete(res));
    },
    /** A named event for every client ("reminder"). */
    emit(event: string, data: unknown) {
      for (const res of clients) send(res, event, data);
    },
    broadcast(topics: string[]) {
      for (const res of clients) send(res, 'change', { topics });
    },
    get size() {
      return clients.size;
    },
    close() {
      clearInterval(ping);
      for (const res of clients) res.end();
      clients.clear();
    },
  };
}

export type EventHub = ReturnType<typeof createEventHub>;
