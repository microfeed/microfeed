/**
 * Response helpers shared by the Worker cache policy and the baseline security
 * headers, both of which rebuild a response after deciding its header set.
 */

/**
 * Copy a response with a new header set while preserving its body, status, and
 * status text. A `101 Switching Protocols` response is returned untouched: the
 * runtime has already upgraded the connection, so replacing the response would
 * drop the socket.
 */
export function replaceResponseHeaders(
  response: Response,
  headers: Headers,
): Response {
  if (response.status === 101) return response;
  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
}
