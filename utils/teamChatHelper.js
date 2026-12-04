const jwt = require('jsonwebtoken');
const ChatMessage = require('../models/ChatMessage');
const User = require('../models/User');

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

    const actor = req ? await resolveActor(req) : {
      id: 'system_reminder',
      name: 'Mine Power System',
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
      receiverName: 'Mine Power Team',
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
  postTeamEvent
};
