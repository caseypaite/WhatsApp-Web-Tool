import api from './api';

const withUserTarget = (options = {}) => {
  if (!options?.userId) {
    return {};
  }

  return {
    params: { userId: options.userId }
  };
};

const login = async (email, password) => {
  const response = await api.post('/user/login', { email, password });
  if (response.data.user) {
    localStorage.setItem('user', JSON.stringify(response.data.user));
  }
  return response.data;
};

const loginWithPhoneRequest = async (phone_number) => {
  const response = await api.post('/user/login-phone-request', { phone_number });
  return response.data;
};

const loginWithPhoneVerify = async (phone_number, otp) => {
  const response = await api.post('/user/login-phone-verify', { phone_number, otp });
  if (response.data.user) {
    localStorage.setItem('user', JSON.stringify(response.data.user));
  }
  return response.data;
};

const forgotPasswordRequest = async (email_or_phone) => {
  const response = await api.post('/user/forgot-password-request', { email_or_phone });
  return response.data;
};

const forgotPasswordReset = async (email_or_phone, otp, new_password) => {
  const response = await api.post('/user/forgot-password-reset', { email_or_phone, otp, new_password });
  return response.data;
};

const register = async (userData) => {
  const response = await api.post('/user/register', userData);
  return response.data;
};

const verifyRegistration = async (userId, otp) => {
  const response = await api.post('/user/verify-registration', { userId, otp });
  if (response.data.user) {
    localStorage.setItem('user', JSON.stringify(response.data.user));
  }
  return response.data;
};

const logout = async () => {
  try {
    await api.post('/user/logout');
  } catch (err) {
    console.error('Logout error:', err);
  } finally {
    localStorage.removeItem('token'); // Cleanup legacy tokens
    localStorage.removeItem('user');
  }
};

const getCurrentUser = () => {
  const user = localStorage.getItem('user');
  if (!user) return null;
  try {
    return JSON.parse(user);
  } catch (err) {
    console.error('Error parsing user from localStorage:', err);
    localStorage.removeItem('user');
    return null;
  }
};

const getProfile = async () => {
  const response = await api.get('/user/profile');
  return response.data;
};

const getAllUsers = async (params) => {
  const response = await api.get('/user/all', { params });
  return response.data;
};

const createUser = async (userData) => {
  const response = await api.post('/user/create', userData);
  return response.data;
};

const updateProfile = async (profileData) => {
  const response = await api.put('/user/profile', profileData);
  return response.data;
};

const requestPhoneUpdate = async (phone_number) => {
  const response = await api.post('/user/request-phone-update', { phone_number });
  return response.data;
};

const verifyPhoneUpdate = async (phone_number, otp) => {
  const response = await api.post('/user/confirm-phone-update', { phone_number, otp });
  return response.data;
};

// Group Management
const createGroup = async (groupData) => {
  const response = await api.post('/user/groups/create', groupData);
  return response.data;
};

const deleteGroup = async (groupId, otp) => {
  const response = await api.delete(`/user/groups/${groupId}`, { data: { otp } });
  return response.data;
};

const getAllGroups = async () => {
  const response = await api.get('/user/groups/all');
  return response.data;
};

const getGroupMembers = async (groupId) => {
  const response = await api.get(`/user/groups/members/${groupId}`);
  return response.data;
};

const addGroupMember = async (groupId, userId, role) => {
  const response = await api.post('/user/groups/add-member', { groupId, userId, role });
  return response.data;
};

const removeGroupMember = async (groupId, userId) => {
  const response = await api.post('/user/groups/remove-member', { groupId, userId });
  return response.data;
};

const updateMemberRole = async (groupId, userId, role) => {
  const response = await api.post('/user/groups/update-member-role', { groupId, userId, role });
  return response.data;
};

const sendMessage = async (userId, phoneNumber, message, mediaOptions = null) => {
  const response = await api.post('/user/groups/send-message', { userId, phoneNumber, message, mediaOptions });
  return response.data;
};

const getMessageHistory = async (userId) => {
  const response = await api.get(`/user/groups/message-history/${userId}`);
  return response.data;
};

const getMyGroups = async () => {
  const response = await api.get('/user/my-groups');
  return response.data;
};

const getMyMessages = async () => {
  const response = await api.get('/user/my-messages');
  return response.data;
};

// WhatsApp Integration
const getWhatsappStatus = async (options = {}) => {
  const response = await api.get('/whatsapp/status', withUserTarget(options));
  return response.data;
};

const getWhatsappSessionLogs = async (options = {}) => {
  const response = await api.get('/whatsapp/session/logs', withUserTarget(options));
  return response.data;
};

const startWhatsappSession = async (options = {}) => {
  const body = options?.userId ? { userId: options.userId } : {};
  const response = await api.post('/whatsapp/session/start', body);
  return response.data;
};

const getWhatsappChats = async (options = {}) => {
  const response = await api.get('/whatsapp/chats', withUserTarget(options));
  return response.data;
};

const getWhatsappContacts = async (options = {}) => {
  const response = await api.get('/whatsapp/contacts', withUserTarget(options));
  return response.data;
};

const confirmPasswordChange = async (otp, new_password) => {
  const response = await api.post('/user/confirm-password-change', { otp, new_password });
  return response.data;
};

const verifyPasswordChange = async (new_password, otp) => {
  return confirmPasswordChange(otp, new_password);
};

const requestPasswordChange = async () => {
  const response = await api.post('/user/request-password-change');
  return response.data;
};

const getOwnApiKeys = async () => {
  const response = await api.get('/user/api-keys');
  return response.data;
};

const createOwnApiKey = async (name) => {
  const response = await api.post('/user/api-keys', { name });
  return response.data;
};

const updateOwnApiKey = async (id, data) => {
  const response = await api.put(`/user/api-keys/${id}`, data);
  return response.data;
};

const rotateOwnApiKey = async (id) => {
  const response = await api.post(`/user/api-keys/${id}/rotate`);
  return response.data;
};

const deleteOwnApiKey = async (id) => {
  const response = await api.delete(`/user/api-keys/${id}`);
  return response.data;
};

const logoutWhatsapp = async (options = {}) => {
  const body = options?.userId ? { userId: options.userId } : {};
  const response = await api.post('/whatsapp/logout', body);
  return response.data;
};

const reinitializeWhatsapp = async () => {
  const response = await api.post('/whatsapp/reinitialize');
  return response.data;
};

const requestWaPairingCode = async (phoneNumber, options = {}) => {
  const response = await api.post('/whatsapp/request-pairing-code', {
    phoneNumber,
    ...(options?.userId ? { userId: options.userId } : {})
  });
  return response.data;
};

const sendWhatsappTest = async (number, message) => {
  const response = await api.post('/whatsapp/send-test', { number, message });
  return response.data;
};

const sendWhatsappMessage = async (number, message, mediaUrl = null, mediaType = null) => {
  const response = await api.post('/whatsapp/send-message', { number, message, mediaUrl, mediaType });
  return response.data;
};

const createWaGroup = async (name, participants, options = {}) => {
  const body = { name, participants, ...options };
  const response = await api.post('/whatsapp/groups', body);
  return response.data;
};

const createWaChannel = async (name, description, options = {}) => {
  const body = { name, description, ...options };
  const response = await api.post('/whatsapp/channels', body);
  return response.data;
};

const requestWaDeleteOtp = async (options = {}) => {
  const response = await api.post('/whatsapp/request-delete-otp', options);
  return response.data;
};

const confirmWaDelete = async (id, type, otp, options = {}) => {
  const body = { id, type, otp, ...options };
  const response = await api.post('/whatsapp/confirm-delete', body);
  return response.data;
};

const sendWaBroadcast = async (targets, message, templateId, mediaUrl = null, mediaType = null, options = {}) => {
  const response = await api.post('/whatsapp/broadcast', { targets, message, templateId, mediaUrl, mediaType, ...options });
  return response.data;
};

// Template Management
const getTemplates = async () => {
  const response = await api.get('/templates/all');
  return response.data;
};

const createTemplate = async (data) => {
  const response = await api.post('/templates/create', data);
  return response.data;
};

const updateTemplate = async (id, data) => {
  const response = await api.put(`/templates/${id}`, data);
  return response.data;
};

const deleteTemplate = async (id, otp) => {
  const response = await api.delete(`/templates/${id}`, { data: { otp } });
  return response.data;
};

// Advanced Group Management
const getGroupMetadata = async (groupId, options = {}) => {
  const response = await api.get(`/whatsapp/groups/${groupId}/metadata`, withUserTarget(options));
  return response.data;
};

const promoteAdmin = async (groupId, participantId, options = {}) => {
  const body = { participantId, ...options };
  const response = await api.post(`/whatsapp/groups/${groupId}/promote`, body);
  return response.data;
};

const demoteAdmin = async (groupId, participantId, options = {}) => {
  const body = { participantId, ...options };
  const response = await api.post(`/whatsapp/groups/${groupId}/demote`, body);
  return response.data;
};

const removeParticipant = async (groupId, participantId, options = {}) => {
  const body = { participantId, ...options };
  const response = await api.post(`/whatsapp/groups/${groupId}/remove`, body);
  return response.data;
};

const addParticipant = async (groupId, participantId, options = {}) => {
  const body = { participantId, ...options };
  const response = await api.post(`/whatsapp/groups/${groupId}/add`, body);
  return response.data;
};

const getJoinRequests = async (groupId, options = {}) => {
  const response = await api.get(`/whatsapp/groups/${groupId}/join-requests`, withUserTarget(options));
  return response.data;
};

const approveJoinRequest = async (groupId, participantId, options = {}) => {
  const body = { participantId, ...options };
  const response = await api.post(`/whatsapp/groups/${groupId}/approve`, body);
  return response.data;
};

const rejectJoinRequest = async (groupId, participantId, options = {}) => {
  const body = { participantId, ...options };
  const response = await api.post(`/whatsapp/groups/${groupId}/reject`, body);
  return response.data;
};

const toggleGreetings = async (groupId, enabled, options = {}) => {
  const body = { enabled, ...options };
  const response = await api.post(`/whatsapp/groups/${groupId}/toggle-greetings`, body);
  return response.data;
};

const sendPoll = async (chatId, question, optionsData, allowMultiple, options = {}) => {
  const body = { chatId, question, options: optionsData, allowMultiple, ...options };
  const response = await api.post('/whatsapp/poll', body);
  return response.data;
};

// Advanced Poll Module
const createAdvancedPoll = async (data) => {
  const response = await api.post('/polls/create', data);
  return response.data;
};

const updateAdvancedPoll = async (id, data) => {
  const response = await api.put(`/polls/${id}`, data);
  return response.data;
};

const publishPollResults = async (id, published) => {
  const response = await api.post(`/polls/${id}/publish`, { published });
  return response.data;
};

const getAdvancedPollResults = async (id) => {
  const response = await api.get(`/polls/${id}/results`);
  return response.data;
};

const getPollDetails = async (id) => {
  const response = await api.get(`/polls/${id}`);
  return response.data;
};

const getPublicLatestPolls = async () => {
  const response = await api.get('/polls/public/latest');
  return response.data;
};

const getEligiblePolls = async () => {
  const response = await api.get('/polls/my-eligible');
  return response.data;
};

const getPollResultsAdvanced = async (id) => {
  const response = await api.get(`/polls/${id}/results`);
  return response.data;
};

const requestVoteOtp = async (pollId, phone_number, confirmView = false) => {
  const response = await api.post('/polls/vote/request-otp', { pollId, phone_number, confirmView });
  return response.data;
};

const verifyAndVote = async (data) => {
  const response = await api.post('/polls/vote/verify', data);
  return response.data;
};

const deleteAdvancedPoll = async (id, otp) => {
  const response = await api.delete(`/polls/${id}`, { data: { otp } });
  return response.data;
};

// Auto-Responder Management
const getResponders = async () => {
  const response = await api.get('/responders');
  return response.data;
};

const createResponder = async (data) => {
  const response = await api.post('/responders', data);
  return response.data;
};

const updateResponder = async (id, data) => {
  const response = await api.put(`/responders/${id}`, data);
  return response.data;
};

const deleteResponder = async (id, otp) => {
  const response = await api.delete(`/responders/${id}`, { data: { otp } });
  return response.data;
};

const toggleResponder = async (id) => {
  const response = await api.post(`/responders/${id}/toggle`);
  return response.data;
};

// Scheduled Message Management
const getScheduledMessages = async () => {
  const response = await api.get('/scheduled');
  return response.data;
};

const createScheduledMessage = async (data) => {
  const response = await api.post('/scheduled', data);
  return response.data;
};

const cancelScheduledMessage = async (id) => {
  const response = await api.post(`/scheduled/${id}/cancel`);
  return response.data;
};

const deleteScheduledMessage = async (id, otp) => {
  const response = await api.delete(`/scheduled/${id}`, { data: { otp } });
  return response.data;
};

// Audit & Polls
const getAuditLogs = async (params) => {
  const response = await api.get('/audit/messages', { params });
  return response.data;
};

const clearAuditHistory = async (otp) => {
  const response = await api.delete('/audit/messages', { data: { otp } });
  return response.data;
};

const getPollResults = async () => {
  const response = await api.get('/polls');
  return response.data;
};

const uploadFile = async (file) => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await api.post('/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });
  return response.data;
};

// CMS Integration
const getLandingPage = async () => {
  const response = await api.get('/cms/landing');
  return response.data;
};

const updateLandingPage = async (data) => {
  const response = await api.put('/cms/landing', data);
  return response.data;
};

export default {
  login,
  loginWithPhoneRequest,
  loginWithPhoneVerify,
  forgotPasswordRequest,
  forgotPasswordReset,
  register,
  verifyRegistration,
  logout,
  getCurrentUser,
  getProfile,
  updateProfile,
  requestPhoneUpdate,
  verifyPhoneUpdate,
  getAllUsers,
  createUser,
  createGroup,
  deleteGroup,
  getAllGroups,
  getGroupMembers,
  addGroupMember,
  removeGroupMember,
  updateMemberRole,
  sendMessage,
  getMessageHistory,
  getMyGroups,
  getMyMessages,
  getWhatsappStatus,
  getWhatsappSessionLogs,
  startWhatsappSession,
  getWhatsappChats,
  getWhatsappContacts,
  logoutWhatsapp,
  reinitializeWhatsapp,
  requestWaPairingCode,
  sendWhatsappTest,
  sendWhatsappMessage,
  getLandingPage,
  updateLandingPage,
  requestPasswordChange,
  confirmPasswordChange,
  verifyPasswordChange,
  getOwnApiKeys,
  createOwnApiKey,
  updateOwnApiKey,
  rotateOwnApiKey,
  deleteOwnApiKey,
  createWaGroup,
  createWaChannel,
  requestWaDeleteOtp,
  confirmWaDelete,
  sendWaBroadcast,
  getTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  uploadFile,
  getGroupMetadata,
  promoteAdmin,
  demoteAdmin,
  removeParticipant,
  addParticipant,
  getJoinRequests,
  approveJoinRequest,
  rejectJoinRequest,
  toggleGreetings,
  sendPoll,
  createAdvancedPoll,
  updateAdvancedPoll,
  getPollDetails,
  getPublicLatestPolls,
  getEligiblePolls,
  getPollResultsAdvanced,
  requestVoteOtp,
  verifyAndVote,
  deleteAdvancedPoll,
  getResponders,
  createResponder,
  updateResponder,
  deleteResponder,
  toggleResponder,
  getScheduledMessages,
  createScheduledMessage,
  cancelScheduledMessage,
  deleteScheduledMessage,
  getAuditLogs,
  clearAuditHistory,
  getPollResults,
  publishPollResults,
  getAdvancedPollResults
};
