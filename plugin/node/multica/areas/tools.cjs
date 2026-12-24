'use strict';

// The MCP servers of the workspace that agents may be given. Their settings hold keys: none is read from an answer, and
// what adds a server or changes one is left to the command page.
const { idOf, line, rowsOf } = require('./support.cjs');

const tool = x => idOf(x.id) && { id: idOf(x.id), name: line(x.name, 120), transport: line(x.transport, 40) };

module.exports = {
  key: 'tools',
  groups: ['workspace mcp'],
  skip: ['workspace mcp add', 'workspace mcp update'],
  reads: { list: { run: ['workspace', 'mcp', 'list'], rows: answer => rowsOf(answer, 'servers'), row: tool } },
  acts: { remove: { run: ['workspace', 'mcp', 'remove', '{id}'], danger: true } },
};
