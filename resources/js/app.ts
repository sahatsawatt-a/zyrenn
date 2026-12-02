// First, so it hears the browser's Back before Inertia does (lib/pageSteps)
import './lib/pageSteps';
import { createInertiaApp, router } from '@inertiajs/vue3';
import { initializeTheme } from './composables/useAppearance';
import AppLayout from './layouts/AppLayout.vue';
import AuthLayout from './layouts/AuthLayout.vue';
import SettingsLayout from './layouts/settings/Layout.vue';
import { watchForUpdates } from './lib/appUpdates';
import { initializeFlashToast } from './lib/flashToast';
import { configureEcho, echo } from '@laravel/echo-vue';
import { restWhenHidden } from './lib/restWhenHidden';
import { followSystemParts } from './features/designs/system/edited';

// The socket rides the page's own origin: nginx carries /app/ through to Reverb
// (see docker/nginx/app.conf), so it follows whatever address the page was
// opened on -- the https hostname, localhost, or an IP on the LAN. Reading a
// host out of VITE_REVERB_* would bake one address into the bundle at build
// time and break every other way in.
//
// Only in a browser: this file is also run to render pages on the server
// (Inertia SSR), where there is no page, no origin and no socket to open.
if (typeof window !== 'undefined') {
    configureEcho({
        broadcaster: 'reverb',
        wsHost: window.location.hostname,
        wsPort: Number(window.location.port || 80),
        wssPort: Number(window.location.port || 443),
        forceTLS: window.location.protocol === 'https:',
        enabledTransports: ['ws', 'wss'],
    });

    // Let go while the tab is hidden (lib/restWhenHidden). Its channels
    // stay, and are joined again when it connects
    const pusher = () =>
        (
            echo().connector as {
                pusher: { connect: () => void; disconnect: () => void };
            }
        ).pusher;
    restWhenHidden({
        rest: () => pusher().disconnect(),
        wake: () => pusher().connect(),
    });

    // A newer build out: reloaded at a quiet moment (lib/appUpdates)
    watchForUpdates();

    // The system's parts as its admins changed them, followed page to page
    // -- the first page too, which Inertia also tells of
    router.on('navigate', (event) =>
        followSystemParts(event.detail.page.props.systemParts),
    );
}

const appName = import.meta.env.VITE_APP_NAME || 'Laravel';

void createInertiaApp({
    title: (title) => (title ? `${title} - ${appName}` : appName),
    layout: (name) => {
        switch (true) {
            // Read without an account, drawn for the renderer, or a presenter's
            // window beside a show: nothing of the app round them
            case name === 'Welcome' ||
                name === 'boards/Render' ||
                name === 'designs/Render' ||
                name === 'media/GraphicRender' ||
                // A house pictured from several sides, for MCP to look over
                name === 'houses/Views' ||
                // A note read through its public link
                name === 'notes/Public' ||
                // An exercise done through its public link (in PublicLayout)
                name === 'exercises/Shared' ||
                name === 'exercises/SharedFolder' ||
                name === 'boards/Presenter' ||
                // A prototype played: the screen and its own bar, nothing else
                name === 'prototypes/Play' ||
                // A robot program judged by the server's own browser
                name === 'robots/Grade' ||
                name.startsWith('legal/'):
                return null;
            case name.startsWith('auth/'):
                return AuthLayout;
            case name.startsWith('settings/'):
                return [AppLayout, SettingsLayout];
            default:
                return AppLayout;
        }
    },
    progress: {
        color: '#4B5563',
    },
});

// This will set light / dark mode on page load...
initializeTheme();

// This will listen for flash toast data from the server...
initializeFlashToast();
