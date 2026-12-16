package br.com.birthhub360.prospector;

import static org.junit.Assert.*;

import org.junit.Test;

/**
 * Teste unitário local (host) do contrato de deep link nativo.
 * Substitui o boilerplate 2+2 do template Capacitor: valida o espelho
 * VALID_TABS de MainActivity (paridade fina com src/lib/navigationBus.ts
 * segue nos testes TS de paridade).
 */
public class ExampleUnitTest {

    @Test
    public void validTabs_containsCoreDestinations() {
        assertTrue(MainActivity.VALID_TABS.contains("dashboard"));
        assertTrue(MainActivity.VALID_TABS.contains("crm"));
        assertTrue(MainActivity.VALID_TABS.contains("prospect"));
    }

    @Test
    public void validTabs_excludesHiddenTabs() {
        // NAV_HIDDEN_TABS do contrato TS nao sao destinos de deep link.
        assertFalse(MainActivity.VALID_TABS.contains("voice-hub"));
        assertFalse(MainActivity.VALID_TABS.contains("outbound"));
        assertFalse(MainActivity.VALID_TABS.contains("dialer"));
    }
}
