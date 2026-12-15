'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { contextStorage } = require('../utils/context');

// The switch uses outlet records and JWTs, so keep the unrelated login integrations disconnected.
for (const name of ['controllers/public/licenseManager', 'modules/sheetService', 'modules/clientSetup', 'modules/emailService']) {
    const id = require.resolve('../' + name);
    require.cache[id] = { id, loaded: true, exports: {} };
}
const otp = require('../services/outletSwitchOtp.service');
const sent = new Map();
otp.sendOutletSwitchOtp = async (_db, identity, email) => {
    sent.set(identity.targetId, email);
    return 'SENT';
};
otp.verifyOutletSwitchOtp = async (_db, identity, email, code) => {
    if (sent.get(identity.targetId) !== email || code !== '123456') return false;
    sent.delete(identity.targetId);
    return true;
};
const { requestOutletSwitchOtp, switchOutlet } = require('../controllers/auth/login.controller');
const { sign, verify } = require('../utils/jwt.util');
const authenticate = require('../middlewares/auth.middleware');

test('linked outlet login switches the ORM scope only for an authorized matching account', async () => {
    const outlets = [
        { id: 1, is_master: true, outlet_code: 'PARENT' },
        { id: 2, parent_outlet_id: 1, outlet_code: 'CHILD', contact_email: 'child@example.com' },
        { id: 3, is_master: true, outlet_code: 'UNRELATED' },
        { id: 4, parent_outlet_id: 1, outlet_code: 'OTHER-CHILD', contact_email: 'otherchild@example.com' },
    ];
    const users = [
        { id: 10, outlet_id: 1, username: 'manager', password_hash: 'fixture-linked', role: 'ADMIN', is_active: true },
        { id: 40, outlet_id: 4, username: 'manager', password_hash: 'fixture-other', role: 'ADMIN', is_active: true },
    ];
    const checkScope = id => assert.equal(contextStorage.getStore().get('authenticated_outlet_id'), id);
    const calls = [];
    const db = { models: {
        outlets: { findAll: async () => outlets },
        users: {
            async findOne({ where }) {
                checkScope(where.outlet_id);
                return users.find(user => Object.entries(where).every(([field, value]) => user[field] === value));
            },
            async findOrCreate({ where, defaults }) {
                checkScope(where.outlet_id);
                calls.push(where.outlet_id);
                const user = { id: where.outlet_id * 10 + 1, ...where, ...defaults };
                users.push(user);
                return [user, true];
            },
        },
        audit_logs: { create: async row => checkScope(row.outlet_id) },
        property_info: { findOne: async ({ where }) => { checkScope(where.outlet_id); return null; } },
    } };
    const invoke = async (source, target, userId, claims = {}, handler = switchOutlet, code) => {
        const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
        await contextStorage.run(new Map([['authenticated_outlet_id', source]]), async () => {
            await handler({ propertyDb: db, user: { outlet_id: source, id: userId, ...claims },
                body: { target_outlet_id: target, otp: code, email: 'untrusted@example.com' } }, res);
            checkScope(source);
        });
        return res;
    };
    assert.equal((await invoke(1, 2, 10)).code, 403);
    assert.equal((await invoke(1, 2, 10, {}, requestOutletSwitchOtp)).body.requires_otp, true);
    assert.equal(sent.get(2), 'child@example.com');
    assert.equal((await invoke(1, 2, 10, {}, switchOutlet, '547821')).code, 403);
    assert.deepEqual(calls, []);
    const child = await invoke(1, 2, 10, {}, switchOutlet, '123456');
    assert.equal(child.code, 200);
    assert.equal(verify(child.body.token).outlet_id, 2);
    const childClaims = verify(child.body.token);
    assert.equal(childClaims.user_id, 21);
    assert.equal(childClaims.linked_admin_user_id, 10);
    assert.equal(users.find(user => user.id === 21).password_hash, '!linked-admin-login-only');
    assert.equal((await invoke(1, 3, 10)).code, 403);
    assert.equal((await invoke(1, 2, 10, {}, switchOutlet, '123456')).code, 403);
    await invoke(1, 4, 10, {}, requestOutletSwitchOtp);
    const otherChild = await invoke(1, 4, 10, {}, switchOutlet, '123456');
    assert.equal(verify(otherChild.body.token).user_id, 41);
    assert.notEqual(childClaims.username, verify(otherChild.body.token).username);
    assert.equal((await invoke(2, 1, 21, childClaims)).code, 200);
    assert.equal((await invoke(2, 4, 21, childClaims)).code, 403);
    assert.deepEqual(calls, [2, 4]);
});

test('a delegated session stops working when the child outlet is unlinked', async () => {
    const token = sign({ user_id: 21, outlet_id: 2, role: 'ADMIN',
        linked_admin_outlet_id: 1, linked_admin_user_id: 10 });
    const req = {
        headers: { authorization: 'Bearer ' + token },
        propertyDb: { models: {
            users: {
                findByPk: async () => ({ outlet_id: 2, is_active: true, role: 'ADMIN' }),
                findOne: async () => ({ id: 10 }),
            },
            outlets: { findOne: async () => null },
        } },
    };
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await authenticate(req, res, () => assert.fail('An unlinked delegate must not reach the protected route'));
    assert.equal(res.code, 403);
    assert.equal(res.body.forceLogout, true);
});
