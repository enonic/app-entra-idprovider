package com.enonic.app.oidcidprovider;

import java.util.HashMap;
import java.util.Map;

public class Context
{
    private final String state;

    private final String nonce;

    private final String redirectUri;

    private final String originalUrl;

    private final String codeVerifier;

    private Context( final Builder builder )
    {
        state = builder.state;
        nonce = builder.nonce;
        redirectUri = builder.redirectUri;
        originalUrl = builder.originalUrl;
        codeVerifier = builder.codeVerifier;
    }

    public static Builder create()
    {
        return new Builder();
    }

    public String getState()
    {
        return state;
    }

    public String getNonce()
    {
        return nonce;
    }

    public String getRedirectUri()
    {
        return redirectUri;
    }

    public String getOriginalUrl()
    {
        return originalUrl;
    }

    public String getCodeVerifier()
    {
        return codeVerifier;
    }

    /**
     * The context as a plain map that may be stored and shared, with room for more entries. A
     * missing value, such as the verifier when PKCE is off, is kept as null.
     */
    public Map<String, Object> asMap()
    {
        final Map<String, Object> map = new HashMap<>();
        map.put( "state", state );
        map.put( "nonce", nonce );
        map.put( "redirectUri", redirectUri );
        map.put( "originalUrl", originalUrl );
        map.put( "codeVerifier", codeVerifier );
        return map;
    }

    public static Context fromMap( final Map<String, ?> map )
    {
        return Context.create().state( (String) map.get( "state" ) ).nonce( (String) map.get( "nonce" ) ).redirectUri(
            (String) map.get( "redirectUri" ) ).originalUrl( (String) map.get( "originalUrl" ) ).codeVerifier(
            (String) map.get( "codeVerifier" ) ).build();
    }

    public static final class Builder
    {
        private String state;

        private String nonce;

        private String redirectUri;

        private String originalUrl;

        private String codeVerifier;

        private Builder()
        {
        }

        public Builder state( final String state )
        {
            this.state = state;
            return this;
        }

        public Builder nonce( final String nonce )
        {
            this.nonce = nonce;
            return this;
        }

        public Builder redirectUri( final String redirectUri )
        {
            this.redirectUri = redirectUri;
            return this;
        }

        public Builder originalUrl( final String originalUrl )
        {
            this.originalUrl = originalUrl;
            return this;
        }

        public Builder codeVerifier( final String codeVerifier )
        {
            this.codeVerifier = codeVerifier;
            return this;
        }

        public Context build()
        {
            return new Context( this );
        }
    }
}
