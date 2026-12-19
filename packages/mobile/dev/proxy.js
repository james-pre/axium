// An HTTP proxy for the emulator, so apps reach the dev server by the host's names for it
import { createServer, request } from 'node:http';
import { connect } from 'node:net';

const port = Number(process.argv[2] ?? 8899);

const server = createServer((incoming, outgoing) => {
	const url = new URL(incoming.url);
	const forward = request(
		{ host: url.hostname, port: url.port || 80, path: url.pathname + url.search, method: incoming.method, headers: incoming.headers },
		response => {
			outgoing.writeHead(response.statusCode, response.headers);
			response.pipe(outgoing);
		}
	);
	forward.on('error', () => outgoing.destroy());
	incoming.pipe(forward);
});

server.on('connect', (incoming, client, head) => {
	const [host, targetPort] = incoming.url.split(':');
	console.log(new Date().toISOString(), 'CONNECT', incoming.url);
	const upstream = connect(Number(targetPort), host, () => {
		client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
		upstream.write(head);
		upstream.pipe(client);
		client.pipe(upstream);
	});
	upstream.on('error', error => {
		console.log('upstream error', incoming.url, error.code);
		client.destroy();
	});
	client.on('error', () => upstream.destroy());
});

server.listen(port, '127.0.0.1', () => console.log('Proxy listening on 127.0.0.1:' + port));
