export function ok<T>(data: T, status = 200): Response {
  return Response.json({ ok: true, data }, { status });
}

export function created<T>(data: T): Response {
  return Response.json({ ok: true, data }, { status: 201 });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

export function err(message: string, status = 400): Response {
  return Response.json({ ok: false, error: message }, { status });
}

export function unauthorized(message = 'Unauthorized'): Response {
  return Response.json({ ok: false, error: message }, { status: 401 });
}

export function forbidden(message = 'Forbidden'): Response {
  return Response.json({ ok: false, error: message }, { status: 403 });
}

export function notFound(message = 'Not found'): Response {
  return Response.json({ ok: false, error: message }, { status: 404 });
}

export function serverError(message = 'Internal server error'): Response {
  return Response.json({ ok: false, error: message }, { status: 500 });
}

export function paginated<T>(
  data: T[],
  total: number,
  page: number,
  limit: number
): Response {
  return Response.json({
    ok: true,
    data,
    pagination: { total, page, limit, pages: Math.ceil(total / limit) },
  });
}
