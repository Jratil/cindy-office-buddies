'use strict';

// The only way out of a program in the sandbox (box.cjs): a proxy on this computer, open for one run. It lets encrypted
// connections (CONNECT) and plain requests through to the very addresses the extension declares, with the key of the run,
// and refuses everything else. Nothing is decrypted, and a redirect is an address the program has to ask for like any other.
const { randomBytes } = require('node:crypto');
const dns = require('node:dns/promises');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const { pipeline } = require('node:stream');

const LISTED = 5;
// Headers about one connection, which end here in both directions with those that `connection` names, and `expect`, which the
// gate has answered by then.
const HOP = ['connection', 'expect', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer',
  'transfer-encoding', 'upgrade'];

const LOCAL = new net.BlockList();
for (const [address, bits] of [['0.0.0.0', 8], ['127.0.0.0', 8], ['169.254.0.0', 16]]) LOCAL.addSubnet(address, bits, 'ipv4');
for (const [address, bits] of [['::', 96], ['fe80::', 10]]) LOCAL.addSubnet(address, bits, 'ipv6');

// This computer itself: loopback, link-local and unspecified addresses, also written as IPv6, and those its network has now.
function isLocal(address) {
  const plain = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] || address;
  return !net.isIP(plain) || LOCAL.check(plain, net.isIPv4(plain) ? 'ipv4' : 'ipv6') ||
    Object.values(os.networkInterfaces()).some(list => list.some(own => own.address === plain));
}

function onward(headers) {
  const gone = new Set([...HOP, ...String(headers.connection || '').toLowerCase().split(',').map(name => name.trim())]);
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !gone.has(name)));
}

// `name:port` as a request writes it, or null for anything else.
function authority(text, usual) {
  const m = /^(\[[0-9a-f:.]{2,45}\]|[a-z0-9._-]{1,253})(?::(\d{1,5}))?$/i.exec(text);
  const port = m && Number(m[2] || usual);
  return port ? { host: m[1].toLowerCase(), port } : null;
}

// An address the way an extension file writes it, so that a refused one can be compared with the file.
const written = (secure, { host, port }) => (secure ? '' : 'http://') + host + (port === (secure ? 443 : 80) ? '' : ':' + port);

// `hosts` is [{host, port, secure}]. `proxy` is the address for HTTP_PROXY and HTTPS_PROXY, `refused` lists the first few
// addresses that were not let through. Tests look up names and connect in their own way.
async function openGate(hosts, { resolve = name => dns.lookup(name, { all: true }), connect = net.connect } = {}) {
  const key = randomBytes(24).toString('hex');
  const auth = 'Basic ' + Buffer.from('multica:' + key).toString('base64');
  const declared = new Set(hosts.map(h => written(h.secure, h)));
  const refused = new Set();
  const sockets = new Set();
  let closed = false;

  function track(socket) {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    if (closed) socket.destroy();
    return socket;
  }

  function refuse(name, status) {
    if (refused.size < LISTED) refused.add(name);
    return status;
  }

  // The status a request is turned down with, or 0. Some clients ask once without the key and again with it, so an address
  // that was let through in the end is not listed.
  function verdict(request, name) {
    if (request.headers['proxy-authorization'] !== auth) return refuse(name, 407);
    if (!declared.has(name)) return refuse(name, 403);
    refused.delete(name);
    return 0;
  }

  // The connection goes to the very addresses that were checked: looked up a second time, the name could stand for this
  // computer.
  async function reach(name, at) {
    const found = await resolve(at.host);
    if (closed || !found.length) throw new Error('NO_ADDRESS');
    if (found.some(({ address }) => isLocal(address))) return refuse(name, null);
    return track(connect({ ...at, lookup: (_, options, done) => options.all ? done(null, found) :
      done(null, found[0].address, found[0].family) }));
  }

  const ending = status => ({ ...(status === 407 && { 'proxy-authenticate': 'Basic realm="multica"' }), connection: 'close', 'content-length': '0' });

  async function forward(request, response) {
    let socket;
    const answer = (status) => {
      if (response.headersSent || response.destroyed) return response.destroy();
      response.writeHead(status, ending(status));
      response.end();
    };
    response.on('error', () => {});
    try {
      const m = /^(https?):\/\/([^/?#]+)([^#]*)$/i.exec(request.url);
      const secure = m?.[1].toLowerCase() === 'https';
      const at = m && authority(m[2], secure ? 443 : 80);
      if (!at) return answer(400);
      const name = written(secure, at);
      // An encrypted address asked for in the open is refused: only the program itself may encrypt for it.
      const status = secure ? refuse(name, 403) : verdict(request, name);
      if (status) return answer(status);
      socket = await reach(name, at);
      if (!socket) return answer(403);
      // The server is told the host that was checked, whatever the program wrote.
      const headers = { ...onward(request.headers), host: at.host + (at.port === 80 ? '' : ':' + at.port) };
      if (request.headers['transfer-encoding']) headers['transfer-encoding'] = 'chunked';
      const upstream = http.request({ createConnection: () => socket, method: request.method,
        path: m[3].startsWith('/') ? m[3] : '/' + m[3], headers });
      // Once a reply has begun it can only be passed on or cut off, which `pipeline` does when it breaks.
      let begun = false;
      upstream.on('error', () => begun || answer(502));
      upstream.on('response', (reply) => {
        try { response.writeHead(reply.statusCode, onward(reply.headers)); }
        catch { return answer(502); }
        begun = true;
        pipeline(reply, response, () => {});
      });
      request.on('error', () => upstream.destroy());
      response.on('close', () => upstream.destroy());
      request.pipe(upstream);
    } catch {
      socket?.destroy();
      answer(502);
    }
  }

  async function tunnel(request, client, head) {
    let open = false;
    const answer = (status) => {
      if (open) return client.end();
      client.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\n` +
        Object.entries(ending(status)).map(([name, value]) => `${name}: ${value}\r\n`).join('') + '\r\n');
    };
    try {
      const at = authority(request.url, 443);
      if (!at) return answer(400);
      const name = written(true, at);
      const status = verdict(request, name);
      if (status) return answer(status);
      const upstream = await reach(name, at);
      if (!upstream) return answer(403);
      upstream.once('connect', () => {
        open = true;
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        upstream.pipe(client).pipe(upstream);
      });
      upstream.once('close', () => answer(502));
      client.once('close', () => upstream.destroy());
      if (client.destroyed) upstream.destroy();
    } catch {
      answer(502);
    }
  }

  const server = http.createServer({ maxHeaderSize: 64 * 1024, keepAliveTimeout: 0 }, forward);
  server.maxConnections = 32;
  server.on('connection', track);
  server.on('connect', tunnel);
  await new Promise((done, failed) => {
    server.once('error', failed);
    server.listen(0, '127.0.0.1', done);
  });
  server.on('error', () => {});
  const { port } = server.address();
  return {
    port,
    proxy: `http://multica:${key}@127.0.0.1:${port}`,
    refused: () => [...refused],
    close() {
      closed = true;
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}

module.exports = { openGate, isLocal };
