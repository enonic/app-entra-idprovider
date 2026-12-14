const test = require('/lib/xp/testing');

function mockWellKnownService() {
    test.mock('/lib/configFile/wellKnownService', {
        cacheIdProviderConfig: function (idProviderName, configAsString) {
            // to do nothing
        },
        getIdProviderConfig: function (idProviderName) {
            return null;
        },
        getWellKnownConfiguration: function (endpoint) {
            return {
                'issuer': 'issuer',
                'authorization_endpoint': 'authorizationUrl',
                'token_endpoint': 'tokenUrl',
                'userinfo_endpoint': 'userinfoUrl',
                'jwks_uri': 'jwksUri',
            }
        }
    });
}

function mockWellKnownServiceWithEndSession() {
    test.mock('/lib/configFile/wellKnownService', {
        cacheIdProviderConfig: function (idProviderName, configAsString) {
            // to do nothing
        },
        getIdProviderConfig: function (idProviderName) {
            return null;
        },
        getWellKnownConfiguration: function (endpoint) {
            return {
                'issuer': 'issuer',
                'authorization_endpoint': 'authorizationUrl',
                'token_endpoint': 'tokenUrl',
                'userinfo_endpoint': 'userinfoUrl',
                'jwks_uri': 'jwksUri',
                'end_session_endpoint': 'wellKnownEndSessionUrl',
            }
        }
    });
}

exports.testValidConfig = () => {
    mockWellKnownService();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.displayName': 'displayName',
                'idprovider.myidp.description': 'description',

                'idprovider.myidp.usePkce': 'false',
                'idprovider.myidp.issuer': 'custom_issuer',
                'idprovider.myidp.authorizationUrl': 'custom_authorizationUrl',
                'idprovider.myidp.tokenUrl': 'custom_tokenUrl',
                'idprovider.myidp.userinfoUrl': 'custom_userinfoUrl',
                'idprovider.myidp.jwksUri': 'custom_jwksUri',
                'idprovider.myidp.useUserinfo': 'false',
                'idprovider.myidp.method': 'post',
                'idprovider.myidp.scopes': 'name  profile email     nikname',
                'idprovider.myidp.clientId': 'clientId',
                'idprovider.myidp.clientSecret': 'clientSecret',
                'idprovider.myidp.defaultGroups': 'group:myidp:default group:myidp:dev',
                'idprovider.myidp.claimUsername': 'username',

                'idprovider.myidp.additionalEndpoints.0.name': 'name0',
                'idprovider.myidp.additionalEndpoints.0.url': 'url0',
                'idprovider.myidp.additionalEndpoints.1.name': 'name1',
                'idprovider.myidp.additionalEndpoints.1.url': 'url1',

                'idprovider.myidp.mappings.displayName': '@@{nikname} - @@{userinfo.name}',
                'idprovider.myidp.mappings.email': '@@{email}',

                'idprovider.myidp.endSession.url': 'endSessionUrl',
                'idprovider.myidp.endSession.idTokenHintKey': 'idTokenHintKey',
                'idprovider.myidp.endSession.postLogoutRedirectUriKey': 'postLogoutRedirectUriKey',
                'idprovider.myidp.endSession.additionalParameters.0.key': 'k0',
                'idprovider.myidp.endSession.additionalParameters.0.value': 'v0',
                'idprovider.myidp.endSession.additionalParameters.1.key': 'k1',
                'idprovider.myidp.endSession.additionalParameters.1.value': 'v1',

                'idprovider.myidp.rules.forceEmailVerification': 'true',

                'idprovider.myidp.autoLogin.createUser': 'true',
                'idprovider.myidp.autoLogin.createSession': 'true',
                'idprovider.myidp.autoLogin.wsHeader': 'false',
                'idprovider.myidp.autoLogin.allowedAudience': 'audience1 audience2   audience3      audience4',
                'idprovider.myidp.autoLogin.applyGroups': 'true',

                'idprovider.myidp.groups.claim': 'realm_access.roles',
                'idprovider.myidp.groups.syncMode': 'sync',
                'idprovider.myidp.groups.mapping.0.value': 'admin',
                'idprovider.myidp.groups.mapping.0.group': 'group:myidp:admins',
                'idprovider.myidp.groups.mapping.1.value': 'dev',
                'idprovider.myidp.groups.mapping.1.group': 'group:myidp:devs',

                'idprovider.myidp.userEventPrefix': 'azure',
                'idprovider.myidp.userEventMode': 'distributed',

                'idprovider.myidp.acceptLeeway': '2',
                'idprovider.myidp.createAndUpdateGroupsOnLoginFromGraphApi': 'true',
                'idprovider.myidp.groupFilter.0.groupProperty' : 'id',
                'idprovider.myidp.groupFilter.0.regexp' : 'tid1',
                'idprovider.myidp.groupFilter.0.and': 'false',
                'idprovider.myidp.pageSize': '10',
                'idprovider.myidp.rules.allowedTenants': 'tenant1 tenant2',

                'idprovider.myidp.client.0.id': 'claude',
                'idprovider.myidp.client.0.displayName': 'Claude',
                'idprovider.myidp.client.0.uri': 'https://claude.ai',
                'idprovider.myidp.client.0.grantTypes': 'authorization_code refresh_token',
                'idprovider.myidp.client.0.redirectUris': 'https://claude.ai/api/mcp/auth_callback',
                'idprovider.myidp.client.0.scope': 'com.example.app:orders:read com.example.app:orders:write',
                'idprovider.myidp.client.0.resource': 'https://example.com/api/mcp',
                'idprovider.myidp.client.0.grantTtl': 'P30D',
                'idprovider.myidp.client.0.enabled': 'false',
            }
        }
    });

    const configProvider = require('./configProvider');

    const config = configProvider.getIdProviderConfig('myidp');

    test.assertJsonEquals([
        {id: 'claude', displayName: 'Claude', uri: 'https://claude.ai', logoUri: null, policyUri: null, tosUri: null,
         grantTypes: ['authorization_code', 'refresh_token'], redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
         scope: ['com.example.app:orders:read', 'com.example.app:orders:write'], resource: ['https://example.com/api/mcp'],
         grantTtl: 'P30D', enabled: false},
    ], config.clients);

    test.assertEquals('displayName', config.displayName);
    test.assertEquals('description', config.description);
    test.assertFalse(config.usePkce);
    test.assertEquals('custom_issuer', config.issuer);
    test.assertEquals('custom_authorizationUrl', config.authorizationUrl);
    test.assertEquals('custom_tokenUrl', config.tokenUrl);
    test.assertEquals('custom_userinfoUrl', config.userinfoUrl);
    test.assertEquals('custom_jwksUri', config.jwksUri);
    test.assertFalse(config.useUserinfo);
    test.assertEquals('post', config.method);
    test.assertEquals('name profile email nikname', config.scopes);
    test.assertEquals('clientId', config.clientId);
    test.assertJsonEquals(['clientSecret'], config.clientSecret);
    test.assertJsonEquals(['group:myidp:default', 'group:myidp:dev'], config.defaultGroups);
    test.assertEquals('username', config.claimUsername);

    test.assertJsonEquals([{name: 'name0', url: 'url0'}, {name: 'name1', url: 'url1'}], config.additionalEndpoints);

    test.assertEquals('${nikname} - ${userinfo.name}', config.mappings.displayName);
    test.assertEquals('${email}', config.mappings.email);

    test.assertEquals('endSessionUrl', config.endSession.url);
    test.assertEquals('idTokenHintKey', config.endSession.idTokenHintKey);
    test.assertEquals('postLogoutRedirectUriKey', config.endSession.postLogoutRedirectUriKey);
    test.assertJsonEquals([{key: 'k0', value: 'v0'}, {key: 'k1', value: 'v1'}], config.endSession.additionalParameters);

    test.assertTrue(config.rules.forceEmailVerification);

    test.assertTrue(config.autoLogin.createUser);
    test.assertTrue(config.autoLogin.createSession);
    test.assertFalse(config.autoLogin.wsHeader);
    test.assertJsonEquals(['audience1', 'audience2', 'audience3', 'audience4'], config.autoLogin.allowedAudience);
    test.assertFalse(config.autoLogin.audienceFromVhost);
    test.assertTrue(config.autoLogin.applyGroups);

    test.assertEquals('realm_access.roles', config.groups.claim);
    test.assertEquals('sync', config.groups.syncMode);
    test.assertJsonEquals([
        {value: 'admin', group: 'group:myidp:admins'},
        {value: 'dev', group: 'group:myidp:devs'}
    ], config.groups.mapping);

    test.assertEquals('azure', config.userEventPrefix);
    test.assertEquals('distributed', config.userEventMode);

    test.assertEquals(2, config.acceptLeeway);
    test.assertJsonEquals([{groupProperty: 'id', regexp: 'tid1', and: 'false'}], config.groupFilter);
    test.assertTrue(config.createAndUpdateGroupsOnLoginFromGraphApi);
    test.assertEquals('azure-ad-', config.groupPrefix);
    test.assertJsonEquals(['tenant1', 'tenant2'], config.rules.allowedTenants);
};

exports.testDefaultConfigWithRequiredOptions = () => {
    mockWellKnownService();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',
            }
        }
    });

    const configProvider = require('./configProvider');

    const config = configProvider.getIdProviderConfig('myidp');

    test.assertEquals('myidp', config._idProviderName); // internal property

    test.assertNull(config.displayName);
    test.assertNull(config.description);
    test.assertTrue(config.usePkce);
    test.assertEquals('wellKnownEndpoint', config.oidcWellKnownEndpoint);
    test.assertEquals('issuer', config.issuer);
    test.assertEquals('authorizationUrl', config.authorizationUrl);
    test.assertEquals('tokenUrl', config.tokenUrl);
    test.assertEquals('userinfoUrl', config.userinfoUrl);
    test.assertEquals('jwksUri', config.jwksUri);
    test.assertTrue(config.useUserinfo);
    test.assertEquals('post', config.method);
    test.assertNull(config.clientId);
    test.assertNull(config.clientSecret);
    test.assertJsonEquals([], config.defaultGroups);

    test.assertEquals('profile email', config.scopes);
    test.assertEquals('oid', config.claimUsername);

    test.assertJsonEquals([], config.additionalEndpoints);

    test.assertEquals('${userinfo.preferred_username}', config.mappings.displayName);
    test.assertEquals('${userinfo.email}', config.mappings.email);

    test.assertNull(config.endSession);

    test.assertFalse(config.rules.forceEmailVerification);

    test.assertTrue(config.autoLogin.createUser);
    test.assertFalse(config.autoLogin.createSession);
    test.assertFalse(config.autoLogin.wsHeader);
    test.assertJsonEquals([], config.autoLogin.allowedAudience);
    test.assertFalse(config.autoLogin.audienceFromVhost);
    test.assertFalse(config.autoLogin.applyGroups);

    test.assertNull(config.groups);

    test.assertEquals(1, config.acceptLeeway);
    test.assertJsonEquals([], config.clients);
    test.assertNull(config.groupFilter);
    test.assertNull(config.pageSize);
    test.assertFalse(config.createAndUpdateGroupsOnLoginFromGraphApi);
    test.assertEquals('azure-ad-', config.groupPrefix);
    test.assertJsonEquals([], config.rules.allowedTenants);
};

exports.testGroupsClaimWithoutMappings = () => {
    mockWellKnownService();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',
                'idprovider.myidp.groups.claim': 'groups',
            }
        }
    });

    const configProvider = require('./configProvider');

    const config = configProvider.getIdProviderConfig('myidp');

    test.assertNotNull(config.groups);
    test.assertEquals('groups', config.groups.claim);
    test.assertEquals('add', config.groups.syncMode); // default
    test.assertJsonEquals([], config.groups.mapping);
};

exports.testGroupsDropsInvalidMappingEntries = () => {
    mockWellKnownService();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',
                'idprovider.myidp.groups.claim': 'groups',
                // valid entry
                'idprovider.myidp.groups.mapping.0.value': 'Admins',
                'idprovider.myidp.groups.mapping.0.group': 'group:myidp:admins',
                // missing group -> dropped
                'idprovider.myidp.groups.mapping.1.value': 'QA',
                // cross-IDP group -> dropped
                'idprovider.myidp.groups.mapping.2.value': 'Devs',
                'idprovider.myidp.groups.mapping.2.group': 'group:other:devs',
                // empty local part -> dropped
                'idprovider.myidp.groups.mapping.3.value': 'QA2',
                'idprovider.myidp.groups.mapping.3.group': 'group:myidp:',
                // extra segment -> dropped
                'idprovider.myidp.groups.mapping.4.value': 'Ops',
                'idprovider.myidp.groups.mapping.4.group': 'group:myidp:ops:extra',
            }
        }
    });

    const configProvider = require('./configProvider');

    const config = configProvider.getIdProviderConfig('myidp');

    test.assertJsonEquals([{value: 'Admins', group: 'group:myidp:admins'}], config.groups.mapping);
};

exports.testGroupsUnknownSyncModeFallsBackToAdd = () => {
    mockWellKnownService();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',
                'idprovider.myidp.groups.claim': 'groups',
                'idprovider.myidp.groups.syncMode': 'bogus',
                'idprovider.myidp.groups.mapping.0.value': 'Admins',
                'idprovider.myidp.groups.mapping.0.group': 'group:myidp:admins',
            }
        }
    });

    const configProvider = require('./configProvider');

    const config = configProvider.getIdProviderConfig('myidp');

    test.assertEquals('add', config.groups.syncMode);
};

exports.testValidateRequiredOptions = () => {
    const options = ['issuer', 'authorizationUrl', 'tokenUrl'];
    const idProviderName = 'myidp';
    const configuration = {};

    for (let i = 0; i < options.length; i++) {
        mockWellKnownService();

        test.mock('/lib/configFile/services/getConfig', {
            getConfigOrEmpty: function () {
                return configuration;
            }
        });

        const configProvider = require('./configProvider');

        try {
            configProvider.getIdProviderConfig(idProviderName);
        } catch (e) {
            test.assertEquals(`Missing config '${options[i]}' for ID Provider '${idProviderName}'.`, e);
        }

        configuration[`idprovider.${idProviderName}.${options[i]}`] = 'value';
    }
};

exports.testValidationOfAdditionalEndpoints = () => {
    const idProviderName = 'myidp';

    mockWellKnownService();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',

                'idprovider.myidp.additionalEndpoints.0.name': 'name0', // url is missing for this endpoint
                'idprovider.myidp.additionalEndpoints.1.name': 'name1',
                'idprovider.myidp.additionalEndpoints.1.url': 'url1',
            }
        }
    });

    const configProvider = require('./configProvider');

    try {
        configProvider.getIdProviderConfig(idProviderName);
    } catch (e) {
        test.assertEquals(`Invalid configuration of 'additionalEndpoints' for ID Provider '${idProviderName}'.`, e);
    }
};

exports.testValidationOfEndSessionAdditionalParameters = () => {
    const idProviderName = 'myidp';

    mockWellKnownService();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',

                'idprovider.myidp.endSession.url': 'logoutUrl',
                'idprovider.myidp.endSession.additionalParameters.0.key': 'k0',
                'idprovider.myidp.endSession.additionalParameters.0.value': 'v0',
                'idprovider.myidp.endSession.additionalParameters.1.value': 'v1',  // key is missing for this parameter
            }
        }
    });

    const configProvider = require('./configProvider');

    try {
        configProvider.getIdProviderConfig(idProviderName);
    } catch (e) {
        test.assertEquals(`Invalid configuration of 'endSession.additionalParameters' for ID Provider '${idProviderName}'.`, e);
    }
};

exports.testEndSessionEndpointFromWellKnown = () => {
    mockWellKnownServiceWithEndSession();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',
            }
        }
    });

    const configProvider = require('./configProvider');

    const config = configProvider.getIdProviderConfig('myidp');

    test.assertNotNull(config.endSession);
    test.assertEquals('wellKnownEndSessionUrl', config.endSession.url);
    test.assertNull(config.endSession.idTokenHintKey);
    test.assertNull(config.endSession.postLogoutRedirectUriKey);
    test.assertJsonEquals([], config.endSession.additionalParameters);
};

exports.testExplicitEndSessionUrlTakesPrecedenceOverWellKnown = () => {
    mockWellKnownServiceWithEndSession();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',
                'idprovider.myidp.endSession.url': 'explicitEndSessionUrl',
                'idprovider.myidp.endSession.idTokenHintKey': 'id_token_hint',
            }
        }
    });

    const configProvider = require('./configProvider');

    const config = configProvider.getIdProviderConfig('myidp');

    test.assertEquals('explicitEndSessionUrl', config.endSession.url);
    test.assertEquals('id_token_hint', config.endSession.idTokenHintKey);
};

exports.testWellKnownEndSessionUrlFillsMissingEndSessionUrl = () => {
    mockWellKnownServiceWithEndSession();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',
                'idprovider.myidp.endSession.idTokenHintKey': 'id_token_hint',
            }
        }
    });

    const configProvider = require('./configProvider');

    const config = configProvider.getIdProviderConfig('myidp');

    test.assertEquals('wellKnownEndSessionUrl', config.endSession.url);
    test.assertEquals('id_token_hint', config.endSession.idTokenHintKey);
};

exports.testMissingEndSessionUrlWithoutWellKnown = () => {
    mockWellKnownService();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',
                'idprovider.myidp.endSession.idTokenHintKey': 'id_token_hint',
            }
        }
    });

    const configProvider = require('./configProvider');

    try {
        configProvider.getIdProviderConfig('myidp');
        test.assertTrue(false); // should not reach here
    } catch (e) {
        test.assertEquals(`Missing config 'endSession.url' for ID Provider 'myidp'.`, e);
    }
};

exports.testAllowedAudienceFromVhost = () => {
    mockWellKnownService();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',
                'idprovider.myidp.autoLogin.allowedAudience': '  @@{vhost.audience} ',
            }
        }
    });

    const configProvider = require('./configProvider');
    const config = configProvider.getIdProviderConfig('myidp');

    test.assertTrue(config.autoLogin.audienceFromVhost);
    test.assertJsonEquals([], config.autoLogin.allowedAudience);
    // the provider's own issuer, where none is listed
    test.assertJsonEquals(['issuer'], config.autoLogin.allowedIssuer);
};

exports.testAllowedIssuer = () => {
    mockWellKnownService();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.listed.oidcWellKnownEndpoint': 'wellKnownEndpoint',
                'idprovider.listed.autoLogin.allowedAudience': '@@{vhost.audience}',
                'idprovider.listed.autoLogin.allowedIssuer': 'https://sts.example.com/tenant/ https://login.example.com/tenant/v2.0',
                'idprovider.legacy.oidcWellKnownEndpoint': 'wellKnownEndpoint',
                'idprovider.legacy.autoLogin.allowedAudience': 'audience1',
                'idprovider.legacylisted.oidcWellKnownEndpoint': 'wellKnownEndpoint',
                'idprovider.legacylisted.autoLogin.allowedIssuer': 'issuer',
            }
        }
    });

    const configProvider = require('./configProvider');

    test.assertJsonEquals(['https://sts.example.com/tenant/', 'https://login.example.com/tenant/v2.0'],
        configProvider.getIdProviderConfig('listed').autoLogin.allowedIssuer);
    // with an audience list the issuer is checked only when listed, as before
    test.assertJsonEquals([], configProvider.getIdProviderConfig('legacy').autoLogin.allowedIssuer);
    test.assertJsonEquals(['issuer'], configProvider.getIdProviderConfig('legacylisted').autoLogin.allowedIssuer);
};

exports.testAllowedAudienceFromVhostCannotBeCombined = () => {
    mockWellKnownService();

    test.mock('/lib/configFile/services/getConfig', {
        getConfigOrEmpty: function () {
            return {
                'idprovider.myidp.oidcWellKnownEndpoint': 'wellKnownEndpoint',
                'idprovider.myidp.autoLogin.allowedAudience': '@@{vhost.audience} https://service.example.com/api',
            }
        }
    });

    const configProvider = require('./configProvider');

    let thrown = null;
    try {
        configProvider.getIdProviderConfig('myidp');
    } catch (e) {
        thrown = e;
    }
    test.assertEquals(`Invalid configuration of 'autoLogin.allowedAudience' for ID Provider 'myidp': ` +
                      `'@@{vhost.audience}' cannot be combined with an audience list.`, thrown);
};
