import type { FastifyRequest } from 'fastify';

/**
 * Reads the route parameters with a concrete type.
 *
 * Fastify types `request.params` loosely; this keeps the cast in one place.
 */
export function routeParams<T extends Record<string, string>>(request: FastifyRequest): T {
  return (request.params ?? {}) as T;
}

/** Reads the query string with a concrete type. */
export function routeQuery<T extends Record<string, unknown>>(request: FastifyRequest): T {
  return (request.query ?? {}) as T;
}
