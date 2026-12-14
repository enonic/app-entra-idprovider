package com.enonic.app.oidcidprovider;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.LinkedHashSet;
import java.util.function.Supplier;
import java.util.stream.Collectors;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;

import com.enonic.app.oidcidprovider.mapper.ContextMapper;
import com.enonic.xp.portal.PortalRequest;
import com.enonic.xp.script.bean.BeanContext;
import com.enonic.xp.script.bean.ScriptBean;
import com.enonic.xp.shared.SharedMap;
import com.enonic.xp.shared.SharedMapService;
import com.enonic.xp.web.HttpStatus;
import com.enonic.xp.web.WebException;
import com.enonic.xp.web.servlet.ServletRequestUrlHelper;
import com.enonic.xp.web.servlet.UriRewritingResult;
import com.enonic.xp.web.vhost.VirtualHost;
import com.enonic.xp.web.vhost.VirtualHostHelper;

public class PortalRequestBean
    implements ScriptBean
{
    /**
     * How long the user has to log in at the IdP once sent there. A flow not completed by then is
     * forgotten, whatever happens to the HTTP session.
     */
    static final int FLOW_TTL_SECONDS = 600;

    private static final String BROWSER = "browser";

    private static final String CREATED_AT = "createdAt";

    private String flowMapName;

    private String browsersSessionKey;

    private String idTokenSessionKey;

    private String autoLoginAttr;

    private PortalRequest portalRequest;

    private Supplier<SharedMapService> sharedMapService;

    public String getRequestUrl()
    {
        return ServletRequestUrlHelper.getFullUrl( this.portalRequest.getRawRequest() );
    }

    /**
     * Records an authentication flow as the user is sent to the IdP: in a map shared by all nodes,
     * so that any node may serve the callback, keyed by the state the IdP will send back, and bound
     * to this browser, so that only this browser may complete it.
     */
    public void storeContext( final String state, final String nonce, final String originalUrl, final String redirectUri, final String codeVerifier )
    {
        final var session = portalRequest.getRawRequest().getSession( true );

        final Context context =
            Context.create().state( state ).nonce( nonce ).originalUrl( originalUrl ).redirectUri( redirectUri ).codeVerifier( codeVerifier ).build();

        final Map<String, Object> flow = context.asMap();
        flow.put( BROWSER, browserName( session ) );
        flow.put( CREATED_AT, System.currentTimeMillis() );

        flows().set( state, flow, FLOW_TTL_SECONDS );
    }

    /**
     * Takes the flow with the state the IdP sent back, once and only for the browser that started
     * it. The flows of the user's other tabs stay, so that each of them completes its own login.
     */
    public ContextMapper removeContext( final String state )
    {
        final var session = portalRequest.getRawRequest().getSession( false );

        if ( session == null )
        {
            throw new WebException( HttpStatus.UNAUTHORIZED, "No session" );
        }

        final Set<String> browsers = browserNames( session );

        final SharedMap<String, Map<String, Object>> flows = flows();
        final Map<String, Object> current = flows.get( state );

        if ( current == null )
        {
            throw new WebException( HttpStatus.CONFLICT, "Invalid state parameter" );
        }

        final long now = System.currentTimeMillis();
        final List<Map<String, Object>> taken = new ArrayList<>( 1 );
        flows.modify( state, flow -> {
            if ( flow == null || isExpired( flow, now ) )
            {
                return null;
            }
            if ( !browsers.contains( flow.get( BROWSER ) ) )
            {
                // Another browser's flow: not ours to take, and not ours to drop.
                return flow;
            }
            taken.add( flow );
            return null;
        }, remainingSeconds( current, now ) );

        if ( taken.isEmpty() )
        {
            throw new WebException( HttpStatus.CONFLICT, "Invalid state parameter" );
        }

        final Map<String, Object> flow = taken.get( 0 );
        rememberBrowser( session, browserName( session ) );

        final Context context = Context.fromMap( flow );

        if ( !state.equals( context.getState() ) )
        {
            throw new IllegalStateException( "Session state mismatch" );
        }

        return ContextMapper.from( context );
    }

    private SharedMap<String, Map<String, Object>> flows()
    {
        return sharedMapService.get().getSharedMap( flowMapName );
    }

    private static boolean isExpired( final Map<String, Object> flow, final long now )
    {
        return now >= expiresAt( flow );
    }

    private static long expiresAt( final Map<String, Object> flow )
    {
        return (Long) flow.get( CREATED_AT ) + FLOW_TTL_SECONDS * 1000L;
    }

    /**
     * Whole seconds left before the flow times out, at least one, so that a write never outlives it.
     */
    private static int remainingSeconds( final Map<String, Object> flow, final long now )
    {
        return (int) Math.max( 1, ( expiresAt( flow ) - now + 999 ) / 1000 );
    }

    /**
     * The name a flow binds to: a digest of the session id, so that every node names the browser the
     * same without writing to the session, and two tabs that start at once, on any nodes, bind their
     * flows to one name. The id itself stays out of the shared map.
     */
    private static String browserName( final HttpSession session )
    {
        try
        {
            final byte[] digest = MessageDigest.getInstance( "SHA-256" ).digest( session.getId().getBytes( StandardCharsets.UTF_8 ) );
            return Base64.getUrlEncoder().withoutPadding().encodeToString( digest );
        }
        catch ( NoSuchAlgorithmException e )
        {
            throw new IllegalStateException( e );
        }
    }

    /**
     * The names this browser goes by: the one of the session it has now, and those it had before XP
     * renewed the session id at a login, see {@link #rememberBrowser}.
     */
    @SuppressWarnings("unchecked")
    private Set<String> browserNames( final HttpSession session )
    {
        final Set<String> names = new LinkedHashSet<>();
        final List<String> remembered = (List<String>) session.getAttribute( browsersSessionKey );
        if ( remembered != null )
        {
            names.addAll( remembered );
        }
        names.add( browserName( session ) );
        return names;
    }

    /**
     * Keeps the name the session goes by at a callback, before the login that follows renews the
     * session id. XP copies session attributes into the renewed session, so the flows of the user's
     * other tabs, bound to that name, still complete: those started before this login, and those
     * started after an earlier one, which a callback that remembered only its own flow's name would
     * lose at the next renewal. Concurrent callbacks remember the same name, so the replicated store
     * may order their writes as it likes. A new name comes only with a new session id, that is one
     * per login the session goes through, so the list stays short.
     */
    @SuppressWarnings("unchecked")
    private void rememberBrowser( final HttpSession session, final String name )
    {
        final List<String> remembered = (List<String>) session.getAttribute( browsersSessionKey );
        if ( remembered != null && remembered.contains( name ) )
        {
            return;
        }
        final List<String> names = remembered == null ? new ArrayList<>() : new ArrayList<>( remembered );
        names.add( name );
        session.setAttribute( browsersSessionKey, names );
    }

    public void storeIdToken( final String idToken )
    {
        final var session = portalRequest.getRawRequest().getSession( true );
        session.setAttribute( idTokenSessionKey, idToken );
    }

    public String getIdToken()
    {
        final var session = portalRequest.getRawRequest().getSession( false );
        return session != null ? (String) session.getAttribute( idTokenSessionKey ) : null;
    }

    public void autoLoginFailed()
    {
        this.portalRequest.getRawRequest().setAttribute( autoLoginAttr, Boolean.TRUE );
    }

    public boolean isAutoLoginFailed()
    {
        return Boolean.TRUE.equals( this.portalRequest.getRawRequest().getAttribute( autoLoginAttr ) );
    }

    /**
     * Whether the virtual host of the request accepts a bearer token naming these audiences, by the
     * rule XP applies when the token is handed over at login: an audience the host declares, or a URL
     * at or under the host's own that the request is at or below. XP's issuer name is not an audience
     * for an upstream token.
     */
    public boolean acceptsAudience( final List<String> audience )
    {
        final HttpServletRequest rawRequest = portalRequest.getRawRequest();
        final VirtualHost virtualHost = rawRequest == null ? null : VirtualHostHelper.getVirtualHost( rawRequest );
        final Set<String> named = audience.stream().filter( Objects::nonNull ).collect( Collectors.toUnmodifiableSet() );
        if ( virtualHost == null || named.isEmpty() )
        {
            return false;
        }
        // A name none of the audiences is, so that none of them counts as XP's own.
        String notNamed = "";
        while ( named.contains( notNamed ) )
        {
            notNamed += "-";
        }
        return virtualHost.acceptsAudience( named, notNamed, requestedUrl( rawRequest ) );
    }

    /**
     * The URL the request came to as the client sent it, the one XP holds the audience against; null
     * when the path is not in canonical form.
     */
    private String requestedUrl( final HttpServletRequest rawRequest )
    {
        final String path = VirtualHostHelper.getRequestedPath( rawRequest );
        if ( path == null )
        {
            return null;
        }
        final String scheme = portalRequest.getScheme();
        final int port = portalRequest.getPort();
        final boolean defaultPort = port <= 0 || ( "https".equals( scheme ) ? port == 443 : "http".equals( scheme ) && port == 80 );
        return scheme + "://" + portalRequest.getHost() + ( defaultPort ? "" : ":" + port ) + path;
    }

    public String getRedirectUri()
    {
        final VirtualHost virtualHost = VirtualHostHelper.getVirtualHost( portalRequest.getRawRequest() );

        final UriRewritingResult rewritingResult =
            ServletRequestUrlHelper.rewriteUri( portalRequest.getRawRequest(), virtualHost.getTarget() );

        if ( rewritingResult.isOutOfScope() )
        {
            throw new IllegalStateException( "URI out of scope on vhost target " + virtualHost.getTarget() );
        }

        final String rewrittenUri = rewritingResult.getRewrittenUri();

        final String path = rewrittenUri.endsWith( "/" ) ? rewrittenUri.substring( 0, rewrittenUri.length() - 1 ) : rewrittenUri;

        return ServletRequestUrlHelper.getServerUrl( portalRequest.getRawRequest() ) + path + "/_/idprovider/" +
            virtualHost.getDefaultIdProviderKey().toString();
    }

    @Override
    public void initialize( final BeanContext context )
    {
        this.flowMapName = context.getApplicationKey() + ".flow";
        this.browsersSessionKey = context.getApplicationKey() + ".browsers";
        this.idTokenSessionKey = context.getApplicationKey() + ".idtoken";
        this.autoLoginAttr = context.getApplicationKey() + ".autoLoginFailed";
        this.portalRequest = context.getBinding( PortalRequest.class ).get();
        this.sharedMapService = context.getService( SharedMapService.class );
    }
}
