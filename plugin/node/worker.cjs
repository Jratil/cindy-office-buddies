'use strict';

// Cindy loads this entry with createRequire. stdout is reserved for JSON-RPC.
const readline = require('node:readline');
const { createHandler, serialize } = require('./multica/handler.cjs');
const handle = serialize(createHandler({ runProgram: options => require('./shared/isolation.cjs').runProgram(options) }));
// A line of their own: a program of an extension never keeps the board waiting.
let extensions;
const extension = (method, params) => {
  extensions ||= require('./multica/extensions/handler.cjs').createExtensionHandler();
  return extensions(method, params);
};
const reply = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');

readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', async line => {
  let request;
  try { request = JSON.parse(line); }
  catch { return reply({ id: null, error: { code: -32700, message: 'Parse error' } }); }
  if (request?.jsonrpc !== '2.0' || typeof request.method !== 'string') {
    return reply({ id: null, error: { code: -32600, message: 'Invalid request' } });
  }
  const { id, method, params } = request;
  if (id === undefined) return;
  if (!(Number.isSafeInteger(id) || (typeof id === 'string' && id.length <= 256))) {
    return reply({ id: null, error: { code: -32600, message: 'Invalid request' } });
  }
  reply({ id, result: await (method.startsWith('extension/') ? extension : handle)(method, params) });
});
