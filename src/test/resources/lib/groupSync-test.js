const test = require('/lib/xp/testing');
const testUtils = require('/testUtils');

const calls = {
    created: [],
    added: [],
    removed: [],
};
let existingGroups = {};
let memberships = [];

const defaultCreateGroup = (params) => {
    calls.created.push(params);
    const key = `group:${params.idProvider}:${params.name}`;
    existingGroups[key] = { key: key };
    return existingGroups[key];
};
const defaultAddMembers = (groupKey, members) => {
    calls.added.push({ group: groupKey, members: members });
};
const defaultRemoveMembers = (groupKey, members) => {
    calls.removed.push({ group: groupKey, members: members });
};

const setAuthMocks = testUtils.mockAndGetUpdaterFunc('/lib/xp/auth', {
    getPrincipal: (key) => existingGroups[key] || null,
    createGroup: defaultCreateGroup,
    addMembers: defaultAddMembers,
    removeMembers: defaultRemoveMembers,
    getMemberships: () => memberships.map(key => ({ key: key })),
});

function resetAuth(opts) {
    opts = opts || {};
    calls.created = [];
    calls.added = [];
    calls.removed = [];
    existingGroups = {};
    (opts.existing || []).forEach(key => { existingGroups[key] = { key: key }; });
    memberships = opts.memberships || [];
    setAuthMocks({
        getPrincipal: (key) => existingGroups[key] || null,
        createGroup: opts.createGroup || defaultCreateGroup,
        addMembers: opts.addMembers || defaultAddMembers,
        removeMembers: opts.removeMembers || defaultRemoveMembers,
        getMemberships: () => memberships.map(key => ({ key: key })),
    });
}

const groupSync = require('./groupSync');

function oktaConfig(extra) {
    const groups = {
        claim: 'groups',
        syncMode: 'add',
        mapping: [
            { value: 'Admins', group: 'group:okta:admins' },
            { value: 'QA-Team', group: 'group:okta:qa' },
            { value: 'Developers', group: 'group:okta:devs' },
        ],
    };
    Object.keys(extra || {}).forEach(k => { groups[k] = extra[k]; });
    return { _idProviderName: 'okta', groups: groups };
}

//-------------------------------------------------------
// resolveGroupKeysFromClaims
//-------------------------------------------------------

exports.testResolve_disabledFeature_returnsEmpty = () => {
    const config = { _idProviderName: 'okta', groups: null };
    test.assertJsonEquals([], groupSync.resolveGroupKeysFromClaims(config, { userinfo: { groups: ['Admins'] } }));
};

exports.testResolve_missingPath_returnsEmpty = () => {
    test.assertJsonEquals([], groupSync.resolveGroupKeysFromClaims(oktaConfig(), { userinfo: { other: ['Admins'] } }));
};

exports.testResolve_topLevelArray_returnsMappedKeys = () => {
    const result = groupSync.resolveGroupKeysFromClaims(oktaConfig(), { userinfo: { groups: ['Admins', 'Developers'] } });
    test.assertJsonEquals(['group:okta:admins', 'group:okta:devs'], result);
};

exports.testResolve_singleString_treatedAsSingleton = () => {
    const result = groupSync.resolveGroupKeysFromClaims(oktaConfig(), { userinfo: { groups: 'Admins' } });
    test.assertJsonEquals(['group:okta:admins'], result);
};

exports.testResolve_nestedDottedPath = () => {
    const config = {
        _idProviderName: 'keycloak',
        groups: {
            claim: 'realm_access.roles',
            syncMode: 'add',
            mapping: [{ value: 'admin', group: 'group:keycloak:admins' }],
        },
    };
    const result = groupSync.resolveGroupKeysFromClaims(config, { userinfo: { realm_access: { roles: ['admin', 'other'] } } });
    test.assertJsonEquals(['group:keycloak:admins'], result);
};

exports.testResolve_uriClaim_usedAsLiteralKey = () => {
    const config = {
        _idProviderName: 'auth0',
        groups: {
            claim: 'https://app.example.com/groups',
            syncMode: 'add',
            mapping: [{ value: 'admins', group: 'group:auth0:admins' }],
        },
    };
    const result = groupSync.resolveGroupKeysFromClaims(config, { userinfo: { 'https://app.example.com/groups': ['admins'] } });
    test.assertJsonEquals(['group:auth0:admins'], result);
};

exports.testResolve_urnClaim_usedAsLiteralKey = () => {
    const config = {
        _idProviderName: 'auth0',
        groups: {
            claim: 'urn:example:groups',
            syncMode: 'add',
            mapping: [{ value: 'admins', group: 'group:auth0:admins' }],
        },
    };
    const result = groupSync.resolveGroupKeysFromClaims(config, { userinfo: { 'urn:example:groups': ['admins'] } });
    test.assertJsonEquals(['group:auth0:admins'], result);
};

exports.testResolve_unmappedValues_dropped = () => {
    const result = groupSync.resolveGroupKeysFromClaims(oktaConfig(), { userinfo: { groups: ['Unknown', 'Admins'] } });
    test.assertJsonEquals(['group:okta:admins'], result);
};

exports.testResolve_deduplicates = () => {
    const result = groupSync.resolveGroupKeysFromClaims(oktaConfig(), { userinfo: { groups: ['Admins', 'Admins'] } });
    test.assertJsonEquals(['group:okta:admins'], result);
};

exports.testResolve_sameValueMappedToMultipleGroups_appliesAll = () => {
    const config = {
        _idProviderName: 'okta',
        groups: {
            claim: 'groups',
            syncMode: 'add',
            mapping: [
                { value: 'Admins', group: 'group:okta:admins' },
                { value: 'Admins', group: 'group:okta:superusers' },
            ],
        },
    };
    const result = groupSync.resolveGroupKeysFromClaims(config, { userinfo: { groups: ['Admins'] } });
    test.assertJsonEquals(['group:okta:admins', 'group:okta:superusers'], result);
};

exports.testResolve_nonArrayObject_returnsNull = () => {
    // A claim that is not a list says nothing about the user's groups.
    const result = groupSync.resolveGroupKeysFromClaims(oktaConfig(), {
        userinfo: { groups: { _claim_names: { groups: 'src1' }, hasgroups: true } },
    });
    test.assertNull(result);
};

exports.testResolve_entraOverage_returnsNull = () => {
    // Entra leaves `groups` out and names it in `_claim_names` at the top level.
    const result = groupSync.resolveGroupKeysFromClaims(oktaConfig(), {
        userinfo: {
            _claim_names: { groups: 'src1' },
            _claim_sources: { src1: { endpoint: 'https://graph.microsoft.com/v1.0/users/x/getMemberObjects' } },
        },
    });
    test.assertNull(result);
};

exports.testResolve_entraOverageImplicitFlow_returnsNull = () => {
    test.assertNull(groupSync.resolveGroupKeysFromClaims(oktaConfig(), { userinfo: { hasgroups: true } }));
};

exports.testResolve_overageForAnotherClaim_returnsEmpty = () => {
    // `_claim_names` that does not name the configured claim does not hide it.
    const result = groupSync.resolveGroupKeysFromClaims(oktaConfig(), { userinfo: { _claim_names: { roles: 'src1' } } });
    test.assertJsonEquals([], result);
};

exports.testResolve_claimPresentDespiteOverageMarker_usesClaim = () => {
    const result = groupSync.resolveGroupKeysFromClaims(oktaConfig(), {
        userinfo: { groups: ['Admins'], hasgroups: true },
    });
    test.assertJsonEquals(['group:okta:admins'], result);
};

//-------------------------------------------------------
// applyGroups
//-------------------------------------------------------

exports.testApply_addMode_addsMissingMemberships = () => {
    resetAuth({ existing: ['group:okta:admins', 'group:okta:devs'] });
    groupSync.applyGroups(oktaConfig(), 'user:okta:bob', ['group:okta:admins', 'group:okta:devs']);

    test.assertEquals(2, calls.added.length);
    test.assertEquals('group:okta:admins', calls.added[0].group);
    test.assertEquals('group:okta:devs', calls.added[1].group);
    test.assertEquals(0, calls.removed.length);
};

exports.testApply_addMode_neverRevokes = () => {
    resetAuth({
        existing: ['group:okta:admins', 'group:okta:qa'],
        memberships: ['group:okta:qa'],
    });
    // 'add' mode with desired=admins only; qa membership must remain untouched.
    groupSync.applyGroups(oktaConfig(), 'user:okta:bob', ['group:okta:admins']);
    test.assertEquals(0, calls.removed.length);
};

exports.testApply_syncMode_revokesMappedNotDesired = () => {
    resetAuth({
        existing: ['group:okta:admins', 'group:okta:qa'],
        memberships: ['group:okta:qa', 'group:okta:admins'],
    });
    groupSync.applyGroups(oktaConfig({ syncMode: 'sync' }), 'user:okta:bob', ['group:okta:admins']);

    test.assertEquals(1, calls.removed.length);
    test.assertEquals('group:okta:qa', calls.removed[0].group);
};

exports.testApply_syncMode_leavesNonMappedUntouched = () => {
    resetAuth({
        existing: ['group:okta:admins'],
        memberships: ['group:okta:admins', 'group:okta:manual', 'group:system:authenticated'],
    });
    groupSync.applyGroups(oktaConfig({ syncMode: 'sync' }), 'user:okta:bob', ['group:okta:admins']);

    // Only mapped-but-not-desired groups may be revoked; here all desired present, none mapped extra.
    test.assertEquals(0, calls.removed.length);
};

exports.testApply_syncMode_unknownGroupsChangesNothing = () => {
    resetAuth({
        existing: ['group:okta:admins', 'group:okta:devs'],
        memberships: ['group:okta:admins', 'group:okta:devs'],
    });
    groupSync.applyGroups(oktaConfig({ syncMode: 'sync' }), 'user:okta:bob', null);

    test.assertEquals(0, calls.added.length);
    test.assertEquals(0, calls.removed.length);
};

exports.testApply_missingGroup_skipsWithWarning = () => {
    resetAuth({ existing: [] });
    // Groups are provisioned eagerly elsewhere; applyGroups never creates them.
    groupSync.applyGroups(oktaConfig(), 'user:okta:bob', ['group:okta:admins']);

    test.assertEquals(0, calls.created.length);
    test.assertEquals(0, calls.added.length);
    test.assertEquals(0, calls.removed.length);
};

exports.testApply_addMembersThrows_continuesOtherGroups = () => {
    resetAuth({
        existing: ['group:okta:admins', 'group:okta:devs'],
        addMembers: (groupKey, members) => {
            if (groupKey === 'group:okta:admins') {
                throw 'boom';
            }
            calls.added.push({ group: groupKey, members: members });
        },
    });
    groupSync.applyGroups(oktaConfig(), 'user:okta:bob', ['group:okta:admins', 'group:okta:devs']);

    // admins threw, devs still processed.
    test.assertEquals(1, calls.added.length);
    test.assertEquals('group:okta:devs', calls.added[0].group);
};

//-------------------------------------------------------
// ensureGroupsExist
//-------------------------------------------------------

exports.testEnsure_createsMissingMappedGroups = () => {
    resetAuth({ existing: [] });
    groupSync.ensureGroupsExist(oktaConfig());

    // One create per unique mapped group (admins, qa, devs).
    test.assertEquals(3, calls.created.length);
    test.assertEquals('okta', calls.created[0].idProvider);
    test.assertEquals('admins', calls.created[0].name);
    test.assertEquals('admins', calls.created[0].displayName);
    test.assertEquals('qa', calls.created[1].name);
    test.assertEquals('devs', calls.created[2].name);
};

exports.testEnsure_idempotent_skipsExisting = () => {
    resetAuth({ existing: ['group:okta:admins', 'group:okta:qa', 'group:okta:devs'] });
    groupSync.ensureGroupsExist(oktaConfig());

    test.assertEquals(0, calls.created.length);
};

exports.testEnsure_deduplicatesMappedGroups = () => {
    resetAuth({ existing: [] });
    const config = {
        _idProviderName: 'okta',
        groups: {
            claim: 'groups',
            syncMode: 'add',
            mapping: [
                { value: 'Admins', group: 'group:okta:admins' },
                { value: 'Administrators', group: 'group:okta:admins' },
            ],
        },
    };
    groupSync.ensureGroupsExist(config);

    test.assertEquals(1, calls.created.length);
    test.assertEquals('admins', calls.created[0].name);
};

exports.testEnsure_nullGroups_noop = () => {
    resetAuth({ existing: [] });
    groupSync.ensureGroupsExist({ _idProviderName: 'okta', groups: null });

    test.assertEquals(0, calls.created.length);
};

exports.testEnsure_createThrows_continuesOtherGroups = () => {
    resetAuth({
        existing: [],
        createGroup: (params) => {
            if (params.name === 'admins') {
                throw 'cannot create';
            }
            calls.created.push(params);
            return { key: `group:${params.idProvider}:${params.name}` };
        },
    });
    groupSync.ensureGroupsExist(oktaConfig());

    // admins create threw; qa and devs still created.
    test.assertEquals(2, calls.created.length);
    test.assertEquals('qa', calls.created[0].name);
    test.assertEquals('devs', calls.created[1].name);
};
