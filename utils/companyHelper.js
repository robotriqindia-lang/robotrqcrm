/**
 * Shared company resolution helper for Employees, Attendance, and Auth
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

module.exports = {
  inferUserCompany,
  matchesCompanyScope
};
