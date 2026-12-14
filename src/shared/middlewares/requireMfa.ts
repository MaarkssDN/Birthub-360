// src/shared/middlewares/requireMfa.ts
//
// Enforcement faseado de MFA (lote A1): com AUTH_MFA_ENFORCEMENT=off (default)
// é no-op sem tocar o banco. Em grace, papel privilegiado sem MFA recebe o
// header X-MFA-Enrollment: required-soon. Em required, ADMIN/GESTOR sem MFA
// recebe 403 MFA_REQUIRED nas rotas onde este middleware está montado —
// enrollment continua possível via /api/auth/two-factor/enable.

import type { NextFunction, Request, Response } from 'express';
import { currentMfaEnforcement, mfaDecision } from '../../lib/auth/mfa-policy.js';
import { prisma } from '../../lib/prisma.js';
import type { AuthRequest } from './authenticateToken.js';

export async function requireMfaEnrollment(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const enforcement = currentMfaEnforcement();
  if (enforcement === 'off') {
    next();
    return;
  }
  const authUser = (req as AuthRequest).user;
  if (!authUser?.id) {
    next();
    return;
  }
  const user = await prisma.user.findUnique({
    where: { id: authUser.id },
    select: { role: true, twoFactorEnabled: true },
  });
  if (!user) {
    next();
    return;
  }
  const decision = mfaDecision(
    { role: user.role, twoFactorEnabled: user.twoFactorEnabled },
    enforcement,
  );
  if (decision === 'block') {
    res.status(403).json({
      success: false,
      error: 'MFA obrigatório para o seu papel. Ative a verificação em duas etapas.',
      code: 'MFA_REQUIRED',
    });
    return;
  }
  if (decision === 'warn') {
    res.setHeader('X-MFA-Enrollment', 'required-soon');
  }
  next();
}
