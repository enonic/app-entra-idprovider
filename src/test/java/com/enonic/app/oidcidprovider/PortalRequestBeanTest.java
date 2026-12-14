package com.enonic.app.oidcidprovider;

import java.lang.reflect.Proxy;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.Function;
import java.util.function.Supplier;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;

import com.enonic.app.oidcidprovider.mapper.ContextMapper;
import com.enonic.xp.app.ApplicationKey;
import com.enonic.xp.portal.PortalRequest;
import com.enonic.xp.resource.ResourceKey;
import com.enonic.xp.script.bean.BeanContext;
import com.enonic.xp.script.serializer.MapGenerator;
import com.enonic.xp.shared.SharedMap;
import com.enonic.xp.shared.SharedMapService;
import com.enonic.xp.web.HttpStatus;
import com.enonic.xp.web.WebException;
import com.enonic.xp.web.vhost.VirtualHost;
import com.enonic.xp.web.vhost.VirtualHostHelper;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class PortalRequestBeanTest
{
    private static final String FLOW_MAP = "com.enonic.app.oidcidprovider.flow";

    private static final String BROWSERS_KEY = "com.enonic.app.oidcidprovider.browsers";

    private static int sessionIds;

    /**
     * The shared map, as all nodes see it.
     */
    private final FakeSharedMap<String, Map<String, Object>> flows = new FakeSharedMap<>();

    private final SharedMapService sharedMapService = new SharedMapService()
    {
        @Override
        @SuppressWarnings("unchecked")
        public <K, V> SharedMap<K, V> getSharedMap( final String name )
        {
            assertEquals( FLOW_MAP, name );
            return (SharedMap<K, V>) flows;
        }
    };

    /**
     * One node: its own request, and its own copy of the session as a replicated store hands it over.
     */
    private final class Node
    {
        final Map<String, Object> attributes = new HashMap<>();

        /**
         * The session's attributes; null while the request has no session.
         */
        Map<String, Object> sessionAttributes;

        String sessionId;

        final PortalRequest portalRequest = new PortalRequest();

        final PortalRequestBean bean = new PortalRequestBean();

        Node()
        {
            final HttpServletRequest rawRequest =
                (HttpServletRequest) Proxy.newProxyInstance( getClass().getClassLoader(), new Class<?>[]{HttpServletRequest.class},
                                                             ( proxy, method, args ) -> switch ( method.getName() )
                                                             {
                                                                 case "getAttribute" -> attributes.get( (String) args[0] );
                                                                 case "setAttribute" -> attributes.put( (String) args[0], args[1] );
                                                                 case "getSession" -> session( args.length == 0 || (Boolean) args[0] );
                                                                 default -> null;
                                                             } );
            portalRequest.setRawRequest( rawRequest );
            portalRequest.setScheme( "https" );
            portalRequest.setHost( "api.example.com" );
            portalRequest.setPort( 443 );
            bean.initialize( new BeanContext()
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
                    return () -> type.cast( portalRequest );
                }

                @Override
                public <T> Supplier<T> getService( final Class<T> type )
                {
                    return () -> type == SharedMapService.class ? type.cast( sharedMapService ) : null;
                }
            } );
        }

        /**
         * The request's session, made when asked to and there is none, as a servlet container would.
         */
        HttpSession session( final boolean create )
        {
            if ( sessionAttributes == null )
            {
                if ( !create )
                {
                    return null;
                }
                sessionAttributes = new HashMap<>();
                sessionId = "session-" + ++sessionIds;
            }
            return (HttpSession) Proxy.newProxyInstance( getClass().getClassLoader(), new Class<?>[]{HttpSession.class},
                                                         ( proxy, method, args ) -> switch ( method.getName() )
                                                         {
                                                             case "getId" -> sessionId;
                                                             case "getAttribute" -> sessionAttributes.get( (String) args[0] );
                                                             case "setAttribute" -> sessionAttributes.put( (String) args[0], args[1] );
                                                             case "removeAttribute" -> sessionAttributes.remove( (String) args[0] );
                                                             default -> null;
                                                         } );
        }

        /**
         * The session as the replicated store hands it to this node: the other node's last snapshot.
         */
        void sessionFrom( final Node other )
        {
            sessionAttributes = new HashMap<>( other.sessionAttributes );
            sessionId = other.sessionId;
        }

        /**
         * The session as XP renews it at login: a new id, the attributes copied over.
         */
        void renewSession()
        {
            sessionAttributes = new HashMap<>( sessionAttributes );
            sessionId = "session-" + ++sessionIds;
        }

        void storeContext( final String state )
        {
            bean.storeContext( state, "nonce-" + state, "https://example.com/" + state, "https://example.com/_/idprovider/oidc",
                               "verifier-" + state );
        }

        /**
         * The context as the script sees it: what the mapper writes, flat.
         */
        Map<String, Object> removeContext( final String state )
        {
            final Map<String, Object> values = new HashMap<>();
            final ContextMapper mapper = bean.removeContext( state );
            mapper.serialize( (MapGenerator) Proxy.newProxyInstance( getClass().getClassLoader(), new Class<?>[]{MapGenerator.class},
                                                                     ( proxy, method, args ) -> {
                                                                         if ( "value".equals( method.getName() ) && args.length == 2 )
                                                                         {
                                                                             values.put( (String) args[0], args[1] );
                                                                         }
                                                                         return proxy;
                                                                     } ) );
            return values;
        }

        WebException removeContextFails( final String state )
        {
            return assertThrows( WebException.class, () -> bean.removeContext( state ) );
        }
    }

    /**
     * A shared map with the atomic modify of the real ones, that remembers the TTL each write asked for.
     */
    private static final class FakeSharedMap<K, V>
        implements SharedMap<K, V>
    {
        final ConcurrentHashMap<K, V> map = new ConcurrentHashMap<>();

        final ConcurrentHashMap<K, Integer> ttl = new ConcurrentHashMap<>();

        @Override
        public V get( final K key )
        {
            return map.get( key );
        }

        @Override
        public void delete( final K key )
        {
            map.remove( key );
        }

        @Override
        public void set( final K key, final V value )
        {
            set( key, value, -1 );
        }

        @Override
        public void set( final K key, final V value, final int ttlSeconds )
        {
            modify( key, v -> value, ttlSeconds );
        }

        @Override
        public V modify( final K key, final Function<V, V> modifier )
        {
            return modify( key, modifier, -1 );
        }

        @Override
        public V modify( final K key, final Function<V, V> modifier, final int ttlSeconds )
        {
            ttl.put( key, ttlSeconds );
            return map.compute( key, ( k, v ) -> modifier.apply( v ) );
        }
    }

    private Node node;

    private PortalRequest portalRequest;

    private PortalRequestBean bean;

    private boolean accepted;

    private Set<String> askedAudience;

    private String askedSelf;

    private String askedRequestUrl;

    private int asked;

    @BeforeEach
    public void setUp()
    {
        node = new Node();
        portalRequest = node.portalRequest;
        bean = node.bean;
    }

    @Test
    public void eachTabCompletesItsOwnLogin()
    {
        node.storeContext( "state1" );
        node.storeContext( "state2" );

        assertEquals( "https://example.com/state1", node.removeContext( "state1" ).get( "originalUrl" ) );
        assertEquals( "https://example.com/state2", node.removeContext( "state2" ).get( "originalUrl" ) );
    }

    @Test
    public void theTabsMayFinishInAnyOrder()
    {
        node.storeContext( "state1" );
        node.storeContext( "state2" );

        assertEquals( "nonce-state2", node.removeContext( "state2" ).get( "nonce" ) );
        assertEquals( "nonce-state1", node.removeContext( "state1" ).get( "nonce" ) );
    }

    @Test
    public void theWholeContextComesBack()
    {
        node.storeContext( "state1" );

        final Map<String, Object> context = node.removeContext( "state1" );

        assertEquals( "state1", context.get( "state" ) );
        assertEquals( "nonce-state1", context.get( "nonce" ) );
        assertEquals( "https://example.com/state1", context.get( "originalUrl" ) );
        assertEquals( "https://example.com/_/idprovider/oidc", context.get( "redirectUri" ) );
        assertEquals( "verifier-state1", context.get( "codeVerifier" ) );
    }

    @Test
    public void aFlowWithoutAVerifierIsStored()
    {
        bean.storeContext( "state1", "nonce", "https://example.com/", "https://example.com/_/idprovider/oidc", null );

        assertNull( node.removeContext( "state1" ).get( "codeVerifier" ) );
    }

    @Test
    public void aFlowLivesForAsLongAsTheUserHasToLogIn()
    {
        node.storeContext( "state1" );

        assertEquals( PortalRequestBean.FLOW_TTL_SECONDS, flows.ttl.get( "state1" ) );
    }

    @Test
    public void aStateNotStoredIsRefusedAndTheOthersKept()
    {
        node.storeContext( "state1" );

        final WebException e = node.removeContextFails( "other" );

        assertEquals( HttpStatus.CONFLICT, e.getStatus() );
        assertEquals( "Invalid state parameter", e.getMessage() );
        assertEquals( Set.of( "state1" ), flows.map.keySet() );
    }

    @Test
    public void aCallbackWithoutAFlowIsRefused()
    {
        node.session( true );

        final WebException e = node.removeContextFails( "state1" );

        assertEquals( HttpStatus.CONFLICT, e.getStatus() );
        assertEquals( "Invalid state parameter", e.getMessage() );
    }

    @Test
    public void aStateIsConsumedOnce()
    {
        node.storeContext( "state1" );
        node.removeContext( "state1" );

        assertEquals( HttpStatus.CONFLICT, node.removeContextFails( "state1" ).getStatus() );
        assertTrue( flows.map.isEmpty() );
    }

    @Test
    public void aCallbackWithoutASessionIsUnauthorized()
    {
        assertEquals( HttpStatus.UNAUTHORIZED, node.removeContextFails( "state1" ).getStatus() );
    }

    @Test
    public void startingAFlowWritesNothingToTheSession()
    {
        node.storeContext( "state1" );

        assertEquals( Set.of(), node.sessionAttributes.keySet() );
    }

    @Test
    public void theOtherTabCompletesAfterTheLoginOfTheFirstRenewedTheSessionId()
    {
        node.storeContext( "state1" );
        node.storeContext( "state2" );

        node.removeContext( "state1" );
        node.renewSession();

        assertEquals( "nonce-state2", node.removeContext( "state2" ).get( "nonce" ) );
    }

    @Test
    public void theRenewedSessionCompletesTheOtherTabOnAnyNode()
    {
        node.storeContext( "state1" );
        node.storeContext( "state2" );
        node.removeContext( "state1" );
        node.renewSession();
        final Node other = new Node();
        other.sessionFrom( node );

        assertEquals( "nonce-state2", other.removeContext( "state2" ).get( "nonce" ) );
    }

    @Test
    public void aFlowStartedAfterARenewalCompletesAfterTheNextOne()
    {
        node.storeContext( "state1" );
        node.removeContext( "state1" );
        node.renewSession();
        node.storeContext( "state2" );
        node.storeContext( "state3" );
        node.removeContext( "state2" );
        node.renewSession();

        assertEquals( "nonce-state3", node.removeContext( "state3" ).get( "nonce" ) );
    }

    @Test
    public void aFlowStartedBetweenTwoLoginsCompletesAfterTheSecond()
    {
        node.storeContext( "state1" );
        node.storeContext( "state2" );
        node.removeContext( "state1" );
        node.renewSession();
        node.storeContext( "state3" );
        node.removeContext( "state2" );
        node.renewSession();

        assertEquals( "nonce-state3", node.removeContext( "state3" ).get( "nonce" ) );
    }

    @Test
    public void anotherBrowserCannotCompleteTheFlowAndDoesNotDisturbIt()
    {
        node.storeContext( "state1" );
        final Node other = new Node();
        other.storeContext( "state2" );

        final WebException e = other.removeContextFails( "state1" );

        assertEquals( HttpStatus.CONFLICT, e.getStatus() );
        assertEquals( "Invalid state parameter", e.getMessage() );
        assertEquals( "nonce-state1", node.removeContext( "state1" ).get( "nonce" ) );
    }

    @Test
    public void anyNodeServesTheCallback()
    {
        final Node nodeA = node;
        final Node nodeB = new Node();
        nodeA.storeContext( "state1" );
        nodeB.sessionFrom( nodeA );
        nodeB.storeContext( "state2" );
        nodeA.sessionFrom( nodeB );

        assertEquals( "nonce-state1", nodeB.removeContext( "state1" ).get( "nonce" ) );
        assertEquals( "nonce-state2", nodeA.removeContext( "state2" ).get( "nonce" ) );
    }

    @Test
    public void overlappingCallbacksOnTwoNodesTakeTheFlowOnce()
        throws Exception
    {
        final Node nodeA = node;
        final Node nodeB = new Node();
        nodeA.storeContext( "state1" );
        nodeB.sessionFrom( nodeA );

        final CountDownLatch start = new CountDownLatch( 1 );
        final ExecutorService pool = Executors.newFixedThreadPool( 2 );
        try
        {
            final List<Future<Boolean>> results = List.of( pool.submit( () -> {
                start.await();
                return taken( nodeA, "state1" );
            } ), pool.submit( () -> {
                start.await();
                return taken( nodeB, "state1" );
            } ) );
            start.countDown();

            int taken = 0;
            for ( final Future<Boolean> result : results )
            {
                taken += result.get() ? 1 : 0;
            }
            assertEquals( 1, taken );
        }
        finally
        {
            pool.shutdownNow();
        }
        assertTrue( flows.map.isEmpty() );
    }

    @Test
    public void overlappingStartsOnTwoNodesBeforeAnySnapshotIsPersistedBothComplete()
    {
        final Node nodeA = node;
        final Node nodeB = new Node();
        nodeA.session( true );
        nodeB.sessionFrom( nodeA );

        // Both nodes read the session before either wrote to it.
        nodeA.storeContext( "state1" );
        nodeB.storeContext( "state2" );

        // The store persists one snapshot, B's; A's is overwritten.
        nodeA.sessionFrom( nodeB );

        assertEquals( "nonce-state1", nodeB.removeContext( "state1" ).get( "nonce" ) );
        assertEquals( "nonce-state2", nodeA.removeContext( "state2" ).get( "nonce" ) );
    }

    @Test
    public void overlappingStartsOnTwoNodesBothComplete()
        throws Exception
    {
        final Node nodeA = node;
        final Node nodeB = new Node();
        nodeA.session( true );
        nodeB.sessionFrom( nodeA );

        final CountDownLatch start = new CountDownLatch( 1 );
        final ExecutorService pool = Executors.newFixedThreadPool( 2 );
        try
        {
            final List<Future<?>> results = List.of( pool.submit( () -> {
                start.await();
                nodeA.storeContext( "state1" );
                return null;
            } ), pool.submit( () -> {
                start.await();
                nodeB.storeContext( "state2" );
                return null;
            } ) );
            start.countDown();
            for ( final Future<?> result : results )
            {
                result.get();
            }
        }
        finally
        {
            pool.shutdownNow();
        }

        assertEquals( Set.of( "state1", "state2" ), flows.map.keySet() );
        nodeA.sessionFrom( nodeB );
        assertEquals( "nonce-state1", nodeB.removeContext( "state1" ).get( "nonce" ) );
        assertEquals( "nonce-state2", nodeA.removeContext( "state2" ).get( "nonce" ) );
    }

    @Test
    public void concurrentCallbacksRememberTheSameNameSoEitherSnapshotServesTheNextTab()
    {
        final Node nodeA = node;
        final Node nodeB = new Node();
        nodeA.storeContext( "state1" );
        nodeA.storeContext( "state2" );
        nodeA.storeContext( "state3" );
        nodeB.sessionFrom( nodeA );

        nodeA.removeContext( "state1" );
        nodeB.removeContext( "state2" );

        assertEquals( nodeA.sessionAttributes.get( BROWSERS_KEY ), nodeB.sessionAttributes.get( BROWSERS_KEY ) );
        nodeA.renewSession();
        nodeB.sessionFrom( nodeA );
        assertEquals( "nonce-state3", nodeB.removeContext( "state3" ).get( "nonce" ) );
    }

    private static boolean taken( final Node node, final String state )
    {
        try
        {
            node.removeContext( state );
            return true;
        }
        catch ( WebException e )
        {
            assertEquals( HttpStatus.CONFLICT, e.getStatus() );
            return false;
        }
    }

    /**
     * A virtual host that records what it is asked and answers as the test says: the rule is XP's.
     */
    @SuppressWarnings("unchecked")
    private void virtualHost( final String requestedPath )
    {
        final VirtualHost virtualHost =
            (VirtualHost) Proxy.newProxyInstance( getClass().getClassLoader(), new Class<?>[]{VirtualHost.class}, ( proxy, method, args ) -> {
                if ( "acceptsAudience".equals( method.getName() ) )
                {
                    asked++;
                    askedAudience = (Set<String>) args[0];
                    askedSelf = (String) args[1];
                    askedRequestUrl = (String) args[2];
                    return accepted;
                }
                return null;
            } );
        VirtualHostHelper.setVirtualHost( portalRequest.getRawRequest(), virtualHost );
        VirtualHostHelper.setRequestedPath( portalRequest.getRawRequest(), requestedPath );
    }

    @Test
    public void asksXpWithTheAudiencesAndTheUrlAsTheClientSentIt()
    {
        virtualHost( "/api/mcp/" );
        accepted = true;

        assertTrue( bean.acceptsAudience( List.of( "https://api.example.com/api/mcp/", "https://tenant.example.com/userinfo" ) ) );

        assertEquals( Set.of( "https://api.example.com/api/mcp/", "https://tenant.example.com/userinfo" ), askedAudience );
        assertEquals( "https://api.example.com/api/mcp/", askedRequestUrl, "the trailing slash is kept, the default port left out" );
    }

    @Test
    public void xpDecides()
    {
        virtualHost( "/api/mcp" );
        accepted = false;

        assertFalse( bean.acceptsAudience( List.of( "https://api.example.com/api/other" ) ) );
        assertEquals( 1, asked );
    }

    @Test
    public void aPortThatIsNotTheSchemesDefaultIsNamed()
    {
        portalRequest.setScheme( "http" );
        portalRequest.setHost( "localhost" );
        portalRequest.setPort( 8080 );
        virtualHost( "/api/mcp" );
        accepted = true;

        bean.acceptsAudience( List.of( "http://localhost:8080/api/mcp" ) );

        assertEquals( "http://localhost:8080/api/mcp", askedRequestUrl );
    }

    @Test
    public void noneOfTheAudiencesCountsAsXpsOwnName()
    {
        virtualHost( "/api/mcp" );
        accepted = true;

        bean.acceptsAudience( List.of( "", "-", "xp" ) );

        assertFalse( askedAudience.contains( askedSelf ) );
    }

    @Test
    public void aPathThatIsNotCanonicalNamesNoUrl()
    {
        virtualHost( null );
        accepted = false;

        assertFalse( bean.acceptsAudience( List.of( "https://api.example.com/api/mcp" ) ) );
        assertNull( askedRequestUrl );
    }

    @Test
    public void aTokenForNoAudienceIsRefusedWithoutAsking()
    {
        virtualHost( "/api/mcp" );
        accepted = true;

        assertFalse( bean.acceptsAudience( List.of() ) );
        assertEquals( 0, asked );
    }

    @Test
    public void withoutAVirtualHostNothingIsAccepted()
    {
        assertFalse( bean.acceptsAudience( List.of( "https://api.example.com/api/mcp" ) ) );
    }
}
