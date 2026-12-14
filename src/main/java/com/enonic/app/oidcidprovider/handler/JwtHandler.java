package com.enonic.app.oidcidprovider.handler;

import java.util.List;
import java.util.function.Supplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import com.auth0.jwt.JWT;
import com.auth0.jwt.interfaces.DecodedJWT;

import com.enonic.app.oidcidprovider.jwt.JwtUtil;
import com.enonic.app.oidcidprovider.jwt.RSAAlgorithmProvider;
import com.enonic.app.oidcidprovider.jwt.TenantIssuer;
import com.enonic.app.oidcidprovider.mapper.MapMapper;
import com.enonic.xp.script.bean.BeanContext;
import com.enonic.xp.script.bean.ScriptBean;
import com.enonic.xp.script.serializer.MapSerializable;

public class JwtHandler
    implements ScriptBean
{
    private final Logger LOG = LoggerFactory.getLogger( JwtHandler.class );

    private Supplier<IdProviderConfigService> idProviderConfigServiceSupplier;

    @Override
    public void initialize( final BeanContext context )
    {
        this.idProviderConfigServiceSupplier = context.getService( IdProviderConfigService.class );
    }

    public MapSerializable validateTokenAndGetPayload( final String jwtToken, final String idProviderName, final List<String> allowedAudience,
                                                       final List<String> allowedIssuer )
    {
        return validateTokenAndGetPayload( jwtToken, idProviderName, allowedAudience, allowedIssuer, List.of() );
    }

    /**
     * An allowed issuer may be a multi-tenant template naming {@code {tenantid}}: it is filled in with the token's {@code tid}
     * when that tenant is one of {@code allowedTenants}.
     */
    public MapSerializable validateTokenAndGetPayload( final String jwtToken, final String idProviderName, final List<String> allowedAudience,
                                                       final List<String> allowedIssuer, final List<String> allowedTenants )
    {
        if ( jwtToken == null )
        {
            return null;
        }

        try
        {
            DecodedJWT decodedJwt = JWT.decode( jwtToken );

            if ( !allowedAudience.isEmpty() &&
                ( decodedJwt.getAudience() == null || decodedJwt.getAudience().stream().noneMatch( allowedAudience::contains ) ) )
            {
                LOG.debug( "Invalid audience: {}", decodedJwt.getAudience() );
                return null;
            }

            final String tid = decodedJwt.getClaim( "tid" ).asString();
            if ( !allowedIssuer.isEmpty() && ( decodedJwt.getIssuer() == null || allowedIssuer.stream()
                .map( issuer -> TenantIssuer.resolve( issuer, tid, allowedTenants ) )
                .noneMatch( decodedJwt.getIssuer()::equals ) ) )
            {
                LOG.debug( "Invalid issuer: {}", decodedJwt.getIssuer() );
                return null;
            }

            RSAAlgorithmProvider rsaAlgorithmProvider = idProviderConfigServiceSupplier.get().getAlgorithmProvider( idProviderName );

            JWT.require( rsaAlgorithmProvider.getAlgorithm( decodedJwt.getAlgorithm() ) ).acceptLeeway( 1 ).   // 1 sec for nbf and iat
                build().verify( decodedJwt );

            return new MapMapper( JwtUtil.parsePayload( decodedJwt.getPayload() ) );
        }
        catch ( Exception e )
        {
            LOG.debug( "Failed to validate token: {}", e.getMessage() );
            return null;
        }
    }
}
