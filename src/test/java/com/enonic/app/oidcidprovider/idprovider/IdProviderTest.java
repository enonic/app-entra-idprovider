package com.enonic.app.oidcidprovider.idprovider;

import org.junit.jupiter.api.Test;

import com.enonic.xp.testing.ScriptTestSupport;

public class IdProviderTest
    extends ScriptTestSupport
{
    private void run( final String function )
    {
        runFunction( "/idprovider/idprovider-test.js", function );
    }

    @Test
    public void testUserinfoWithSameSubLogsIn()
    {
        run( "testUserinfoWithSameSubLogsIn" );
    }

    @Test
    public void testUserinfoWithoutSubRefusesAutoLogin()
    {
        run( "testUserinfoWithoutSubRefusesAutoLogin" );
    }

    @Test
    public void testUserinfoWithOtherSubRefusesAutoLogin()
    {
        run( "testUserinfoWithOtherSubRefusesAutoLogin" );
    }

    @Test
    public void testUserinfoErrorStatusRefusesAutoLogin()
    {
        run( "testUserinfoErrorStatusRefusesAutoLogin" );
    }

    @Test
    public void testUserinfoRequestFailureRefusesAutoLogin()
    {
        run( "testUserinfoRequestFailureRefusesAutoLogin" );
    }
}
