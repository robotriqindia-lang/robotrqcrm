/**
 * Shared company resolution & strict workspace query filtering helper
 * Keeps every collection (except shared Items) cleanly partitioned per company.
 */
const inferUserCompany = (user) => {
  if (!user) return 'Robotriq';
  if (user.company === 'Mine Power' || user.company === 'Robotriq' || user.company === 'Both') {
    return user.company;
  }
  const empId = String(user.empId || '').trim().toUpperCase();
  const email = String(user.email || '').trim().toLowerCase();
  if (empId.startsWith('MP') || email.includes('minepower')) return 'Mine Power';
  if (empId.startsWith('RQ') || email.includes('robotriq')) return 'Robotriq';
  if (user.role === 'sales') return 'Mine Power';
  return 'Robotriq';
};

const matchesCompanyScope = (record, scope) => {
  if (!scope || scope === 'All' || scope === 'all') return true;
  const resolved = inferUserCompany(record);
  return resolved === scope || resolved === 'Both';
};

const normalizeCompanyName = (val) => {
  const s = String(val || '').trim();
  if (s === 'Mine Power' || s === 'Robotriq') return s;
  return '';
};

const resolveRequestCompany = (req, fallback = '') => {
  const explicit = normalizeCompanyName(
    req?.query?.company ||
    req?.body?.company ||
    req?.headers?.['x-workspace-company']
  );
  if (explicit) return explicit;
  if (req?.user) {
    const inferred = inferUserCompany(req.user);
    if (inferred === 'Mine Power' || inferred === 'Robotriq') return inferred;
  }
  return normalizeCompanyName(fallback);
};

const buildCompanyQuery = (req, fallback = '') => {
  const company = resolveRequestCompany(req, fallback);
  if (!company) return {};
  return { company };
};

module.exports = {
  inferUserCompany,
  matchesCompanyScope,
  normalizeCompanyName,
  resolveRequestCompany,
  buildCompanyQuery
};
