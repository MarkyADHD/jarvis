// Runs on his phone when Jarvis buzzes it, page open or not (see src/main/push.js). Tapping opens the HUD.
addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('push', e => {
  let m = {}; try { m = e.data.json(); } catch {}
  e.waitUntil(registration.showNotification(m.title || 'Jarvis', { body: m.body || 'Jarvis wants you.', icon: 'icon-192.png', badge: 'icon-192.png' }));
});
addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(([c]) => c ? c.focus().then(w => w.navigate('/')).catch(() => clients.openWindow('/')) : clients.openWindow('/')));   // loaded afresh, so what he said is in the chat
});
