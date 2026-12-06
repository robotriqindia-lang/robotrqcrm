const jwt = require('jsonwebtoken');
const ChatMessage = require('../models/ChatMessage');
const User = require('../models/User');
const { inferUserCompany } = require('./companyHelper');

function normalizeChatCompany(companyInput, req = null) {
  const raw = String(
    companyInput ||
    req?.body?.company ||
    req?.query?.company ||
    req?.headers?.['x-workspace-company'] ||
    ''
  ).trim();
  if (raw === 'Robotriq') return 'Robotriq';
  if (raw === 'Mine Power') return 'Mine Power';
  if (req?.user) {
    const inferred = inferUserCompany(req.user);
    if (inferred === 'Robotriq') return 'Robotriq';
  }
  return 'Mine Power';
}

function isPrabhakaranUser(user) {
  if (!user) return false;
  const email = String(user.email || '').trim().toLowerCase();
  const empId = String(user.empId || '').trim().toUpperCase();
  const fullName = String(user.fullName || user.name || '').trim().toLowerCase();
  const userName = String(user.userName || '').trim().toLowerCase();
  return (
    email === 'ceo.prabhakaran@gmail.com' ||
    email === 'prabhakaran@robotriq.in' ||
    empId === 'PRABHAKARAN' ||
    fullName.includes('prabhakaran') ||
    userName.includes('prabhakaran')
  );
}

/**
 * Resolve actor identity from req.user or Bearer token (never throws)
 */
async function resolveActor(req, fallbackName = 'Sales Team') {
  try {
    if (req?.user) {
      return {
        id: String(req.user._id || req.user.id || 'system'),
        name: req.user.fullName || req.user.name || fallbackName,
        role: req.user.role || 'sales',
        photo: req.user.photo || req.user.profileImage || ''
      };
    }

    const authHeader = req?.headers?.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      if (token && process.env.JWT_SECRET) {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded?.id) {
          const user = await User.findById(decoded.id).select('fullName name role photo profileImage').lean();
          if (user) {
            return {
              id: String(user._id),
              name: user.fullName || user.name || fallbackName,
              role: user.role || decoded.role || 'sales',
              photo: user.photo || user.profileImage || ''
            };
          }
        }
      }
    }
  } catch (e) {
    // Ignore invalid/expired token when resolving display name for non-blocking audit log
  }

  return {
    id: 'system_sales',
    name: req?.body?.createdByName || fallbackName,
    role: 'sales',
    photo: ''
  };
}

/**
 * Post an automated event pill into Unified Team Chat with server timestamp
 */
async function postTeamEvent({
  req = null,
  company = null,
  eventType = 'general_event',
  message,
  eventData = {},
  senderIdOverride = null,
  senderNameOverride = null,
  senderRoleOverride = null,
  messageType = 'event'
}) {
  try {
    if (!message || !String(message).trim()) return null;

    const resolvedCompany = normalizeChatCompany(company, req);
    const actor = req ? await resolveActor(req, resolvedCompany === 'Robotriq' ? 'Robotriq Team' : 'Sales Team') : {
      id: 'system_reminder',
      name: resolvedCompany === 'Robotriq' ? 'Robotriq System' : 'Mine Power System',
      role: 'system',
      photo: ''
    };

    const senderId = senderIdOverride || actor.id;
    const senderName = senderNameOverride || actor.name;
    const senderRole = senderRoleOverride || actor.role;

    const doc = await ChatMessage.create({
      senderId,
      senderName,
      senderRole,
      senderPhoto: actor.photo || '',
      receiverId: 'all',
      receiverName: resolvedCompany === 'Robotriq' ? 'Robotriq Team' : 'Mine Power Team',
      company: resolvedCompany,
      message: String(message).trim(),
      messageType,
      eventType,
      eventData,
      readBy: senderId && !senderId.startsWith('system') ? [senderId] : [],
      createdAt: new Date()
    });

    return doc;
  } catch (err) {
    console.warn('Team chat auto-event notice:', err?.message || err);
    return null;
  }
}

module.exports = {
  resolveActor,
  postTeamEvent,
  normalizeChatCompany,
  isPrabhakaranUser
};
