// Pont entre une application hébergée (ou un fichier HTML) et le carnet de bord.
// À copier dans l'application : <script src="carnet-bridge.js"></script>  (ou import './carnet-bridge.js').
// Définit window.Carnet. Hors du carnet (application ouverte seule), les appels échouent au bout de 1,5 s :
// tester Carnet.embedded pour garder un mode autonome.
(function () {
  if (window.Carnet) return;
  var counter = 0;
  var pending = {};
  var embedded = window.parent !== window;
  function call(method, params) {
    return new Promise(function (resolve, reject) {
      if (!embedded) { reject(new Error('Application ouverte hors du carnet.')); return; }
      var id = ++counter;
      var timer = setTimeout(function () { delete pending[id]; reject(new Error('Le carnet ne répond pas.')); }, 15000);
      pending[id] = {resolve: resolve, reject: reject, timer: timer};
      parent.postMessage({carnetApp: 1, id: id, method: method, params: params}, '*');
    });
  }
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (event.source !== parent || !data || !data.carnetReply) return;
    var waiting = pending[data.id];
    if (!waiting) return;
    clearTimeout(waiting.timer);
    delete pending[data.id];
    if (data.error) waiting.reject(new Error(data.error)); else waiting.resolve(data.result);
  });
  window.Carnet = {
    embedded: embedded,
    context: function () { return call('context'); },
    saveSession: function (session) { return call('saveSession', session); },
    storage: {get: function () { return call('storageGet'); }, set: function (value) { return call('storageSet', value); }},
    toast: function (message) { return call('toast', String(message)); },
    close: function () { return call('close'); }
  };
})();
