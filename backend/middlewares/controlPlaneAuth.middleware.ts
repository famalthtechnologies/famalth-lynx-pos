import { Request, Response, NextFunction } from 'express';
import { verify } from '../utils/jwt.util';

export interface ControlPlaneStaffJwtPayload {
  staff_id: string;
  username: string;
  email: string;
  role: 'SUPER_ADMIN' | 'RESELLER_ADMIN' | 'DEVELOPER' | 'SUPPORT_AGENT' | 'RM';
  reseller_id: string | null;
  permissions: string[];
  is_control_plane: boolean;
}

export const partnerWorkspacePermission = 'partner:workspace';

function isPartnerWorkspaceRequest(req: Request): boolean {
  const path = req.originalUrl.split('?')[0].replace(/\/$/, '');
  const base = '/api/v1/control-plane';
  if (req.method === 'GET') {
    return /^\/api\/v1\/control-plane\/tenants\/[a-f0-9-]{36}\/renewals(?:\/invoices\/[a-f0-9-]{36}\/pdf)?$/i.test(path) ||
      /^\/api\/v1\/control-plane\/partner-onboarding\/profile-documents\/[a-f0-9-]{36}$/i.test(path) ||
      /^\/api\/v1\/control-plane\/partner-onboarding\/payout-profile\/[a-f0-9-]{36}$/i.test(path) || [
      '/auth/me', '/partner-onboarding/clients', '/partner-onboarding/analytics', '/partner-onboarding/payout-profile',
      '/partner-onboarding/profile-documents', '/partner-claims', '/partner-claims/directory', '/partner-claims/referral-code',
    ].some(route => path === base + route);
  }
  if (req.method === 'DELETE') {
    return /^\/api\/v1\/control-plane\/partner-onboarding\/profile-documents\/[a-f0-9-]{36}$/i.test(path);
  }
  return req.method === 'POST' && (/^\/api\/v1\/control-plane\/partner-onboarding\/clients\/[a-f0-9-]{36}\/extend-license$/i.test(path) || path === base + '/partner-onboarding/payout-profile' || path === base + '/partner-onboarding/profile-upgrade' || path === base + '/partner-onboarding/profile-documents' || path === base + '/partner-onboarding/commission-requests' || path === base + '/partner-claims' || path === base + '/auth/change-password' || path === base + '/partner-claims/client-invites' ||
    /^\/api\/v1\/control-plane\/partner-claims\/[a-f0-9-]{36}\/(email-consent|proof)$/i.test(path));
}

declare global {
  namespace Express {
    interface Request {
      masterStaff?: ControlPlaneStaffJwtPayload;
    }
  }
}

/**
 * Control Plane Staff Authentication Middleware
 * Strictly enforces that callers possess a valid Control Plane Staff JWT.
 * Normal merchant POS cashier/admin tokens are completely rejected.
 */
export const requireControlPlaneAuth = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<any> => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error_code: 'CONTROL_PLANE_UNAUTHORIZED',
        message: 'Access denied: Master Control Plane credentials required. Client tokens not accepted.',
      });
    }

    const token = authHeader.split(' ')[1];
    let decoded: any;

    try {
      decoded = verify(token);
    } catch (err: any) {
      return res.status(401).json({
        success: false,
        error_code: 'INVALID_TOKEN',
        message: 'Invalid or expired control plane session token.',
      });
    }

    if (!decoded || !decoded.is_control_plane || !decoded.staff_id) {
      return res.status(403).json({
        success: false,
        error_code: 'FORBIDDEN_CLIENT_TOKEN',
        message: 'Access forbidden: Regular merchant tokens cannot access the Developer & Reseller Control Plane.',
      });
    }

    if (Array.isArray(decoded.permissions) && decoded.permissions.includes(partnerWorkspacePermission) &&
        !isPartnerWorkspaceRequest(req)) {
      return res.status(403).json({ success: false, message: 'This action is outside the partner workspace.' });
    }

    req.masterStaff = decoded;
    return next();
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: 'Internal control plane authorization failure.',
      error: error.message,
    });
  }
};

/**
 * Require specific role or super admin
 */
export const requireStaffRole = (allowedRoles: string[]) => {
  return (req: Request, res: Response, next: NextFunction): any => {
    if (!req.masterStaff) {
      return res.status(401).json({ success: false, message: 'Unauthorized staff request.' });
    }

    const staffRole = String(req.masterStaff.role || '').toUpperCase();
    const staffUser = String(req.masterStaff.username || '').toLowerCase();
    const isRoot = ['SUPER_ADMIN', 'OWNER', 'ENTERPRISE_ADMIN'].includes(staffRole) || staffUser === 'owner' || staffUser === 'admin';
    if (isRoot) {
      return next();
    }

    if (allowedRoles.map(r => r.toUpperCase()).includes(staffRole)) {
      return next();
    }

    return res.status(403).json({
      success: false,
      message: `Permission denied: Action requires one of roles [${allowedRoles.join(', ')}]`,
    });
  };
};

export default {
  requireControlPlaneAuth,
  requireStaffRole,
};
