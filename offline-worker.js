const VERSION =
  "df-ccf-90";


const FILES = [

  "/",

  "/index.html",

  "/app.css",

  "/modern-ui.css?v=17",

  "/app.js?v=21",

  "/qr-validation.js?v=6",

  "/storage-safety.js",

  "/evaluation-ccf.js",

  "/archive-ui.js",

  "/exam500-ui.js?v=20",

  "/grid-table-ui.js?v=1",

  "/laserrun-ui.js?v=9",

  "/custom-bareme-ui.js?v=5",

  "/training-qr-ui.js?v=14",

  "/training-edit-ui.js?v=2",

  "/hold-delete-ui.js",

  "/ccf-results-ui.js",

  "/group-sessions-ui.js?v=14",

  "/spaces-ui.js",

  "/help-ui.js",

  "/floating-scanner-ui.js?v=1",

  "/workspace-ui.js?v=17",

  "/carnet-bridge.js?v=1",

  "/carnet-link.js?v=1",

  "/scanner-ios.js?v=2",

  "/groups.js",

  "/group-presets.js",

  "/qr-ui.js",

  "/jsQR.js",

  "/manifest.webmanifest"

];


/* =========================================
   INSTALLATION
========================================= */

self.addEventListener(
  "install",
  event => {

    event.waitUntil(

      caches
        .open(VERSION)

        .then(
          cache =>
            cache.addAll(
              FILES
            )
        )

        .then(
          () =>
            self.skipWaiting()
        )

    );

  }
);


/* =========================================
   ACTIVATION
========================================= */

self.addEventListener(
  "activate",
  event => {

    event.waitUntil(

      caches
        .keys()

        .then(
          keys =>
            Promise.all(

              keys

                .filter(
                  key =>
                    key !== VERSION
                )

                .map(
                  key =>
                    caches.delete(
                      key
                    )
                )

            )
        )

        .then(
          () =>
            self.clients.claim()
        )

    );

  }
);


/* =========================================
   RECHERCHE DANS LE CACHE
========================================= */

async function findCached(
  request
) {

  return caches.match(
    request,
    {
      ignoreSearch: true
    }
  );

}


/* =========================================
   MISE EN CACHE
========================================= */

async function cacheResponse(
  request,
  response
) {

  if (
    !response ||
    !response.ok
  ) {
    return;
  }


  const cache =
    await caches.open(
      VERSION
    );


  const url =
    new URL(
      request.url
    );


  const cleanRequest =
    new Request(
      url.origin +
      url.pathname,
      {
        method:
          "GET"
      }
    );


  await cache.put(
    cleanRequest,
    response.clone()
  );

}


/* =========================================
   FETCH
========================================= */

self.addEventListener(
  "fetch",
  event => {

    const request =
      event.request;


    if (
      request.method !==
      "GET"
    ) {
      return;
    }


    const url =
      new URL(
        request.url
      );


    const sameOrigin =
      url.origin ===
      self.location.origin;


    const networkFirst =
      sameOrigin &&
      (
        request.mode ===
          "navigate" ||

        request.destination ===
          "script" ||

        request.destination ===
          "style" ||

        request.destination ===
          "document"
      );


    if (
      networkFirst
    ) {

      event.respondWith(

        fetch(
          request,
          {
            cache:
              "no-store"
          }
        )

          .then(
            async response => {

              await cacheResponse(
                request,
                response
              );

              return response;

            }
          )

          .catch(
            async () => {

              const cached =
                await findCached(
                  request
                );


              if (
                cached
              ) {
                return cached;
              }


              if (
                request.mode ===
                "navigate"
              ) {

                const fallback =
                  await caches.match(
                    "/index.html"
                  );


                if (
                  fallback
                ) {
                  return fallback;
                }

              }


              return new Response(
                "Application indisponible hors connexion.",
                {
                  status:
                    503,

                  statusText:
                    "Offline",

                  headers: {
                    "Content-Type":
                      "text/plain; charset=utf-8"
                  }
                }
              );

            }
          )

      );


      return;
    }


    event.respondWith(

      findCached(
        request
      )

        .then(
          cached => {

            if (
              cached
            ) {
              return cached;
            }


            return fetch(
              request
            )

              .then(
                async response => {

                  if (
                    sameOrigin
                  ) {

                    await cacheResponse(
                      request,
                      response
                    );

                  }


                  return response;

                }
              )

              .catch(
                () =>
                  new Response(
                    "",
                    {
                      status:
                        503,

                      statusText:
                        "Offline"
                    }
                  )
              );

          }
        )

    );

  }
);

