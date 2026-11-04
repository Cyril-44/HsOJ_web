
export async function onRequest({ request, env }) {
  return env.API_WORKER.fetch(request);
}
