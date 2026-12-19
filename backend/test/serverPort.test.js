const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { resolveServerPort } = require('../utils/serverPort');

test('the installed port takes precedence on the local server', t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lynx-port-'));
    const portFile = path.join(directory, 'server_port.txt');
    const configFile = path.join(directory, 'server_config.json');
    t.after(() => {
        fs.unlinkSync(portFile);
        fs.unlinkSync(configFile);
        fs.rmdirSync(directory);
    });

    fs.writeFileSync(configFile, '{"baseUrl":"http://localhost:3000"}');
    fs.writeFileSync(portFile, '3001\r\n');
    assert.equal(resolveServerPort(directory, { PORT: '3000' }), 3001);
    assert.equal(resolveServerPort(directory, { PORT: '10000', RENDER: 'true' }), 10000);
    assert.equal(fs.readFileSync(portFile, 'utf8'), '3001\r\n');

    fs.writeFileSync(portFile, '3001invalid');
    assert.throws(() => resolveServerPort(directory, { PORT: '3000' }), /Invalid API port/);
});
