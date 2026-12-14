const test = require('/lib/xp/testing');
const testUtils = require('/testUtils');

const TOKEN = 'header.payload.signature';
const SUB = 'auth0|user-1';

let userinfoResponse;
let userinfoRequest;
let loginParams;
let autoLoginFailedCalls;

testUtils.mockAndGetUpdaterFunc('/lib/http-client', {
    request: (request) => {
        userinfoRequest = request;
        return userinfoResponse(request);
    },
});

testUtils.mockAndGetUpdaterFunc('/lib/config', {
    getIdProviderConfig: () => ({
        _idProviderName: 'oidc',
        jwksUri: 'https://provider.example.com/.well-known/jwks.json',
        userinfoUrl: 'https://provider.example.com/userinfo',
        useUserinfo: true,
        additionalEndpoints: [],
        claimUsername: 'sub',
        rules: { forceEmailVerification: false },
        mappings: { email: '', displayName: '' },
        defaultGroups: [],
        groups: null,
        userEventPrefix: 'com.enonic.app.oidcidprovider',
        userEventMode: 'off',
        autoLogin: {
            createUser: true,
            createSession: false,
            audienceFromVhost: false,
            applyGroups: false,
            wsHeader: false,
        },
    }),
});

testUtils.mockAndGetUpdaterFunc('/lib/jwt', {
    validateTokenAndGetPayload: () => ({ sub: SUB, email: 'user@example.com' }),
});

testUtils.mockAndGetUpdaterFunc('/lib/request', {
    autoLoginFailed: () => { autoLoginFailedCalls++; },
});

testUtils.mockAndGetUpdaterFunc('/lib/context', {
    runAsSu: (callback) => callback(),
});

testUtils.mockAndGetUpdaterFunc('/lib/xp/portal', {
    getIdProviderKey: () => 'oidc',
});

testUtils.mockAndGetUpdaterFunc('/lib/xp/common', {
    sanitize: (value) => value.replace(/[^a-zA-Z0-9-]/g, '-'),
});

testUtils.mockAndGetUpdaterFunc('/lib/xp/event', {
    send: () => {},
});

testUtils.mockAndGetUpdaterFunc('/lib/xp/auth', {
    getPrincipal: () => null,
    createUser: (params) => ({ key: `user:${params.idProvider}:${params.name}` }),
    addMembers: () => {},
    modifyProfile: () => ({}),
    login: (params) => {
        loginParams = params;
        return { authenticated: true, user: { key: `user:${params.idProvider}:${params.user}` } };
    },
});

const idprovider = require('/idprovider/idprovider');

function autoLogin(response) {
    userinfoResponse = response;
    userinfoRequest = null;
    loginParams = null;
    autoLoginFailedCalls = 0;
    idprovider.autoLogin({ headers: { 'Authorization': `Bearer ${TOKEN}` } });
}

function assertRefused() {
    test.assertEquals(1, autoLoginFailedCalls);
    test.assertNull(loginParams);
    test.assertEquals('Bearer ' + TOKEN, userinfoRequest.headers.Authorization);
}

exports.testUserinfoWithSameSubLogsIn = () => {
    autoLogin(() => ({ status: 200, body: JSON.stringify({ sub: SUB, email: 'user@example.com' }) }));

    test.assertEquals(0, autoLoginFailedCalls);
    test.assertEquals('auth0-user-1', loginParams.user);
};

exports.testUserinfoWithoutSubRefusesAutoLogin = () => {
    autoLogin(() => ({ status: 200, body: JSON.stringify({ email: 'user@example.com' }) }));

    assertRefused();
};

exports.testUserinfoWithOtherSubRefusesAutoLogin = () => {
    autoLogin(() => ({ status: 200, body: JSON.stringify({ sub: 'auth0|user-2' }) }));

    assertRefused();
};

exports.testUserinfoErrorStatusRefusesAutoLogin = () => {
    autoLogin(() => ({ status: 401, body: 'Unauthorized' }));

    assertRefused();
};

exports.testUserinfoRequestFailureRefusesAutoLogin = () => {
    autoLogin(() => {
        throw new Error('Connection refused');
    });

    assertRefused();
};
