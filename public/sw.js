// Service Worker for offline support
const CACHE_NAME = 'j-fruits-v1-' + '{{BUILD_TIME}}'; // Will be replaced at build time
// Every file the game needs: the build fills in the list (vite-plugins/inject-build-time.ts), so the
// first visit caches it all in the background and the game then opens and plays with no network.
const urlsToCache = ['./', './play/', ...[/* PRECACHE */]];

// Install event - cache resources. All or nothing: if one file fails, install fails and the
// browser tries again on the next visit (instead of a half-filled cache that never gets fixed).
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            // cache: 'reload' skips the HTTP cache, so an old page never pairs with new files
            .then((cache) => cache.addAll(urlsToCache.map((u) => new Request(u, { cache: 'reload' }))))
            .then(() => console.log('✅ Service worker installed - cached files for offline use'))
    );
    // Don't auto-activate - wait for user confirmation via SKIP_WAITING message
    // This allows the update modal to show and wait for user interaction
});

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    const ours = cacheName.startsWith('j-fruits-') || cacheName.startsWith('fruit-bounce-');
                    if (ours && cacheName !== CACHE_NAME) {
                        console.log('🗑️ Cleaning up old cache:', cacheName);
                        return caches.delete(cacheName);
                    }
                })
            );
        })
    );
    console.log('✅ Service worker activated and ready');
    // Claim all clients immediately
    return self.clients.claim();
});

// Fetch event - serve from cache, fallback to network
self.addEventListener('fetch', (event) => {
    const { request } = event;

    // Anonymous play counting: never cache, never queue, let the browser send them
    if (request.url.startsWith('https://j-play.smvueno.workers.dev') || request.url.includes('/rest/v1/rpc/jfruits_count')) {
        return;
    }

    // Skip Supabase API calls - use stale-while-revalidate for leaderboard data
    if (request.url.includes('supabase.co')) {
        // For leaderboard endpoints, use stale-while-revalidate
        if (request.url.includes('/leaderboard')) {
            // Network First Strategy for Leaderboard
            // We need fresh data for Realtime updates.
            // 1. Try Network
            // 2. If successful, update cache and return
            // 3. If failed (offline), return cached response
            event.respondWith(
                fetch(request)
                    .then((networkResponse) => {
                        // Clone response to cache it
                        const responseToCache = networkResponse.clone();

                        if (networkResponse.ok) {
                            caches.open(CACHE_NAME).then((cache) => {
                                cache.put(request, responseToCache);
                            });
                        }
                        return networkResponse;
                    })
                    .catch(() => {
                        // Network failed (offline), try cache
                        return caches.match(request);
                    })
            );
        } else {

            // For other Supabase calls (auth, etc.), always use network
            return event.respondWith(fetch(request));
        }
        return;
    }

    // Pages: network first, fall back to cache, then the game page when offline
    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    if (response && response.ok && response.type === 'basic') {
                        const copy = response.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
                    }
                    return response;
                })
                .catch(() =>
                    caches.match(request, { ignoreVary: true }).then((cached) =>
                        cached || caches.match('./play/index.html', { ignoreVary: true })
                    )
                )
        );
        return;
    }

    // Cache-first strategy for static assets. ignoreVary: a precached file must also match the page's
    // own request (a module script sends Origin, and a server may answer with Vary: Origin).
    event.respondWith(
        caches.match(request, { ignoreVary: true })
            .then((response) => {
                // Cache hit - return response
                if (response) {
                    return response;
                }

                // Clone the request
                const fetchRequest = request.clone();

                return fetch(fetchRequest).then((response) => {
                    // Check if valid response
                    if (!response || response.status !== 200 || response.type !== 'basic') {
                        return response;
                    }

                    // SAFETY CHECK: In SPA mode, 404s often return index.html (text/html).
                    // We must NOT cache index.html as a script or css file!
                    const contentType = response.headers.get('content-type');
                    const isHTML = contentType && contentType.includes('text/html');
                    const isAsset = request.url.match(/\.(js|css|png|jpg|jpeg|svg|json)$/i);

                    if (isAsset && isHTML) {
                        console.warn('⚠️ Preventing caching of HTML response for asset:', request.url);
                        return response;
                    }

                    // Clone the response
                    const responseToCache = response.clone();

                    caches.open(CACHE_NAME)
                        .then((cache) => {
                            cache.put(request, responseToCache);
                        });

                    return response;
                }).catch(() => {
                    // Network failed, try to return cached version
                    return caches.match('./play/index.html');
                });
            })
    );
});

// Listen for messages from the client
self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});
// Cache update test - Build 2
