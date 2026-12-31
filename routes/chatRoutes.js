const express = require('express');
const router = express.Router();
const ChatMessage = require('../models/ChatMessage');
const Notification = require('../models/Notification');
const { protect } = require('../middleware/authMiddleware');
const { normalizeChatCompany, isPrabhakaranUser } = require('../utils/teamChatHelper');

const buildCompanyFilter = (companyParam, req = null) => {
  const company = normalizeChatCompany(companyParam, req);
  if (company === 'Robotriq') {
    return { company: 'Robotriq' };
  }
  return { company: 'Mine Power' };
};

// 1. Get all messages & events for the company-scoped Team Group Chat
router.get('/messages', protect, async (req, res) => {
  try {
    const companyFilter = buildCompanyFilter(req.query.company, req);
    const messages = await ChatMessage.find(companyFilter)
      .sort({ createdAt: 1 })
      .limit(300)
      .lean();

    const sanitized = messages.map((msg) => {
      if (msg.eventType === 'bom_created' || msg.eventType === 'quotation_created' || msg.eventType === 'quotation_sent' || msg.eventType === 'receipt_created') {
        let cleanMsg = String(msg.message || '')
          .replace(/\s*\((Sale|Net|Amount|Amt|Fees|Paid|Balance):\s*₹?[^)]*\)/gi, '')
          .replace(/\s*•?\s*(Amt|Amount|Adv|Advance|TotalFees|PrevPaid|Balance|Net|Fees):\s*₹?[\d,]+(?:\.\d+)?/gi, '')
          .replace(/\s*₹[\d,]+(?:\.\d+)?/g, '')
          .replace(/\s*\|\s*$/g, '')
          .trim();
        const cleanData = msg.eventData ? { ...msg.eventData } : {};
        delete cleanData.totalSaleAmount;
        delete cleanData.netAmount;
        delete cleanData.amount;
        delete cleanData.paidAmount;
        delete cleanData.billAmount;
        delete cleanData.totalFees;
        delete cleanData.balanceAmount;
        delete cleanData.dealValue;
        return { ...msg, message: cleanMsg, eventData: cleanData };
      }
      if (msg.messageType === 'event') {
        const cleanMsg = String(msg.message || '')
          .replace(/,?\s*\b(Amt|Amount|Adv|Advance|Bal|Balance|Bank|TotalFees|PrevPaid|Net|Fees):\s*[^,|•)]+/gi, '')
          .replace(/\s*₹[\d,]+(?:\.\d+)?/g, '')
          .replace(/,\s*(?=[|•)]|$)/g, '')
          .replace(/\s{2,}/g, ' ')
          .replace(/\s*\|\s*$/g, '')
          .trim();
        const cleanData = msg.eventData ? { ...msg.eventData } : {};
        delete cleanData.totalSaleAmount;
        delete cleanData.netAmount;
        delete cleanData.amount;
        delete cleanData.paidAmount;
        delete cleanData.billAmount;
        delete cleanData.totalFees;
        delete cleanData.balanceAmount;
        delete cleanData.dealValue;
        delete cleanData.bankName;
        return { ...msg, message: cleanMsg, eventData: cleanData };
      }
      return msg;
    });

    res.status(200).json({ success: true, data: sanitized });
  } catch (error) {
    console.error('Error fetching chat messages:', error);
    res.status(500).json({ success: false, message: 'Failed to load messages' });
  }
});

// 2. Send a new group chat message
router.post('/send', protect, async (req, res) => {
  try {
    const { 
      message, 
      messageType = 'message', 
      eventType = '', 
      eventData = {},
      receiverId = 'all', 
      receiverName,
      company
    } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ success: false, message: 'Message content is required' });
    }

    const resolvedCompany = normalizeChatCompany(company || req.query.company, req);
    const resolvedReceiverName = receiverName || (resolvedCompany === 'Robotriq' ? 'Robotriq Team' : 'Mine Power Team');

    const senderIdStr = String(req.user._id || req.user.id || 'system');
    const senderName = req.user.fullName || req.user.name || 'Employee';
    const senderRole = req.user.role || 'employee';
    const senderPhoto = req.user.photo || req.user.profileImage || '';

    const newMsg = await ChatMessage.create({
      senderId: senderIdStr,
      senderName,
      senderRole,
      senderPhoto,
      receiverId,
      receiverName: resolvedReceiverName,
      company: resolvedCompany,
      message: message.trim(),
      messageType,
      eventType,
      eventData,
      readBy: [senderIdStr]
    });

    res.status(201).json({ success: true, data: newMsg });
  } catch (error) {
    console.error('Error sending chat message:', error);
    res.status(500).json({ success: false, message: 'Failed to send message' });
  }
});

// 3. Log an employee activity event into the team feed
router.post('/event', protect, async (req, res) => {
  try {
    const { 
      eventType, 
      message, 
      eventData = {},
      company
    } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ success: false, message: 'Event message is required' });
    }

    const resolvedCompany = normalizeChatCompany(company || req.query.company, req);
    const senderIdStr = String(req.user._id || req.user.id || 'system');
    const senderName = req.user.fullName || req.user.name || 'Employee';
    const senderRole = req.user.role || 'employee';
    const senderPhoto = req.user.photo || req.user.profileImage || '';

    const newEvent = await ChatMessage.create({
      senderId: senderIdStr,
      senderName,
      senderRole,
      senderPhoto,
      receiverId: 'all',
      receiverName: resolvedCompany === 'Robotriq' ? 'Robotriq Team' : 'Mine Power Team',
      company: resolvedCompany,
      message: message.trim(),
      messageType: 'event',
      eventType: eventType || 'general_event',
      eventData,
      readBy: [senderIdStr]
    });

    res.status(201).json({ success: true, data: newEvent });
  } catch (error) {
    console.error('Error logging team event:', error);
    res.status(500).json({ success: false, message: 'Failed to log event' });
  }
});

// 4. Mark messages as read for current user
router.put('/mark-read', protect, async (req, res) => {
  try {
    const userIdStr = String(req.user._id || req.user.id);
    const companyFilter = buildCompanyFilter(req.query.company || req.body?.company, req);
    await ChatMessage.updateMany(
      {
        ...companyFilter,
        readBy: { $ne: userIdStr }
      },
      {
        $addToSet: { readBy: userIdStr }
      }
    );
    res.status(200).json({ success: true, message: 'Messages marked as read' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error marking messages as read' });
  }
});

// 5. Get unread messages count and latest message for current user
router.get('/unread', protect, async (req, res) => {
  try {
    const userIdStr = String(req.user._id || req.user.id);
    const companyFilter = buildCompanyFilter(req.query.company, req);
    const unreadMessages = await ChatMessage.find({
      ...companyFilter,
      senderId: { $ne: userIdStr },
      readBy: { $ne: userIdStr }
    }).sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: unreadMessages.length,
      latestMessage: unreadMessages[0] || null
    });
  } catch (error) {
    res.status(500).json({ success: false, count: 0 });
  }
});

// 6. Delete a chat message/event (ONLY Prabhakaran ID permitted)
router.delete('/message/:id', protect, async (req, res) => {
  try {
    if (!isPrabhakaranUser(req.user)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Only Prabhakaran can delete chat messages'
      });
    }

    const deleted = await ChatMessage.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Message not found' });
    }

    res.status(200).json({ success: true, message: 'Message deleted', deletedId: req.params.id });
  } catch (error) {
    console.error('Error deleting chat message:', error);
    res.status(500).json({ success: false, message: 'Failed to delete message' });
  }
});

module.exports = router;
