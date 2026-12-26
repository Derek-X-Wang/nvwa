'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const retained = fs.readFileSync(path.join(__dirname, '../89-s974-wall-contact/physics.js'), 'utf8');
const reference = fs.readFileSync(path.join(__dirname, 'reference.js'), 'utf8');
console.log('STATIC_PROCESS', JSON.stringify({pid:process.pid,startedAt:new Date(Date.now()-1000*process.uptime()).toISOString(),command:'node experiments/91-s974-wall-reference/check.cjs'}));
new Function('assert', 'performance', 'process', retained + '\n' + reference)(assert, performance, process);
