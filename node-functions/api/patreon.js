// Offline stub for the original dogeminer2.com Patreon backend.
export async function onRequest() {
  return new Response(JSON.stringify({ error: 'patreon_unavailable_offline' }), { headers: { 'Content-Type': 'application/json' } });
}
