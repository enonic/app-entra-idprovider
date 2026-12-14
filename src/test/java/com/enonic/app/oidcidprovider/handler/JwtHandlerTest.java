package com.enonic.app.oidcidprovider.handler;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.auth0.jwt.JWT;
import com.auth0.jwt.JWTCreator;
import com.auth0.jwt.algorithms.Algorithm;

import com.enonic.xp.app.ApplicationKey;
import com.enonic.xp.resource.ResourceKey;
import com.enonic.xp.script.bean.BeanContext;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

public class JwtHandlerTest
{
    private static final String ID_PROVIDER = "jwthandlertest";

    private static final String ISSUER = "https://tenant.example.com/";

    private static KeyPair providerKeys;

    private static KeyPair otherKeys;

    private static JwtHandler handler;

    @BeforeAll
    public static void setUp( @TempDir final Path dir )
        throws Exception
    {
        final KeyPairGenerator generator = KeyPairGenerator.getInstance( "RSA" );
        generator.initialize( 2048 );
        providerKeys = generator.generateKeyPair();
        otherKeys = generator.generateKeyPair();

        final RSAPublicKey publicKey = (RSAPublicKey) providerKeys.getPublic();
        final Base64.Encoder encoder = Base64.getUrlEncoder().withoutPadding();
        final String jwks = "{\"keys\":[{\"kty\":\"RSA\",\"use\":\"sig\",\"alg\":\"RS256\",\"kid\":\"key1\",\"n\":\"" +
            encoder.encodeToString( unsigned( publicKey.getModulus().toByteArray() ) ) + "\",\"e\":\"" +
            encoder.encodeToString( unsigned( publicKey.getPublicExponent().toByteArray() ) ) + "\"}]}";
        final Path jwksFile = Files.writeString( dir.resolve( "jwks.json" ), jwks, StandardCharsets.UTF_8 );

        final IdProviderConfigService configService = new IdProviderConfigService();
        configService.storeConfig( ID_PROVIDER, Map.of( "jwksUri", jwksFile.toUri().toString() ) );

        handler = new JwtHandler();
        handler.initialize( new BeanContext()
        {
            @Override
            public ApplicationKey getApplicationKey()
            {
                return ApplicationKey.from( "com.enonic.app.oidcidprovider" );
            }

            @Override
            public ResourceKey getResourceKey()
            {
                return null;
            }

            @Override
            public <T> Supplier<T> getBinding( final Class<T> type )
            {
                return () -> null;
            }

            @Override
            public <T> Supplier<T> getService( final Class<T> type )
            {
                return () -> type.cast( configService );
            }
        } );
    }

    private static byte[] unsigned( final byte[] bytes )
    {
        return bytes.length > 1 && bytes[0] == 0 ? Arrays.copyOfRange( bytes, 1, bytes.length ) : bytes;
    }

    private static final String AUDIENCE = "https://api.example.com/api/mcp";

    private static String token( final KeyPair keys, final String issuer )
    {
        return token( keys, issuer, AUDIENCE );
    }

    private static String token( final KeyPair keys, final String issuer, final String... audience )
    {
        return tenantToken( keys, issuer, null, audience );
    }

    private static String tenantToken( final KeyPair keys, final String issuer, final String tid, final String... audience )
    {
        final JWTCreator.Builder builder =
            JWT.create().withClaim( "tid", tid ).withKeyId( "key1" ).withIssuer( issuer ).withSubject( "alice" ).withExpiresAt( Instant.now().plusSeconds( 300 ) );
        if ( audience.length > 0 )
        {
            builder.withAudience( audience );
        }
        return builder.sign( Algorithm.RSA256( (RSAPublicKey) keys.getPublic(), (RSAPrivateKey) keys.getPrivate() ) );
    }

    @Test
    public void withAllowedAudiencesTheTokenMustNameOne()
    {
        final List<String> allowed = List.of( "my-client", AUDIENCE );

        assertNotNull( handler.validateTokenAndGetPayload( token( providerKeys, ISSUER ), ID_PROVIDER, allowed, List.of() ) );
        assertNotNull( handler.validateTokenAndGetPayload( token( providerKeys, ISSUER, "other", "my-client" ), ID_PROVIDER, allowed, List.of() ) );
        assertNull( handler.validateTokenAndGetPayload( token( providerKeys, ISSUER, "other" ), ID_PROVIDER, allowed, List.of() ) );
        // a token for no audience at all names none of them
        assertNull( handler.validateTokenAndGetPayload( token( providerKeys, ISSUER, new String[0] ), ID_PROVIDER, allowed, List.of() ) );
    }

    @Test
    public void withoutAllowedAudiencesTheAudienceIsNotChecked()
    {
        assertNotNull( handler.validateTokenAndGetPayload( token( providerKeys, ISSUER, "other" ), ID_PROVIDER, List.of(), List.of() ) );
        assertNotNull( handler.validateTokenAndGetPayload( token( providerKeys, ISSUER, new String[0] ), ID_PROVIDER, List.of(), List.of() ) );
    }

    @Test
    public void aTokenOfAnAllowedIssuerIsAccepted()
    {
        assertNotNull( handler.validateTokenAndGetPayload( token( providerKeys, ISSUER ), ID_PROVIDER, List.of(), List.of( ISSUER ) ) );
        assertNotNull( handler.validateTokenAndGetPayload( token( providerKeys, ISSUER ), ID_PROVIDER, List.of(),
                                                           List.of( "https://other.example.com/", ISSUER ) ) );
    }

    @Test
    public void aTokenOfAnotherIssuerSignedWithTheProvidersKeysIsRefused()
    {
        final String otherTenant = token( providerKeys, "https://other-tenant.example.com/" );

        assertNull( handler.validateTokenAndGetPayload( otherTenant, ID_PROVIDER, List.of(), List.of( ISSUER ) ) );
        // the issuer compares as a string
        assertNull( handler.validateTokenAndGetPayload( token( providerKeys, "https://tenant.example.com" ), ID_PROVIDER, List.of(),
                                                        List.of( ISSUER ) ) );
    }

    @Test
    public void aTokenWithoutIssuerIsRefusedWhereIssuersAreListed()
    {
        final String noIssuer = token( providerKeys, null );

        assertNull( handler.validateTokenAndGetPayload( noIssuer, ID_PROVIDER, List.of(), List.of( ISSUER ) ) );
        // not even a list that holds no issuer lets it through
        assertNull( handler.validateTokenAndGetPayload( noIssuer, ID_PROVIDER, List.of(), Arrays.asList( (String) null ) ) );
        assertNotNull( handler.validateTokenAndGetPayload( noIssuer, ID_PROVIDER, List.of(), List.of() ) );
    }

    @Test
    public void withoutAllowedIssuersTheIssuerIsNotChecked()
    {
        final String otherTenant = token( providerKeys, "https://other-tenant.example.com/" );

        assertNotNull( handler.validateTokenAndGetPayload( otherTenant, ID_PROVIDER, List.of(), List.of() ) );
    }

    @Test
    public void aTokenSignedWithOtherKeysIsRefusedWhateverItsIssuer()
    {
        assertNull( handler.validateTokenAndGetPayload( token( otherKeys, ISSUER ), ID_PROVIDER, List.of(), List.of( ISSUER ) ) );
    }

    private static final String ISSUER_TEMPLATE = "https://login.microsoftonline.com/{tenantid}/v2.0";

    private static final String TENANT = "11111111-2222-3333-4444-555555555555";

    private static final String TENANT_ISSUER = "https://login.microsoftonline.com/" + TENANT + "/v2.0";

    @Test
    public void aTemplateIssuerIsFilledInWithAnAllowedTenant()
    {
        final String tokenOfTenant = tenantToken( providerKeys, TENANT_ISSUER, TENANT );

        assertNotNull( handler.validateTokenAndGetPayload( tokenOfTenant, ID_PROVIDER, List.of(), List.of( ISSUER_TEMPLATE ), List.of( TENANT ) ) );
        assertNotNull( handler.validateTokenAndGetPayload( tokenOfTenant, ID_PROVIDER, List.of(), List.of( ISSUER_TEMPLATE ), List.of( "*" ) ) );
    }

    @Test
    public void aTemplateIssuerRefusesATenantThatIsNotAllowed()
    {
        final String tokenOfTenant = tenantToken( providerKeys, TENANT_ISSUER, TENANT );

        assertNull( handler.validateTokenAndGetPayload( tokenOfTenant, ID_PROVIDER, List.of(), List.of( ISSUER_TEMPLATE ), List.of( "other" ) ) );
        // no tenants listed allows none
        assertNull( handler.validateTokenAndGetPayload( tokenOfTenant, ID_PROVIDER, List.of(), List.of( ISSUER_TEMPLATE ), List.of() ) );
        assertNull( handler.validateTokenAndGetPayload( tokenOfTenant, ID_PROVIDER, List.of(), List.of( ISSUER_TEMPLATE ) ) );
    }

    @Test
    public void aTemplateIssuerMustMatchTheTokensOwnTenant()
    {
        // an allowed tenant in tid does not let a token name another tenant's issuer
        final String mismatched = tenantToken( providerKeys, "https://login.microsoftonline.com/other/v2.0", TENANT );
        assertNull( handler.validateTokenAndGetPayload( mismatched, ID_PROVIDER, List.of(), List.of( ISSUER_TEMPLATE ), List.of( "*" ) ) );

        // a token without tid cannot fill in the template
        final String noTid = token( providerKeys, TENANT_ISSUER );
        assertNull( handler.validateTokenAndGetPayload( noTid, ID_PROVIDER, List.of(), List.of( ISSUER_TEMPLATE ), List.of( "*" ) ) );

        // nor does a token naming the template literally pass
        final String literal = tenantToken( providerKeys, ISSUER_TEMPLATE, TENANT );
        assertNull( handler.validateTokenAndGetPayload( literal, ID_PROVIDER, List.of(), List.of( ISSUER_TEMPLATE ), List.of( "*" ) ) );
    }
}
