/**
 * Email address of the platform administrator.
 *
 * Supplied by the environment. The fallback is the platform owner's address and exists only
 * so that a missing variable does not silently introduce a different administrator identity;
 * the seed script itself refuses to run without an explicit value.
 */
export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'vishnu@ideafirst.in').trim().toLowerCase();
