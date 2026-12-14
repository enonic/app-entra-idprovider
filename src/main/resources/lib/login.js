const authLib = require('/lib/xp/auth');
const contextLib = require('/lib/context');
const configLib = require('/lib/config');
const commonLib = require('/lib/xp/common');
const portalLib = require('/lib/xp/portal');
const preconditions = require('/lib/preconditions');
const oidcLib = require('./oidc');
const groupSync = require('./groupSync');
const accessTokenLib = require('./accessToken');
const eventLib = require('/lib/xp/event');
const groupLib = require("/lib/group");

const regExp = /\$\{([^\}]+)\}/g;

function login(token, tokenClaims, isAutoLogin) {
    const idProviderKey = portalLib.getIdProviderKey();
    const idProviderConfig = configLib.getIdProviderConfig();
    const userName = commonLib.sanitize(preconditions.checkParameter(tokenClaims, idProviderConfig.claimUsername));
    const principalKey = `user:${idProviderKey}:${userName}`;
    const user = contextLib.runAsSu(() => authLib.getPrincipal(principalKey));

    let claims = isAutoLogin? tokenClaims : resolveClaims(idProviderConfig, token, tokenClaims);
    let wasUserCreated = false;
    if (!user) {
        if (!isAutoLogin || idProviderConfig.autoLogin.createUser) {
            if (isAutoLogin) {
                claims = resolveClaims(idProviderConfig, token, tokenClaims, true);
            }
            doCreateUser(idProviderConfig, claims, userName, isAutoLogin);
            wasUserCreated = true;
        } else if (isAutoLogin) {
            throwAutoLoginFailedError(`Auto login failed for user '${userName}'. User does not exist`);
        }
    }

    if (wasUserCreated || !isAutoLogin) {
        saveClaims(claims, principalKey);
    }

    if (!wasUserCreated && !isAutoLogin) {
        updateUserData(claims, idProviderConfig, user);
    }
    
    if (!isAutoLogin) {
        const resolvedUser = contextLib.runAsSu(() => authLib.getPrincipal(principalKey));
        const groupParams = {
            accessToken: token,
            user: resolvedUser,
            jwt: {
                payload: tokenClaims
            }
        };
        const fetchedGroupKeys = groupLib.createAndUpdateGroupsFromJwt(groupParams, idProviderConfig);
        log.debug("fetchedGroupKeys: %s", JSON.stringify(fetchedGroupKeys, null, 4));
    }
    

    syncGroups(idProviderConfig, principalKey, claims, tokenClaims, isAutoLogin);

    return doLogin(idProviderConfig, userName, isAutoLogin, tokenClaims);
}

function getClaim(claims, claimKey) {
    const claimKeys = claimKey.split('.');

    let currentClaimObject = claims;
    let claim;
    for (const claimKey of claimKeys) {
        currentClaimObject = currentClaimObject[claimKey];
        if (currentClaimObject == null) {
            log.warning(`Claim [${claimKey}] missing`);
            return '';
        }
        claim = currentClaimObject;
    }
    return claim || '';
}

function removeNonSupportedKeys(claims) {
    if (typeof claims !== 'object' || claims === null) {
        return claims;
    }

    if (Array.isArray(claims)) {
        return claims.map(removeNonSupportedKeys);
    }

    const newClaims = {};

    for (const key in claims) {
        if (claims.hasOwnProperty(key) && !(key.indexOf('.') !== -1 || key.indexOf('[') !== -1 || key.indexOf(']') !== -1)) {
            newClaims[key] = removeNonSupportedKeys(claims[key]);
        }
    }

    return newClaims;
}

function saveClaims(claims, principalKey) {
    const profile = contextLib.runAsSu(() => authLib.modifyProfile({
        key: principalKey,
        scope: 'oidc',
        editor: () => removeNonSupportedKeys(claims)
    }));

    log.debug(`Modified profile of [${principalKey}]: ${JSON.stringify(profile)}`);
}

function doLogin(idProviderConfig, userName, isAutoLogin, tokenClaims) {
    const idProviderKey = idProviderConfig._idProviderName;
    const principalKey = `user:${idProviderKey}:${userName}`;

    const loginParams = {
        user: userName,
        idProvider: idProviderKey,
        skipAuth: true
    };

    if (isAutoLogin) {
        loginParams.scope = idProviderConfig.autoLogin.createSession ? 'SESSION' : 'REQUEST';
        if (idProviderConfig.autoLogin.audienceFromVhost) {
            // allowedAudience=@@{vhost.audience}: the bearer token is verified, and XP is handed what
            // it says, so the login is accepted only where the vhost declares the token's audience,
            // is restricted to the roles the ID provider's scopes imply, and carries the
            // token as request.accessToken.
            loginParams.accessToken = accessTokenLib.accessTokenFromClaims(tokenClaims);
        }
    }

    //Logs in the user
    const loginResult = authLib.login(loginParams);
    if (loginResult.authenticated) {
        log.debug(`Logged in user [${principalKey}]`);
        if (!isAutoLogin) {
            sendUserEvent(idProviderConfig, 'login', loginResult.user);
        }
    } else {
        if (isAutoLogin) {
            throwAutoLoginFailedError(`Auto login failed for user [${principalKey}]`);
        }
        throw `Error while logging user [${principalKey}]`;
    }
    return loginResult;
}

function doCreateUser(idProviderConfig, claims, userName, isAutoLogin) {
    const userinfoClaims = claims.userinfo;

    if (idProviderConfig.rules.forceEmailVerification) {
        if (userinfoClaims.email_verified !== true) {
            if (isAutoLogin) {
                throwAutoLoginFailedError(`Auto login failed for user '${userName}'. Email must be verified`);
            }
            throw 'Email must be verified';
        }
    }

    const email = resolveEmail(claims, idProviderConfig);
    const displayName = resolveDisplayName(claims, idProviderConfig) || email;

    if (!email) {
        if (isAutoLogin) {
            throwAutoLoginFailedError(`Auto login failed for user '${userName}'. User can not be created without email.`);
        }
        throw 'User can not be created without email';
    }

    let user;
    try {
        user = contextLib.runAsSu(() => authLib.createUser({
            idProvider: idProviderConfig._idProviderName,
            name: userName,
            displayName: displayName,
            email: email
        }));
        log.info(`User [${user.key}] created in ID Provider [${idProviderConfig._idProviderName}]`);

        sendUserEvent(idProviderConfig, 'create', user);
    } catch (e) {
        const errorMsg = `${e}`;
        const alreadyExists =
            errorMsg.startsWith('com.enonic.xp.security.PrincipalAlreadyExistsException') ||
            errorMsg.indexOf('already exists in id provider') !== -1;
        if (alreadyExists) {
            const principalKey = `user:${idProviderConfig._idProviderName}:${userName}`
            user = contextLib.runAsSu(() => authLib.getPrincipal(principalKey));
        } else {
            throw `User '${userName}' could not be provided: ${e}`;
        }
    }

    if (user) {
        contextLib.runAsSu(() => {
            idProviderConfig.defaultGroups.forEach(function (defaultGroup) {
                authLib.addMembers(defaultGroup, [user.key]);
                log.debug(`User [${user.key}] added to group [${defaultGroup}]`);
            });
        });
    }
}

function syncGroups(idProviderConfig, principalKey, claims, tokenClaims, isAutoLogin) {
    if (!idProviderConfig.groups) {
        return;
    }

    let groupClaims;
    if (isAutoLogin) {
        if (!idProviderConfig.autoLogin.applyGroups) {
            return;
        }
        // During autoLogin the raw JWT payload is the only source; no userinfo fetch.
        groupClaims = { userinfo: tokenClaims };
    } else {
        groupClaims = claims;
    }

    const desired = groupSync.resolveGroupKeysFromClaims(idProviderConfig, groupClaims);
    contextLib.runAsSu(() => groupSync.applyGroups(idProviderConfig, principalKey, desired));
}

function resolveClaims(idProviderConfig, accessToken, tokenClaims, isAutoLogin) {
    const claims = {
        userinfo: tokenClaims
    };

    if (idProviderConfig.userinfoUrl && idProviderConfig.useUserinfo) {
        const userinfoClaims = requestUserinfo(idProviderConfig, accessToken, isAutoLogin);

        if (tokenClaims.sub !== userinfoClaims.sub) {
            if (isAutoLogin) {
                throwAutoLoginFailedError(`Auto login failed. Invalid sub in user info : ${userinfoClaims.sub}`);
            }
            throw `Invalid sub in user info : ${userinfoClaims.sub}`;
        }

        claims.userinfo = oidcLib.mergeClaims(claims.userinfo, userinfoClaims);
    }

    idProviderConfig.additionalEndpoints.forEach(additionalEndpoint => {
        const additionalClaims = oidcLib.requestOAuth2({
            url: additionalEndpoint.url,
            accessToken: accessToken
        });
        log.debug(`OAuth2 endpoint [${additionalEndpoint.name}] claims: ${JSON.stringify(additionalClaims)}`);
        claims[additionalEndpoint.name] = oidcLib.mergeClaims(claims[additionalEndpoint.name] || {}, additionalClaims);
    });

    return claims;
}

function requestUserinfo(idProviderConfig, accessToken, isAutoLogin) {
    const params = {
        url: idProviderConfig.userinfoUrl,
        accessToken: accessToken,
    };
    if (!isAutoLogin) {
        return oidcLib.requestOAuth2(params);
    }

    // A bearer token the provider does not accept at its userinfo endpoint (an access token issued
    // without the openid scope, say) refuses the auto login instead of failing the request.
    let userinfoClaims;
    try {
        userinfoClaims = oidcLib.requestOAuth2(params);
    } catch (e) {
        throwAutoLoginFailedError(`Auto login failed. User info request failed: ${e}`);
    }
    if (userinfoClaims == null || typeof userinfoClaims !== 'object') {
        throwAutoLoginFailedError('Auto login failed. User info response is not an object');
    }
    return userinfoClaims;
}

function throwAutoLoginFailedError(message) {
    const error = Error(message);
    error.name = 'AutoLoginFailedError';

    throw error;
}

function resolveEmail(claims, idProviderConfig) {
    return idProviderConfig.mappings.email.replace(regExp, (match, claimKey) => getClaim(claims, claimKey)) ||
           claims.userinfo.email;
}

function resolveDisplayName(claims, idProviderConfig) {
    const userinfoClaims = claims.userinfo;
    return idProviderConfig.mappings.displayName.replace(regExp,
        (match, claimKey) => getClaim(claims, claimKey)) || userinfoClaims.preferred_username || userinfoClaims.name || userinfoClaims.sub;
}

function updateUserData(claims, idProviderConfig, user) {
    const email = resolveEmail(claims, idProviderConfig);
    const displayName = resolveDisplayName(claims, idProviderConfig) || email;

    if (user.displayName !== displayName || user.email !== email) {
        contextLib.runAsSu(() => authLib.modifyUser({
            key: user.key,
            editor: function (c) {
                c.displayName = displayName;
                c.email = email;
                return c;
            }
        }));

        log.debug(`User [${user.key}] updated with displayName [${displayName}] and email [${email}]`);

        sendUserEvent(idProviderConfig, 'modify', user);
    }
}

function sendUserEvent(idProviderConfig, eventType, user) {
    const eventPrefix = idProviderConfig.userEventPrefix;
    const eventMode = idProviderConfig.userEventMode;

    if (eventMode !== 'off') {
        eventLib.send({
            type: `${eventPrefix}.user.${eventType}`,
            distributed: eventMode === 'distributed',
            data: user,
        });
    }
}

exports.login = login;
