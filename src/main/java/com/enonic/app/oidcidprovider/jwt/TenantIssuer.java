package com.enonic.app.oidcidprovider.jwt;

import java.util.Collection;

/**
 * Multi-tenant Entra endpoints ({@code organizations}, {@code common}) publish an issuer template such as
 * {@code https://login.microsoftonline.com/{tenantid}/v2.0}. A token's issuer names its own tenant, from its {@code tid} claim.
 */
public final class TenantIssuer
{
    public static final String TENANT_ID_PLACEHOLDER = "{tenantid}";

    private TenantIssuer()
    {
    }

    /**
     * Resolves an issuer for a token of tenant {@code tid}.
     *
     * @return the issuer as is when it is no template; the template filled in with {@code tid} when that tenant is allowed
     * ({@code *} allows any); {@code null} when the tenant is missing or not allowed.
     */
    public static String resolve( final String issuer, final String tid, final Collection<String> allowedTenants )
    {
        if ( issuer == null || !issuer.contains( TENANT_ID_PLACEHOLDER ) )
        {
            return issuer;
        }
        if ( tid == null || tid.isEmpty() || allowedTenants == null ||
            allowedTenants.stream().noneMatch( allowed -> "*".equals( allowed ) || tid.equals( allowed ) ) )
        {
            return null;
        }
        return issuer.replace( TENANT_ID_PLACEHOLDER, tid );
    }
}
