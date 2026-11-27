import type { FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../db/prisma.js';

/** The identity attached to a workspace request. */
export interface AuthenticatedUser {
  id: string;
  email: string;
  role: string;
}

/**
 * Default local workspace identity used when authentication is disabled.
 *
 * All resources still reference a `User` row in the database so the existing
 * relational schema remains intact without requiring login or signup.
 */
export const DEFAULT_WORKSPACE_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'workspace@omr.local',
  displayName: 'OMR Workspace',
  role: 'user',
} as const;

declare module 'fastify' {
  interface FastifyRequest {
    /** Present once `authenticate` has run. */
    authUser?: AuthenticatedUser;
  }
  interface FastifyInstance {
    /** Populates `request.authUser` with the default workspace identity. */
    authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void>;
  }
}

let inFlightEnsure: Promise<AuthenticatedUser> | null = null;

/**
 * Ensures the default workspace user exists in the database and returns it.
 *
 * Concurrent cold-start requests share the same in-flight lookup/create call
 * and fall back safely if another process created the row first.
 */
export async function ensureDefaultWorkspaceUser(): Promise<AuthenticatedUser> {
  if (inFlightEnsure) return inFlightEnsure;

  inFlightEnsure = (async () => {
    const existing = await prisma.user.findUnique({
      where: { id: DEFAULT_WORKSPACE_USER.id },
      select: { id: true, email: true, role: true },
    });

    if (existing) return existing;

    try {
      return await prisma.user.create({
        data: {
          id: DEFAULT_WORKSPACE_USER.id,
          email: DEFAULT_WORKSPACE_USER.email,
          displayName: DEFAULT_WORKSPACE_USER.displayName,
          passwordHash: '!no-login',
          role: DEFAULT_WORKSPACE_USER.role,
          settings: { create: {} },
        },
        select: { id: true, email: true, role: true },
      });
    } catch {
      const byId = await prisma.user.findUnique({
        where: { id: DEFAULT_WORKSPACE_USER.id },
        select: { id: true, email: true, role: true },
      });
      if (byId) return byId;

      return prisma.user.findUniqueOrThrow({
        where: { email: DEFAULT_WORKSPACE_USER.email },
        select: { id: true, email: true, role: true },
      });
    }
  })().finally(() => {
    inFlightEnsure = null;
  });

  return inFlightEnsure;
}
