import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import authService from '../services/auth.service';
import formService from '../services/form.service';
import api from '../services/api';
import axios from 'axios';
import QRCode from 'qrcode';
import { 
  User, Mail, Phone, Shield, Clock, AlertCircle, Edit2, 
  CheckCircle, Send, X, Terminal, ChevronDown, ChevronUp, 
  Lock, Key, MapPin, Globe, Home, Users, MessageSquare, 
  History, Settings, LogOut, Menu, Zap, Fingerprint, Activity, BarChart2, Link, Trash2, RefreshCw, ShieldCheck,
  Plus, MoreVertical, FileText, ClipboardList
} from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from 'recharts';
import APIEndpointEntry from '../components/Admin/APIEndpointEntry';
import APIEndpointModal from '../components/Admin/APIEndpointModal';
import { userApiReference } from '../constants/userApiReference';

const Modal = ({ isOpen, onClose, title, subtitle, children, maxWidth = 'max-w-2xl', error, successMessage }) => {
  if (!isOpen) return null;
  return (
    <div 
      className="fixed inset-0 bg-black/40 z-[100] flex items-center justify-center p-4 overflow-y-auto backdrop-blur-sm"
      onClick={onClose}
    >
      <div 
        className={`bg-white w-full ${maxWidth} shadow-xl my-8 border border-[#dcdcde] animate-in zoom-in-95 duration-200 relative`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-2 border-b border-[#dcdcde] bg-[#f6f7f7]">
          <h2 className="text-sm font-semibold text-[#1d2327]">{title}</h2>
          <button 
            onClick={onClose}
            className="p-1 text-[#646970] hover:text-[#d63638] transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <div className="p-6">
          {subtitle && <p className="text-xs text-[#646970] mb-4 italic">{subtitle}</p>}

          {error && (
            <div className="mb-4 p-3 bg-[#fcf0f1] text-[#d63638] border-l-4 border-[#d63638] text-sm font-medium">
              {error}
            </div>
          )}

          {successMessage && (
            <div className="mb-4 p-3 bg-[#edfaef] text-[#00a32a] border-l-4 border-[#00a32a] text-sm font-medium">
              {successMessage}
            </div>
          )}

          {children}
        </div>
      </div>
    </div>
  );
};

const UserDashboard = () => {
  const navigate = useNavigate();
  const { user, logout, siteName, publicConfig } = useAuth();
  const [activeTab, setActiveTab] = useState('profile');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [appVersion, setAppVersion] = useState('1.6.0');
  const [profile, setProfile] = useState(null);
  const [myGroups, setMyGroups] = useState([]);
  const [myMessages, setMyMessages] = useState([]);
  const [sessionLogs, setSessionLogs] = useState([]);
  const [ownApiKeys, setOwnApiKeys] = useState([]);
  const [newApiKeyName, setNewApiKeyName] = useState('');
  const [waStatus, setWaStatus] = useState({ status: 'DISCONNECTED', ready: false, qr: null, pairingCode: null, me: null });
  const [waQrImage, setWaQrImage] = useState('');
  const [activeEndpoint, setActiveEndpoint] = useState(null);
  const [apiTestLoading, setApiTestLoading] = useState(false);
  const [apiTestResult, setApiTestResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [flash, setFlash] = useState(null);

  // WhatsApp Management States
  const [waChats, setWaChats] = useState([]);
  const [waContacts, setWaContacts] = useState([]);
  const [waActionLoading, setWaActionLoading] = useState(false);
  const [showPairingForm, setShowPairingForm] = useState(false);
  const [pairingPhone, setPairingPhone] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [showWaEntityForm, setShowWaEntityForm] = useState(false);
  const [waEntityType, setWaEntityType] = useState('group'); // 'group' or 'channel'
  const [newEntity, setNewEntity] = useState({ name: '', participants: '', description: '' });
  const [managingGroup, setManagingGroup] = useState(null);
  const [showGroupManage, setShowGroupManage] = useState(false);
  const [joinRequests, setJoinRequests] = useState([]);
  const [showPollModal, setShowPollModal] = useState(false);
  const [showDirectMessage, setShowDirectMessage] = useState(false);
  const [directMessageTarget, setDirectMessageTarget] = useState(null);
  const [directMessageText, setDirectMessageText] = useState('');
  const [directMessageMedia, setDirectMessageMedia] = useState({ url: '', type: 'image' });
  const [deleteContext, setDeleteContext] = useState({ id: null, name: '', entityType: '', otp: '' });
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  // Contact Forms States
  const [forms, setForms] = useState([]);
  const [showCreateFormModal, setShowCreateFormModal] = useState(false);
  const [showSubmissionsModal, setShowSubmissionsModal] = useState(false);
  const [showEmbedModal, setShowEmbedModal] = useState(false);
  const [selectedForm, setSelectedForm] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [newForm, setNewForm] = useState({
    title: '',
    description: '',
    target_phone: '',
    otp_enabled: true,
    fields: [
      { label: 'Name', name: 'name', type: 'text', required: true },
      { label: 'Email', name: 'email', type: 'email', required: true },
      { label: 'Message', name: 'message', type: 'textarea', required: true }
    ]
  });

  const showFlash = (message, type = 'success') => {
    setFlash({ message, type });
    setTimeout(() => setFlash(null), 5000);
  };

  const getUserWhatsappTarget = () => {
    const currentUser = profile || user;
    if (currentUser?.roles?.includes('Admin') && currentUser?.id) {
      return { userId: currentUser.id };
    }
    return {};
  };

  const isAdminUser = Boolean(profile?.roles?.includes('Admin') || profile?.roles?.includes('SuperAdmin') || user?.roles?.includes('Admin') || user?.roles?.includes('SuperAdmin'));
  const canCreateCommunityPolls = isAdminUser || (Boolean(profile?.can_create_polls) && myGroups.some(group => group.my_role === 'ADMIN'));

  const fetchOwnApiKeys = async () => {
    try {
      const keys = await authService.getOwnApiKeys();
      setOwnApiKeys(keys || []);
    } catch (err) {
      setOwnApiKeys([]);
      showFlash(err.response?.data?.error || 'Failed to load your API keys.', 'error');
    }
  };

  const fetchSessionLogs = async () => {
    try {
      const logs = await authService.getWhatsappSessionLogs(getUserWhatsappTarget());
      setSessionLogs(logs || []);
    } catch (err) {
      setSessionLogs([]);
      showFlash(err.response?.data?.error || 'Failed to load your WhatsApp session logs.', 'error');
    }
  };

  const fetchMyMessageLogs = async () => {
    try {
      const messagesData = await authService.getMyMessages();
      setMyMessages(messagesData || []);
    } catch (err) {
      setMyMessages([]);
      showFlash(err.response?.data?.error || 'Failed to load your transmitted message logs.', 'error');
    }
  };

  const fetchWhatsappStatus = async () => {
    try {
      const status = await authService.getWhatsappStatus(getUserWhatsappTarget());
      setWaStatus(status || { status: 'DISCONNECTED', ready: false, qr: null, pairingCode: null, me: null });
    } catch (err) {
      setWaStatus({ status: 'DISCONNECTED', ready: false, qr: null, pairingCode: null, me: null });
    }
  };

  const fetchWaChats = async () => {
    try {
      const chats = await authService.getWhatsappChats(getUserWhatsappTarget());
      setWaChats(chats || []);
    } catch (err) {
      console.warn('Failed to fetch WA chats:', err.message);
    }
  };

  const fetchWaData = async () => {
    try {
      const target = getUserWhatsappTarget();
      const [chats, contacts] = await Promise.all([
        authService.getWhatsappChats(target).catch(() => []),
        authService.getWhatsappContacts(target).catch(() => [])
      ]);
      setWaChats(chats || []);
      setWaContacts(contacts || []);
    } catch (err) {
      console.error('Failed to fetch WhatsApp data:', err.message);
    }
  };

  const handleRequestPairingCode = async (e) => {
    e.preventDefault();
    if (!pairingPhone) return showFlash('Phone number is required', 'error');
    setWaActionLoading(true);
    try {
      const code = await authService.requestWaPairingCode(pairingPhone, getUserWhatsappTarget());
      setPairingCode(code);
      showFlash('Pairing code requested successfully');
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to get pairing code', 'error');
    } finally {
      setWaActionLoading(false);
    }
  };

  const handleCreateWaGroup = async (e) => {
    e.preventDefault();
    setWaActionLoading(true);
    try {
      const parts = newEntity.participants.split(',').map(p => p.trim()).filter(p => p);
      await authService.createWaGroup(newEntity.name, parts, getUserWhatsappTarget());
      showFlash('WhatsApp group created');
      setShowWaEntityForm(false);
      setNewEntity({ name: '', description: '', participants: '' });
      fetchWaChats();
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to create group', 'error');
    } finally {
      setWaActionLoading(false);
    }
  };

  const handleCreateWaChannel = async (e) => {
    e.preventDefault();
    setWaActionLoading(true);
    try {
      await authService.createWaChannel(newEntity.name, newEntity.description, getUserWhatsappTarget());
      showFlash('WhatsApp channel created');
      setShowWaEntityForm(false);
      setNewEntity({ name: '', description: '', participants: '' });
      fetchWaChats();
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to create channel', 'error');
    } finally {
      setWaActionLoading(false);
    }
  };

  const initiateDelete = async (id, name, entityType) => {
    setDeleteContext({ id, name, entityType, otp: '', otpSent: false });
    setShowDeleteModal(true);
  };

  const handleRequestWaDeleteOtp = async () => {
    setWaActionLoading(true);
    try {
      await authService.requestWaDeleteOtp(getUserWhatsappTarget());
      setDeleteContext(prev => ({ ...prev, otpSent: true }));
      showFlash('OTP sent to your WhatsApp');
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to send OTP', 'error');
    } finally {
      setWaActionLoading(false);
    }
  };

  const handleConfirmWaDelete = async () => {
    setWaActionLoading(true);
    try {
      await authService.confirmWaDelete(deleteContext.id, deleteContext.entityType, deleteContext.otp, getUserWhatsappTarget());
      showFlash('WhatsApp entity deleted');
      setShowDeleteModal(false);
      fetchWaChats();
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to delete entity', 'error');
    } finally {
      setWaActionLoading(false);
    }
  };

  const openGroupManage = async (id, name) => {
    setWaActionLoading(true);
    try {
      const target = getUserWhatsappTarget();
      const metadata = await authService.getGroupMetadata(id, target);
      setManagingGroup({ id, name, metadata });
      setShowGroupManage(true);
      
      try {
        const requests = await authService.getJoinRequests(id, target);
        setJoinRequests(requests || []);
      } catch (e) {
        console.warn('Failed to load join requests:', e.message);
        setJoinRequests([]);
      }
    } catch (err) {
      showFlash('Failed to load group metadata', 'error');
    } finally {
      setWaActionLoading(false);
    }
  };

  const handlePromoteAdmin = async (participantId) => {
    try {
      await authService.promoteAdmin(managingGroup.id, participantId, getUserWhatsappTarget());
      showFlash('Promoted successfully');
      openGroupManage(managingGroup.id, managingGroup.name);
    } catch (err) {
      showFlash('Action failed', 'error');
    }
  };

  const handleDemoteAdmin = async (participantId) => {
    try {
      await authService.demoteAdmin(managingGroup.id, participantId, getUserWhatsappTarget());
      showFlash('Demoted successfully');
      openGroupManage(managingGroup.id, managingGroup.name);
    } catch (err) {
      showFlash('Action failed', 'error');
    }
  };

  const handleToggleGreetings = async (groupId) => {
    const previousChats = [...waChats];
    setWaChats(prev => prev.map(chat => {
      if ((chat.id?._serialized || chat.id) === groupId) {
        const current = chat.greetingsEnabled;
        return { ...chat, greetingsEnabled: current === null ? true : !current };
      }
      return chat;
    }));

    try {
      await authService.toggleGreetings(groupId, undefined, getUserWhatsappTarget());
      showFlash('Group greeting setting updated');
      fetchWaChats();
    } catch (err) {
      setWaChats(previousChats); // Rollback
      showFlash('Failed to toggle greetings', 'error');
    }
  };

  const handleRemoveParticipant = async (participantId) => {
    if (!window.confirm('Remove this participant?')) return;
    try {
      await authService.removeParticipant(managingGroup.id, participantId, getUserWhatsappTarget());
      showFlash('Removed successfully');
      openGroupManage(managingGroup.id, managingGroup.name);
    } catch (err) {
      showFlash('Action failed', 'error');
    }
  };

  const handleApproveJoin = async (participantId) => {
    try {
      await authService.approveJoinRequest(managingGroup.id, participantId, getUserWhatsappTarget());
      showFlash('Approved successfully');
      openGroupManage(managingGroup.id, managingGroup.name);
    } catch (err) {
      showFlash('Action failed', 'error');
    }
  };

  const handleRejectJoin = async (participantId) => {
    try {
      await authService.rejectJoinRequest(managingGroup.id, participantId, getUserWhatsappTarget());
      showFlash('Rejected successfully');
      openGroupManage(managingGroup.id, managingGroup.name);
    } catch (err) {
      showFlash('Action failed', 'error');
    }
  };

  const handleSendDirectMessage = async (e) => {
    e.preventDefault();
    if (!directMessageText.trim()) return showFlash('Message is empty', 'error');
    setWaActionLoading(true);
    try {
      await authService.sendWaBroadcast(
        [{ id: directMessageTarget.id, type: directMessageTarget.type }],
        directMessageText,
        '',
        directMessageMedia.url,
        directMessageMedia.type,
        getUserWhatsappTarget()
      );
      showFlash('Message sent successfully');
      setShowDirectMessage(false);
      setDirectMessageText('');
      setDirectMessageMedia({ url: '', type: 'image' });
    } catch (err) {
      showFlash('Failed to send message', 'error');
    } finally {
      setWaActionLoading(false);
    }
  };

  const handleSendPoll = async (e) => {
    e.preventDefault();
    const question = e.target.question.value;
    const options = [
      e.target.opt1.value,
      e.target.opt2.value,
      e.target.opt3.value,
      e.target.opt4.value
    ].filter(Boolean);
    if (!question || options.length < 2) {
      return showFlash('Question and at least 2 options are required', 'error');
    }
    setWaActionLoading(true);
    try {
      await authService.sendPoll(directMessageTarget.id, question, options, true, getUserWhatsappTarget());
      showFlash('Poll transmitted successfully');
      setShowPollModal(false);
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to send poll', 'error');
    } finally {
      setWaActionLoading(false);
    }
  };

  const fetchForms = async () => {
    try {
      const data = await formService.getForms();
      setForms(data || []);
    } catch (err) {
      showFlash('Failed to fetch contact forms.', 'error');
    }
  };

  const viewSubmissions = async (form) => {
    try {
      setSelectedForm(form);
      const data = await formService.getFormSubmissions(form.id);
      setSubmissions(data || []);
      setShowSubmissionsModal(true);
    } catch (err) {
      showFlash('Failed to load submissions.', 'error');
    }
  };

  const deleteForm = async (id) => {
    if (!window.confirm('Are you sure you want to delete this contact form?')) return;
    try {
      await formService.deleteForm(id);
      showFlash('Contact form deleted successfully');
      fetchForms();
    } catch (err) {
      showFlash('Failed to delete form.', 'error');
    }
  };

  const handleCreateForm = async (e) => {
    e.preventDefault();
    if (!newForm.title || !newForm.target_phone) {
      return showFlash('Title and target phone are required', 'error');
    }
    try {
      await formService.createForm(newForm);
      showFlash('Contact form created successfully');
      setShowCreateFormModal(false);
      setNewForm({
        title: '',
        description: '',
        target_phone: userData?.phone_number || '',
        otp_enabled: true,
        fields: [
          { label: 'Name', name: 'name', type: 'text', required: true },
          { label: 'Email', name: 'email', type: 'email', required: true },
          { label: 'Message', name: 'message', type: 'textarea', required: true }
        ]
      });
      fetchForms();
    } catch (err) {
      showFlash('Failed to create form: ' + (err.response?.data?.error || err.message), 'error');
    }
  };
  
  // Phone Update State
  const [isEditingPhone, setIsEditingPhone] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [phoneOtp, setPhoneOtp] = useState('');
  
  // Password Change State
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwords, setPasswords] = useState({ new: '', confirm: '' });
  const [passOtpSent, setPassOtpSent] = useState(false);
  const [passOtp, setPassOtp] = useState('');

  // Profile Edit State
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    address: '',
    country: '',
    state: '',
    district: '',
    pincode: ''
  });

  const [countries, setCountries] = useState([]);
  const [states, setStates] = useState([]);
  const [districts, setDistricts] = useState([]);

  // Polls State
  const [polls, setPolls] = useState([]);
  const [showCreatePoll, setShowCreatePoll] = useState(false);
  const [selectedPoll, setSelectedPoll] = useState(null);
  const [waGroups, setWaGroups] = useState([]);
  const [newPoll, setNewPoll] = useState({
    title: '', description: '', type: 'GENERAL', access_type: 'PUBLIC',
    options: ['', ''], group_id: '', wa_jid: '', candidates: [{ name: '', photo_url: '', manifesto: '', biography: '' }],
    starts_at: '', ends_at: '', background_image_url: ''
  });

  const [viewingResultsId, setViewingResultsId] = useState(null);
  const [advancedResults, setAdvancedResults] = useState(null);
  const [apiActionLoading, setApiActionLoading] = useState(false);

  // Voting State
  const [votingData, setVotingData] = useState({ pollId: null, phone_number: '', otp: '', option_selected: '', candidate_id: null });
  const [voteOtpSent, setVoteOtpSent] = useState(false);
  const [voteNeedsConfirmation, setVoteNeedsConfirmation] = useState(false);
  const [isViewingVote, setIsViewingVote] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [notification, setNotification] = useState(null);

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    api.get('/system/git-history')
      .then((response) => {
        if (response.data?.version) setAppVersion(response.data.version);
      })
      .catch(() => {});
  }, []);

  const handleEditPoll = (poll) => {
    navigate(`/poll/edit/${poll.id}`);
  };


  useEffect(() => {
    if (selectedPoll) {
      setVotingData(prev => ({
        ...prev,
        pollId: selectedPoll.id,
        phone_number: '',
        otp: '',
        option_selected: '',
        candidate_id: null
      }));
      setVoteOtpSent(false);
      setVoteNeedsConfirmation(false);
      setIsViewingVote(false);
    }
  }, [selectedPoll]);

  const handleTogglePollStatus = async (poll) => {
    setActionLoading(true);
    try {
      const newStatus = poll.status === 'OPEN' ? 'CLOSED' : 'OPEN';
      await authService.updateAdvancedPoll(poll.id, { ...poll, status: newStatus });
      fetchData();
    } catch (err) {
      setError('Failed to update status');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeletePoll = async (id) => {
    if (!window.confirm('Destroy this decision node? Action is irreversible.')) return;
    setActionLoading(true);
    try {
      await authService.deleteAdvancedPoll(id);
      fetchData();
    } catch (err) {
      setError('Failed to delete poll.');
    } finally {
      setActionLoading(false);
    }
  };

  const copyPollLink = (id) => {
    const link = `${window.location.origin}/#/poll/${id}`;
    
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link)
        .then(() => {
          showFlash('Poll link copied to clipboard!');
        })
        .catch(() => {
          fallbackCopyTextToClipboard(link);
        });
    } else {
      // Fallback for non-secure context
      fallbackCopyTextToClipboard(link);
    }
  };

  const fallbackCopyTextToClipboard = (text) => {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    
    // Ensure the textarea is not visible but part of the DOM
    textArea.style.position = "fixed";
    textArea.style.left = "-9999px";
    textArea.style.top = "0";
    document.body.appendChild(textArea);
    
    textArea.focus();
    textArea.select();
    textArea.setSelectionRange(0, 99999); // For mobile devices

    let successful = false;
    try {
      successful = document.execCommand('copy');
    } catch (err) {
      console.error('Fallback copy failed', err);
    }

    if (successful) {
      showFlash('Poll link copied to clipboard!');
    } else {
      setError('Manual copy required: ' + text);
    }
    
    document.body.removeChild(textArea);
  };

  const fetchData = async () => {
    try {
      const profileData = await authService.getProfile();
      setProfile(profileData || null);
      setNewPhone(profileData?.phone_number || '');
      setEditForm({
        name: profileData?.name || '',
        address: profileData?.address || '',
        country: profileData?.country || '',
        state: profileData?.state || '',
        district: profileData?.district || '',
        pincode: profileData?.pincode || ''
      });
      
      await fetchTabSpecificData(activeTab);
    } catch (err) {
      console.error('Failed to fetch profile');
    } finally {
      setLoading(false);
    }
  };

  const fetchTabSpecificData = async (tab) => {
    try {
      if (tab === 'profile') {
        await fetchWhatsappStatus();
      } else if (tab === 'whatsapp') {
        await Promise.all([
          fetchWhatsappStatus(),
          fetchWaChats()
        ]);
      } else if (tab === 'groups' && myGroups.length === 0) {
        const groupsData = await authService.getMyGroups();
        setMyGroups(groupsData || []);
      } else if (tab === 'message-logs') {
        await fetchMyMessageLogs();
      } else if (tab === 'session-logs') {
        await fetchSessionLogs();
      } else if (tab === 'polls') {
        const [pollsData, waChats] = await Promise.all([
          authService.getEligiblePolls(),
          authService.getWhatsappChats(getUserWhatsappTarget()).catch(() => [])
        ]);
        setPolls(pollsData || []);
        // Only managed WA groups
        setWaGroups(waChats.filter(c => c.isGroup && c.isAdmin) || []);
      } else if (tab === 'api') {
        await fetchOwnApiKeys();
      } else if (tab === 'forms') {
        await fetchForms();
      }
    } catch (err) {
      console.error(`Failed to load data for tab: ${tab}`);
    }
  };

  useEffect(() => {
    if (activeTab) fetchTabSpecificData(activeTab);
  }, [activeTab]);

  useEffect(() => {
    let cancelled = false;

    const buildQrImage = async () => {
      if (!waStatus?.qr) {
        setWaQrImage('');
        return;
      }

      try {
        const dataUrl = await QRCode.toDataURL(waStatus.qr, {
          width: 320,
          margin: 2
        });

        if (!cancelled) {
          setWaQrImage(dataUrl);
        }
      } catch (err) {
        if (!cancelled) {
          setWaQrImage('');
        }
      }
    };

    buildQrImage();

    return () => {
      cancelled = true;
    };
  }, [waStatus?.qr]);

  useEffect(() => {
    if (activeTab !== 'profile' && activeTab !== 'whatsapp') return undefined;

    fetchWhatsappStatus();
    if (activeTab === 'whatsapp') {
      fetchWaChats();
    }
    
    const interval = window.setInterval(() => {
      fetchWhatsappStatus();
      if (activeTab === 'whatsapp') {
        fetchWaChats();
      }
    }, 15000);

    return () => window.clearInterval(interval);
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'session-logs') return undefined;

    fetchSessionLogs();
    const interval = window.setInterval(() => {
      fetchSessionLogs();
    }, 15000);

    return () => window.clearInterval(interval);
  }, [activeTab, profile?.id]);

  useEffect(() => {
    if (activeTab !== 'message-logs') return undefined;

    fetchMyMessageLogs();
    const interval = window.setInterval(() => {
      fetchMyMessageLogs();
    }, 15000);

    return () => window.clearInterval(interval);
  }, [activeTab, profile?.id]);

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    setActionLoading(true);
    setError('');
    try {
      await authService.updateProfile(editForm);
      setSuccessMessage('Profile updated successfully!');
      setIsEditingProfile(false);
      fetchData();
    } catch (err) {
      setError(err.response?.data?.error || 'Update failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRequestPhoneOtp = async () => {
    if (!newPhone) return;
    setActionLoading(true);
    try {
      await authService.requestPhoneUpdate(newPhone);
      setPhoneOtpSent(true);
      setSuccessMessage('OTP sent to your new number.');
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to send OTP.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleVerifyPhone = async () => {
    setActionLoading(true);
    try {
      await authService.verifyPhoneUpdate(newPhone, phoneOtp);
      setSuccessMessage('Phone number updated!');
      setIsEditingPhone(false);
      setPhoneOtpSent(false);
      setPhoneOtp('');
      fetchData();
    } catch (err) {
      setError(err.response?.data?.error || 'Verification failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRequestPasswordOtp = async () => {
    if (passwords.new !== passwords.confirm) {
      setError('Passwords do not match');
      return;
    }
    setActionLoading(true);
    try {
      await authService.requestPasswordChange();
      setPassOtpSent(true);
      setSuccessMessage('OTP sent to your registered number.');
    } catch (err) {
      setError('Failed to send OTP');
    } finally {
      setActionLoading(false);
    }
  };

  const handleVerifyPassword = async () => {
    setActionLoading(true);
    try {
      await authService.verifyPasswordChange(passwords.new, passOtp);
      setSuccessMessage('Password changed successfully!');
      setIsChangingPassword(false);
      setPassOtpSent(false);
      setPassOtp('');
      setPasswords({ new: '', confirm: '' });
    } catch (err) {
      setError('Verification failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleStartWhatsappSession = async () => {
    setApiActionLoading(true);
    try {
      await authService.startWhatsappSession(getUserWhatsappTarget());
      await fetchWhatsappStatus();
      showFlash('WhatsApp session started. Scan the QR code with your phone.');
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to start your WhatsApp session.', 'error');
    } finally {
      setApiActionLoading(false);
    }
  };

  const handleLogoutWhatsapp = async () => {
    setApiActionLoading(true);
    try {
      await authService.logoutWhatsapp(getUserWhatsappTarget());
      await fetchWhatsappStatus();
      showFlash('Your WhatsApp session has been disconnected.');
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to disconnect your WhatsApp session.', 'error');
    } finally {
      setApiActionLoading(false);
    }
  };

  const handleCreateOwnApiKey = async () => {
    const name = newApiKeyName.trim();
    if (!name) {
      showFlash('Application name is required.', 'error');
      return;
    }

    setApiActionLoading(true);
    try {
      const response = await authService.createOwnApiKey(name);
      setNewApiKeyName('');
      await fetchOwnApiKeys();
      showFlash(response.message || 'API key created.');
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to create API key.', 'error');
    } finally {
      setApiActionLoading(false);
    }
  };

  const handleUpdateOwnApiKey = async (key) => {
    setApiActionLoading(true);
    try {
      const response = await authService.updateOwnApiKey(key.id, {
        name: key.name,
        is_active: key.is_active
      });
      await fetchOwnApiKeys();
      showFlash(response.message || 'API key updated.');
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to update API key.', 'error');
    } finally {
      setApiActionLoading(false);
    }
  };

  const handleRotateOwnApiKey = async (key) => {
    if (!window.confirm(`Generate a new API key for ${key.name}? Existing integrations using it will stop working until updated.`)) {
      return;
    }

    setApiActionLoading(true);
    try {
      const response = await authService.rotateOwnApiKey(key.id);
      await fetchOwnApiKeys();
      showFlash(response.message || 'API key rotated.');
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to rotate API key.', 'error');
    } finally {
      setApiActionLoading(false);
    }
  };

  const handleDeleteOwnApiKey = async (key) => {
    if (!window.confirm(`Delete the API key for ${key.name}?`)) {
      return;
    }

    setApiActionLoading(true);
    try {
      const response = await authService.deleteOwnApiKey(key.id);
      await fetchOwnApiKeys();
      showFlash(response.message || 'API key deleted.');
    } catch (err) {
      showFlash(err.response?.data?.error || 'Failed to delete API key.', 'error');
    } finally {
      setApiActionLoading(false);
    }
  };

  const handleOwnApiKeyFieldChange = (id, field, value) => {
    setOwnApiKeys((prev) => prev.map((entry) => (
      entry.id === id ? { ...entry, [field]: value } : entry
    )));
  };

  const getApiBaseUrl = () => {
    if (publicConfig?.VITE_API_BASE_URL) {
      return publicConfig.VITE_API_BASE_URL.replace(/\/api$/, '');
    }
    if (window._CONFIG_?.VITE_API_BASE_URL && window._CONFIG_.VITE_API_BASE_URL !== '$VITE_API_BASE_URL') {
      return window._CONFIG_.VITE_API_BASE_URL.replace(/\/api$/, '');
    }
    return window.location.origin;
  };

  const handleTestEndpoint = async (apiTarget) => {
    setApiTestLoading(true);
    setApiTestResult(null);

    try {
      const path = apiTarget.p.startsWith('/') ? apiTarget.p : `/${apiTarget.p}`;
      const url = `${getApiBaseUrl()}/api${path}`;
      const config = {
        headers: {},
        withCredentials: false
      };

      if (apiTarget.selectedApiKey) {
        config.headers['x-api-key'] = apiTarget.selectedApiKey;
      }

      let res;
      if (apiTarget.m === 'GET') {
        res = await axios.get(url, config);
      } else if (apiTarget.m === 'POST') {
        res = await axios.post(url, JSON.parse(apiTarget.b || '{}'), config);
      } else if (apiTarget.m === 'PUT') {
        res = await axios.put(url, JSON.parse(apiTarget.b || '{}'), config);
      }

      setApiTestResult({ status: res.status, data: res.data, success: true });
    } catch (err) {
      setApiTestResult({
        status: err.response?.status || 'ERROR',
        data: err.response?.data || err.message,
        success: false
      });
    } finally {
      setApiTestLoading(false);
    }
  };

  const handleCreatePoll = async (e) => {
    e.preventDefault();
    if (!canCreateCommunityPolls) {
      setError('Your account is not allowed to create community polls.');
      return;
    }
    setActionLoading(true);
    setError('');
    try {
      await authService.createAdvancedPoll(newPoll);
      setSuccessMessage('Poll created successfully!');
      setShowCreatePoll(false);
      fetchData();
    } catch (err) {
      setError(err.response?.data?.error || 'Creation failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleViewAdvancedResults = async (id) => {
    setViewingResultsId(id);
    try {
      const data = await authService.getPollResultsAdvanced(id);
      setAdvancedResults(data);
    } catch (err) {
      setError('Failed to load results.');
    }
  };

  const handleRequestVoteOtp = async (confirmView = false) => {
    if (!votingData.phone_number) {
      setError('Phone number is required.');
      return;
    }
    setActionLoading(true);
    setError('');
    try {
      const res = await authService.requestVoteOtp(selectedPoll.id, votingData.phone_number, confirmView);
      if (res.already_voted && !confirmView) {
        setVoteNeedsConfirmation(true);
        setSuccessMessage(res.message);
        return;
      }
      setVoteOtpSent(true);
      setVoteNeedsConfirmation(false);
      setIsViewingVote(confirmView || res.already_voted);
      setSuccessMessage('OTP sent for verification.');
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to send OTP.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleVerifyAndVote = async () => {
    if (!isViewingVote && !votingData.option_selected && !votingData.candidate_id) {
      setError('Please select an option before finalizing.');
      return;
    }
    setActionLoading(true);
    try {
      const res = await authService.verifyAndVote(votingData);
      if (res.already_voted) {
        setSuccessMessage('Identity verified. Loading your previous decision...');
        setTimeout(() => {
          setSelectedPoll(null);
          setVoteOtpSent(false);
          setIsViewingVote(false);
          setSuccessMessage('');
          navigate(`/poll/${selectedPoll.id}/results`);
        }, 2000);
      } else {
        setSuccessMessage('Decision recorded successfully!');
        setTimeout(() => {
          setSelectedPoll(null);
          setVoteOtpSent(false);
          setIsViewingVote(false);
          setSuccessMessage('');
          navigate(`/poll/${selectedPoll.id}/results`);
        }, 2000);
      }
      fetchData();
    } catch (err) {
      setError(err.response?.data?.error || 'Voting failed.');
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#f0f0f1]">
        <div className="w-8 h-8 border-4 border-[#dcdcde] border-t-[#2271b1] rounded-full animate-spin"></div>
      </div>
    );
  }

  const userData = profile || user;

  const tabs = [
    { id: 'profile', label: 'My Profile', icon: User },
    { id: 'whatsapp', label: 'WhatsApp', icon: Zap },
    { id: 'forms', label: 'Contact Forms', icon: FileText },
    { id: 'security', label: 'Security', icon: Lock },
    { id: 'api', label: 'API Access', icon: Key },
    { id: 'polls', label: 'Polls', icon: BarChart2 },
    { id: 'message-logs', label: 'Message Logs', icon: History },
    { id: 'session-logs', label: 'Session Logs', icon: Activity },
  ];

  return (
    <div className="flex min-h-screen bg-[#f0f0f1] text-[#3c434a] font-sans">
      {/* WP Sidebar */}
      <aside className={`bg-[#1d2327] transition-all duration-200 z-40 fixed lg:static h-full shadow-lg ${isSidebarCollapsed ? 'w-12' : 'w-48'}`}>
        <div className="flex flex-col h-full overflow-y-auto custom-scrollbar">
          <div className="py-4 px-3 mb-2 flex items-center gap-2 border-b border-[#2c3338]">
            <Zap className="w-5 h-5 text-[#72aee6]" />
            {!isSidebarCollapsed && <h1 className="text-sm font-bold text-white uppercase tracking-tight">{siteName}</h1>}
          </div>

          <nav className="flex-1">
            {tabs.map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`w-full wp-sidebar-link ${activeTab === tab.id ? 'active' : ''} ${isSidebarCollapsed ? 'justify-center' : ''}`}
                title={tab.label}
              >
                <tab.icon className="w-4 h-4 flex-shrink-0" />
                {!isSidebarCollapsed && <span>{tab.label}</span>}
              </button>
            ))}
            
            <div className="mt-4 pt-4 border-t border-[#2c3338]">
               {userData?.roles?.includes('Admin') && (
                <button 
                  onClick={() => navigate('/admin')}
                  className={`w-full wp-sidebar-link ${isSidebarCollapsed ? 'justify-center' : ''}`}
                  title="Root Terminal"
                >
                  <Shield className="w-4 h-4 flex-shrink-0" />
                  {!isSidebarCollapsed && <span>Root Terminal</span>}
                </button>
              )}
              <button 
                onClick={logout} 
                className={`w-full wp-sidebar-link hover:text-[#d63638] ${isSidebarCollapsed ? 'justify-center' : ''}`}
                title="Logout"
              >
                <LogOut className="w-4 h-4 flex-shrink-0" />
                {!isSidebarCollapsed && <span>Logout</span>}
              </button>
            </div>
          </nav>

          <div className="px-4 py-2 border-t border-[#2c3338] opacity-30">
            <p className="text-[9px] font-bold text-[#a7aaad] uppercase tracking-[0.2em]">Beta v{appVersion}</p>
          </div>
          
          <button 
            onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            className="mt-auto py-3 px-4 text-[#a7aaad] hover:text-white flex items-center gap-2 transition-colors border-t border-[#2c3338]"
          >
            <Menu className="w-4 h-4" />
            {!isSidebarCollapsed && <span className="text-xs uppercase tracking-widest font-bold">Collapse Menu</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        {/* WP Topbar */}
        <header className="bg-white border-b border-[#dcdcde] px-4 py-2 flex items-center justify-between z-30 shadow-sm">
          <div className="flex items-center gap-4">
            <h2 className="text-xl font-medium text-[#1d2327]">
              {tabs.find(t => t.id === activeTab)?.label}
            </h2>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 px-2 py-1 bg-[#f6f7f7] border border-[#dcdcde] rounded-sm">
              <div className={`w-2 h-2 rounded-full ${userData?.status === 'ACTIVE' ? 'bg-[#00a32a]' : 'bg-[#dba617]'}`}></div>
              <span className="text-[11px] font-medium text-[#646970] uppercase tracking-tighter">{userData?.status} NODE</span>
            </div>
            <div className="flex items-center gap-2 text-sm font-medium text-[#1d2327]">
              <span>Howdy, {userData?.name || 'User'}</span>
              <div className="w-7 h-7 rounded-sm bg-[#dcdcde] flex items-center justify-center font-bold text-[#1d2327] text-xs">
                {userData?.name?.[0] || 'U'}
              </div>
            </div>
          </div>
        </header>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
          {flash && (
            <div className={`p-3 mb-6 border-l-4 shadow-sm animate-in fade-in duration-200 ${
              flash.type === 'error' ? 'bg-[#fcf0f1] border-[#d63638] text-[#d63638]' : 'bg-[#edfaef] border-[#00a32a] text-[#00a32a]'
            }`}>
              <div className="flex items-center gap-2">
                {flash.type === 'error' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle className="w-4 h-4" />}
                <p className="text-sm font-medium">{flash.message}</p>
                <button onClick={() => setFlash(null)} className="ml-auto opacity-50 hover:opacity-100"><X className="w-4 h-4" /></button>
              </div>
            </div>
          )}

          {activeTab === 'profile' && (
            <div className="max-w-4xl space-y-6">
              <div className="wp-card p-6">
                <div className="flex items-start justify-between mb-6">
                  <div className="flex items-center gap-6">
                    <div className="w-20 h-20 bg-[#f6f7f7] border border-[#dcdcde] flex items-center justify-center relative">
                      {userData?.name ? (
                        <span className="text-3xl font-bold text-[#2271b1]">{userData?.name?.[0]}</span>
                      ) : (
                        <User className="w-10 h-10 text-[#a7aaad]" />
                      )}
                    </div>
                    <div>
                      <h3 className="text-2xl font-semibold mb-1">{userData?.name || 'User Name'}</h3>
                      <p className="text-sm text-[#646970] font-medium">{userData?.email}</p>
                      <div className="flex gap-1 mt-2">
                        {userData?.roles?.map((role, i) => (
                          <span key={i} className="px-2 py-0.5 bg-[#f6f7f7] text-[#1d2327] border border-[#dcdcde] text-[10px] font-semibold uppercase tracking-tighter">{role}</span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <button onClick={() => setIsEditingProfile(true)} className="wp-button-secondary">Edit Profile</button>
                </div>

                <div className="grid md:grid-cols-2 gap-6 pt-6 border-t border-[#f0f0f1]">
                   <div className="space-y-4">
                      <div>
                        <label className="text-[11px] font-bold text-[#a7aaad] uppercase block mb-1">WhatsApp Number</label>
                        <div className="flex items-center justify-between bg-[#f6f7f7] p-2 border border-[#dcdcde]">
                          <span className="text-sm font-medium">{userData?.phone_number || 'Not Linked'}</span>
                          <button onClick={() => setIsEditingPhone(true)} className="text-[#2271b1] hover:underline text-xs">Update</button>
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-[#a7aaad] uppercase block mb-1">Primary Address</label>
                        <div className="bg-[#f6f7f7] p-2 border border-[#dcdcde] text-sm min-h-[60px]">
                          {userData?.address || 'No address provided'}
                        </div>
                      </div>
                   </div>
                   <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="text-[11px] font-bold text-[#a7aaad] uppercase block mb-1">State</label>
                          <div className="bg-[#f6f7f7] p-2 border border-[#dcdcde] text-sm">{userData?.state || 'N/A'}</div>
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-[#a7aaad] uppercase block mb-1">District</label>
                          <div className="bg-[#f6f7f7] p-2 border border-[#dcdcde] text-sm">{userData?.district || 'N/A'}</div>
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-[#a7aaad] uppercase block mb-1">Node Deployment Date</label>
                        <div className="bg-[#f6f7f7] p-2 border border-[#dcdcde] text-sm">
                           {userData?.created_at ? new Date(userData.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : 'N/A'}
                        </div>
                      </div>
                   </div>
                </div>
              </div>

            </div>
          )}

          {activeTab === 'whatsapp' && (
            <div className="grid lg:grid-cols-2 gap-6">
              <div className="space-y-6">
                <div className="wp-card">
                  <div className="px-4 py-3 border-b border-[#dcdcde] bg-[#f6f7f7] flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold">My WhatsApp Account</h3>
                      <p className="text-[10px] text-[#646970] mt-1">Connect your personal mobile number and keep it isolated.</p>
                    </div>
                    <div className="flex items-center gap-2 px-2 py-1 bg-white border border-[#dcdcde] rounded-sm">
                      <div className={`w-2 h-2 rounded-full ${waStatus.ready ? 'bg-[#00a32a]' : waStatus.qr ? 'bg-[#dba617]' : 'bg-[#d63638]'}`}></div>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-[#646970]">{waStatus.status}</span>
                    </div>
                  </div>
                  <div className="p-4 space-y-4">
                    <div className="flex items-center justify-between p-3 bg-[#f6f7f7] border border-[#dcdcde]">
                      <span className="text-xs font-semibold text-[#646970]">Account Link Status</span>
                      <span className={`px-2 py-0.5 rounded-sm text-[10px] font-bold border ${waStatus.status === 'CONNECTED' ? 'bg-[#edfaef] text-[#00a32a] border-[#00a32a]' : 'bg-[#fcf0f1] text-[#d63638] border-[#d63638]'}`}>{waStatus.status}</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-[#f6f7f7] border border-[#dcdcde]">
                      <span className="text-xs font-semibold text-[#646970]">Runtime Status</span>
                      <span className={`px-2 py-0.5 rounded-sm text-[10px] font-bold border ${waStatus.ready ? 'bg-[#edfaef] text-[#00a32a] border-[#00a32a]' : 'bg-[#fcf9e8] text-[#dba617] border-[#dba617]'}`}>{waStatus.ready ? 'READY' : 'INITIALIZING'}</span>
                    </div>
                    
                    {waStatus.me && (
                      <div className="p-3 bg-[#1d2327] border border-[#2c3338] flex items-center gap-4">
                        <div className="w-10 h-10 bg-[#2271b1] text-white flex items-center justify-center font-bold text-lg">{waStatus.me.pushname?.[0]}</div>
                        <div>
                          <p className="text-sm font-bold text-[#f0f0f1]">{waStatus.me.pushname}</p>
                          <p className="text-[10px] font-mono text-[#a7aaad]">+{waStatus.me.wid.user}</p>
                        </div>
                      </div>
                    )}
                    
                    <div className="grid grid-cols-2 gap-3 pt-2">
                      <button onClick={handleStartWhatsappSession} className="wp-button-primary">Re-initialize</button>
                      <button onClick={handleLogoutWhatsapp} className="wp-button-secondary border-[#d63638] text-[#d63638]">Disconnect Link</button>
                    </div>
                  </div>
                </div>

                <div className="wp-card min-h-[300px] flex flex-col items-center justify-center">
                  {waStatus.status === 'CONNECTED' ? (
                    <div className="text-center p-8">
                      <div className="w-16 h-16 bg-[#edfaef] text-[#00a32a] border-2 border-[#00a32a] rounded-full flex items-center justify-center mx-auto mb-4">
                        <CheckCircle className="w-8 h-8 text-[#00a32a]" />
                      </div>
                      <h4 className="text-base font-bold text-[#1d2327] mb-2 uppercase">Protocol Active</h4>
                      <p className="text-xs text-[#646970] italic">The communications protocol is synced with your mobile device.</p>
                    </div>
                  ) : (
                    <div className="w-full p-8">
                      <div className="flex items-center justify-center gap-2 mb-8">
                        <button onClick={() => setShowPairingForm(false)} className={`flex-1 py-2 text-[10px] font-bold uppercase border-b-2 transition-all ${!showPairingForm ? 'border-[#2271b1] text-[#2271b1]' : 'border-transparent text-[#a7aaad]'}`}>QR Code</button>
                        <button onClick={() => setShowPairingForm(true)} className={`flex-1 py-2 text-[10px] font-bold uppercase border-b-2 transition-all ${showPairingForm ? 'border-[#2271b1] text-[#2271b1]' : 'border-transparent text-[#a7aaad]'}`}>Pairing Code</button>
                      </div>

                      {showPairingForm ? (
                        <div className="space-y-6">
                          {!(pairingCode || waStatus.pairingCode) ? (
                            <form onSubmit={handleRequestPairingCode} className="space-y-4">
                              <div className="space-y-1">
                                <label className="text-[10px] font-bold text-[#a7aaad] uppercase">Phone Number</label>
                                <input type="text" required className="w-full wp-input text-lg font-bold" placeholder="91XXXXXXXXXX" value={pairingPhone} onChange={(e) => setPairingPhone(e.target.value)} />
                              </div>
                              <button type="submit" disabled={waActionLoading} className="w-full wp-button-primary py-3">Generate Code</button>
                            </form>
                          ) : (
                            <div className="text-center py-4">
                              <div className="flex justify-center gap-2 mb-8">
                                {(pairingCode || waStatus.pairingCode).split('').map((char, i) => (
                                  <div key={i} className="w-8 h-12 bg-[#1d2327] text-white flex items-center justify-center text-xl font-black shadow-md">{char}</div>
                                ))}
                              </div>
                              <p className="text-xs text-[#646970] italic mb-4">Enter this code in WhatsApp {'>'} Linked Devices {'>'} Link with phone number.</p>
                              <button onClick={() => { setPairingCode(''); waStatus.pairingCode = null; }} className="text-[10px] text-[#2271b1] font-bold hover:underline">Reset Request</button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-col items-center">
                          {waQrImage ? (
                            <div className="p-4 bg-white border border-[#dcdcde] shadow-inner mb-6">
                              <img src={waQrImage} className="w-[180px] h-[180px]" alt="Scan" />
                            </div>
                          ) : (
                            <div className="py-12 flex flex-col items-center opacity-30">
                              <RefreshCw className="w-10 h-10 animate-spin mb-4" />
                              <p className="text-[10px] font-bold uppercase">Awaiting Connection...</p>
                            </div>
                          )}
                          <p className="text-[10px] text-[#646970] italic text-center mb-4">Scan this matrix with your mobile device.</p>
                          
                          <button 
                            onClick={fetchWhatsappStatus}
                            disabled={waActionLoading}
                            className="flex items-center gap-2 px-4 py-2 bg-white border border-[#dcdcde] text-[10px] font-bold uppercase text-[#2271b1] hover:bg-[#f6f7f7] transition-all rounded shadow-sm"
                          >
                            <RefreshCw className={`w-3 h-3 ${waActionLoading ? 'animate-spin' : ''}`} />
                            Refresh Status
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="wp-card min-h-[500px] flex flex-col">
                <div className="px-4 py-3 border-b border-[#dcdcde] bg-[#f6f7f7] flex items-center justify-between">
                  <h3 className="text-sm font-semibold">{showWaEntityForm ? `Create ${waEntityType}` : 'Managed Groups & Channels'}</h3>
                  <div className="flex gap-1">
                     <button onClick={() => { setWaEntityType('group'); setShowWaEntityForm(!showWaEntityForm); }} className={`p-1 border rounded-sm transition-all ${showWaEntityForm && waEntityType === 'group' ? 'bg-[#2271b1] text-white border-[#2271b1]' : 'bg-white text-[#2271b1] border-[#2271b1]'}`} title="New Group"><Users className="w-4 h-4" /></button>
                     <button onClick={() => { setWaEntityType('channel'); setShowWaEntityForm(!showWaEntityForm); }} className={`p-1 border rounded-sm transition-all ${showWaEntityForm && waEntityType === 'channel' ? 'bg-[#1d2327] text-white border-[#1d2327]' : 'bg-white text-[#1d2327] border-[#1d2327]'}`} title="New Channel"><Send className="w-4 h-4" /></button>
                  </div>
                </div>

                {showWaEntityForm ? (
                  <div className="p-6">
                    <form onSubmit={waEntityType === 'group' ? handleCreateWaGroup : handleCreateWaChannel} className="space-y-6 max-w-sm mx-auto">
                       <div className="space-y-1">
                          <label className="text-[10px] font-bold text-[#a7aaad] uppercase">Display Name</label>
                          <input type="text" required className="w-full wp-input" placeholder="Title..." value={newEntity.name} onChange={(e) => setNewEntity({...newEntity, name: e.target.value})} />
                       </div>
                       {waEntityType === 'group' ? (
                         <div className="space-y-1">
                            <label className="text-[10px] font-bold text-[#a7aaad] uppercase">Participants (Comma-Separated)</label>
                            <textarea rows="3" className="w-full wp-input font-mono text-[10px] resize-none" placeholder="91XXXXXXXXXX, ..." value={newEntity.participants} onChange={(e) => setNewEntity({...newEntity, participants: e.target.value})} />
                         </div>
                       ) : (
                         <div className="space-y-1">
                            <label className="text-[10px] font-bold text-[#a7aaad] uppercase">Description</label>
                            <textarea rows="3" className="w-full wp-input resize-none" placeholder="Channel description..." value={newEntity.description} onChange={(e) => setNewEntity({...newEntity, description: e.target.value})} />
                         </div>
                       )}
                       <div className="flex gap-2 pt-2">
                          <button type="submit" disabled={waActionLoading} className="flex-1 wp-button-primary">{waActionLoading ? <RefreshCw className="w-4 h-4 animate-spin mx-auto" /> : 'Create'}</button>
                          <button type="button" onClick={() => setShowWaEntityForm(false)} className="px-6 wp-button-secondary">Cancel</button>
                       </div>
                    </form>
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto custom-scrollbar">
                     <div className="p-2 space-y-4">
                        {/* GROUPS */}
                        {waChats.filter(c => c?.isAdmin && c?.isGroup).length > 0 && (
                          <div className="space-y-2">
                             <h4 className="px-2 text-[10px] font-bold text-[#a7aaad] uppercase tracking-widest border-l-2 border-[#2271b1]">Managed Groups</h4>
                             <div className="space-y-1">
                                {waChats.filter(c => c?.isAdmin && c?.isGroup).map(chat => (
                                  <div key={chat?.id?._serialized} className="p-3 bg-white border border-[#dcdcde] flex items-center justify-between group hover:bg-[#f6f7f7] transition-all">
                                     <div className="flex items-center gap-3">
                                        {chat?.iconUrl ? <img src={chat.iconUrl} className="w-10 h-10 object-cover rounded-sm" alt="" /> : <div className="w-10 h-10 bg-[#f6f7f7] text-[#a7aaad] border border-[#dcdcde] flex items-center justify-center font-bold">{chat?.name?.[0]}</div>}
                                        <div className="min-w-0">
                                           <p className="text-sm font-bold text-[#1d2327] truncate leading-none mb-1">{chat?.name}</p>
                                           <div className="flex items-center gap-2">
                                              <p className="text-[9px] font-mono text-[#a7aaad] truncate">{chat?.id?._serialized}</p>
                                              <span className={`text-[8px] font-bold uppercase flex items-center gap-1 ${chat.greetingsEnabled === true ? 'text-[#00a32a]' : chat.greetingsEnabled === false ? 'text-[#d63638]' : 'text-[#a7aaad]'}`}>
                                                 <div className={`w-1 h-1 rounded-full ${chat.greetingsEnabled === true ? 'bg-[#00a32a]' : chat.greetingsEnabled === false ? 'bg-[#d63638]' : 'bg-[#a7aaad]'}`} />
                                                 Greetings: {chat.greetingsEnabled === true ? 'ON' : chat.greetingsEnabled === false ? 'OFF' : 'DEF'}
                                              </span>
                                           </div>
                                        </div>
                                     </div>
                                     <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <button onClick={() => handleToggleGreetings(chat.id?._serialized)} className={`p-1.5 transition-colors ${chat.greetingsEnabled === true ? 'text-[#00a32a]' : chat.greetingsEnabled === false ? 'text-[#d63638]' : 'text-[#a7aaad]'}`} title="Toggle Greetings">
                                           <CheckCircle className={`w-4 h-4 ${chat.greetingsEnabled === true ? 'fill-[#edfaef]' : ''}`} />
                                        </button>
                                        <button onClick={() => openGroupManage(chat.id?._serialized, chat.name)} className="p-1.5 text-[#2271b1] hover:underline" title="Administer"><Shield className="w-4 h-4" /></button>
                                        <button onClick={() => { setDirectMessageTarget({ id: chat.id?._serialized, name: chat.name, type: 'group' }); setShowPollModal(true); }} className="p-1.5 text-[#dba617] hover:underline" title="Poll"><BarChart2 className="w-4 h-4" /></button>
                                        <button onClick={() => { setDirectMessageTarget({ id: chat.id?._serialized, name: chat.name, type: 'group' }); setShowDirectMessage(true); }} className="p-1.5 text-[#2271b1] hover:underline" title="Message"><MessageSquare className="w-4 h-4" /></button>
                                        <button onClick={() => initiateDelete(chat.id?._serialized, chat.name, 'group')} className="p-1.5 text-[#d63638] hover:underline" title="Delete"><Trash2 className="w-4 h-4" /></button>
                                     </div>
                                  </div>
                                ))}
                             </div>
                          </div>
                        )}

                        {/* CHANNELS */}
                        {waChats.filter(c => c?.isAdmin && c?.isNewsletter).length > 0 && (
                          <div className="space-y-2">
                             <h4 className="px-2 text-[10px] font-bold text-[#a7aaad] uppercase tracking-widest border-l-2 border-[#1d2327]">Managed Channels</h4>
                             <div className="space-y-1">
                                {waChats.filter(c => c?.isAdmin && c?.isNewsletter).map(chat => (
                                  <div key={chat?.id?._serialized} className="p-3 bg-white border border-[#dcdcde] flex items-center justify-between group hover:bg-[#f6f7f7] transition-all">
                                     <div className="flex items-center gap-3">
                                        {chat?.iconUrl ? <img src={chat.iconUrl} className="w-10 h-10 object-cover rounded-sm" alt="" /> : <div className="w-10 h-10 bg-[#f6f7f7] text-[#a7aaad] border border-[#dcdcde] flex items-center justify-center font-bold">{chat?.name?.[0]}</div>}
                                        <div className="min-w-0">
                                           <p className="text-sm font-bold text-[#1d2327] truncate leading-none mb-1">{chat?.name}</p>
                                           <p className="text-[9px] font-mono text-[#a7aaad] truncate">{chat?.id?._serialized}</p>
                                        </div>
                                     </div>
                                     <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <button onClick={() => { setDirectMessageTarget({ id: chat.id?._serialized, name: chat.name, type: 'channel' }); setShowPollModal(true); }} className="p-1.5 text-[#dba617] hover:underline" title="Poll"><BarChart2 className="w-4 h-4" /></button>
                                        <button onClick={() => { setDirectMessageTarget({ id: chat.id?._serialized, name: chat.name, type: 'channel' }); setShowDirectMessage(true); }} className="p-1.5 text-[#2271b1] hover:underline" title="Message"><MessageSquare className="w-4 h-4" /></button>
                                        <button onClick={() => initiateDelete(chat.id?._serialized, chat.name, 'channel')} className="p-1.5 text-[#d63638] hover:underline" title="Delete"><Trash2 className="w-4 h-4" /></button>
                                     </div>
                                  </div>
                                ))}
                             </div>
                          </div>
                        )}
                        
                        {waChats.length === 0 && (
                          <div className="border border-dashed border-[#dcdcde] bg-[#f6f7f7] p-8 text-center">
                            <p className="text-sm font-semibold text-[#1d2327]">No managed groups or channels found</p>
                            <p className="text-xs text-[#646970] mt-1">You must be an admin of groups/channels on your connected WhatsApp account to administer them here.</p>
                          </div>
                        )}
                     </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'security' && (
            <div className="max-w-2xl">
              <div className="wp-card">
                 <div className="px-4 py-3 border-b border-[#dcdcde] bg-[#f6f7f7]">
                    <h3 className="text-sm font-semibold">Security Protocol</h3>
                 </div>
                 <div className="p-6">
                    <p className="text-sm text-[#646970] mb-6">Manage your account credentials and security settings.</p>
                    <div className="bg-[#f6f7f7] p-4 border border-[#dcdcde] flex items-center justify-between">
                       <div>
                          <p className="text-sm font-semibold text-[#1d2327]">Account Password</p>
                          <p className="text-xs text-[#646970]">Update your primary access key.</p>
                       </div>
                       <button onClick={() => setIsChangingPassword(true)} className="wp-button-secondary">Change Password</button>
                    </div>
                 </div>
              </div>
            </div>
          )}

          {activeTab === 'api' && (
             <div className="space-y-6">
               <div className="grid xl:grid-cols-[1.05fr,0.95fr] gap-6 items-start">
                  <div className="wp-card">
                    <div className="px-4 py-3 border-b border-[#dcdcde] bg-[#f6f7f7]">
                      <h3 className="text-sm font-semibold">Message-only API Keys</h3>
                      <p className="text-[10px] text-[#646970] mt-1">Only you can view, rotate, and delete these keys.</p>
                    </div>
                    <div className="p-6 space-y-4">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          className="flex-1 wp-input"
                          placeholder="Application name"
                          value={newApiKeyName}
                          onChange={(e) => setNewApiKeyName(e.target.value)}
                        />
                        <button onClick={handleCreateOwnApiKey} disabled={apiActionLoading} className="wp-button-primary whitespace-nowrap">Generate Key</button>
                      </div>

                      <div className="space-y-3 max-h-[520px] overflow-y-auto custom-scrollbar pr-1">
                        {ownApiKeys.length > 0 ? ownApiKeys.map((key) => (
                          <div key={key.id} className="border border-[#dcdcde] bg-[#f6f7f7] p-4 space-y-3">
                            <div className="flex items-center justify-between gap-3">
                              <input
                                type="text"
                                className="flex-1 wp-input"
                                value={key.name}
                                onChange={(e) => handleOwnApiKeyFieldChange(key.id, 'name', e.target.value)}
                              />
                              <label className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-[#646970]">
                                <input
                                  type="checkbox"
                                  checked={!!key.is_active}
                                  onChange={(e) => handleOwnApiKeyFieldChange(key.id, 'is_active', e.target.checked)}
                                />
                                Active
                              </label>
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-[#a7aaad] uppercase tracking-widest">API Key</label>
                              <div className="flex gap-2">
                                <input type="text" readOnly className="flex-1 wp-input font-mono text-[10px] bg-white" value={key.api_key} />
                                <button type="button" onClick={() => navigator.clipboard.writeText(key.api_key)} className="wp-button-secondary whitespace-nowrap">Copy</button>
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-2">
                              <button type="button" onClick={() => handleUpdateOwnApiKey(key)} disabled={apiActionLoading} className="wp-button-primary">Save</button>
                              <button type="button" onClick={() => handleRotateOwnApiKey(key)} disabled={apiActionLoading} className="wp-button-secondary">Rotate</button>
                              <button type="button" onClick={() => handleDeleteOwnApiKey(key)} disabled={apiActionLoading} className="wp-button-secondary border-[#d63638] text-[#d63638] hover:bg-[#fcf0f1]">Delete</button>
                            </div>
                          </div>
                        )) : (
                          <div className="border border-dashed border-[#dcdcde] bg-[#f6f7f7] p-6 text-center">
                            <p className="text-sm font-semibold text-[#1d2327]">No API keys yet</p>
                            <p className="text-xs text-[#646970] mt-2">Create your first message-only key after linking your WhatsApp account.</p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="wp-card">
                    <div className="px-4 py-3 border-b border-[#dcdcde] bg-[#f6f7f7]">
                      <h3 className="text-sm font-semibold">User API Reference</h3>
                      <p className="text-[10px] text-[#646970] mt-1">These are the only API endpoints exposed here because they are the ones your own API key can access.</p>
                    </div>
                    <div className="p-4 space-y-1">
                      {userApiReference.map((endpoint) => (
                        <APIEndpointEntry key={endpoint.p} endpoint={endpoint} onClick={setActiveEndpoint} />
                      ))}
                    </div>
                  </div>
               </div>
             </div>
          )}

          {activeTab === 'message-logs' && (
             <div className="max-w-6xl space-y-4">
               <div className="wp-card min-h-[500px] flex flex-col">
                  <div className="px-4 py-3 border-b border-[#dcdcde] bg-[#f6f7f7] flex items-center justify-between">
                     <h3 className="text-sm font-semibold">Transmitted Messages</h3>
                     <span className="text-[10px] font-bold text-[#a7aaad] uppercase tracking-widest">{myMessages.length} Records</span>
                  </div>
                  <div className="flex-1 p-0 overflow-y-auto custom-scrollbar">
                   {myMessages.length > 0 ? (
                     <table className="wp-list-table w-full text-left border-collapse">
                       <thead>
                          <tr className="bg-[#f6f7f7] border-b border-[#dcdcde]">
                             <th className="px-4 py-2 text-xs font-bold text-[#1d2327] uppercase">Recipient</th>
                             <th className="px-4 py-2 text-xs font-bold text-[#1d2327] uppercase">API Key</th>
                             <th className="px-4 py-2 text-xs font-bold text-[#1d2327] uppercase">Message</th>
                             <th className="px-4 py-2 text-xs font-bold text-[#1d2327] uppercase">Status</th>
                             <th className="px-4 py-2 text-xs font-bold text-[#1d2327] uppercase text-right">Timestamp</th>
                          </tr>
                       </thead>
                       <tbody>
                         {myMessages.map((msg) => (
                           <tr key={msg.id} className="border-b border-[#f0f0f1] hover:bg-[#f6f7f7] transition-colors">
                              <td className="px-4 py-4 align-top">
                                 <div className="text-xs font-semibold text-[#2271b1]">{msg.phone_number}</div>
                              </td>
                              <td className="px-4 py-4 align-top text-xs text-[#646970]">
                                 {msg.api_key_name || 'Dashboard session'}
                              </td>
                              <td className="px-4 py-4 text-sm text-[#3c434a] leading-relaxed max-w-xl">
                                 {msg.message}
                                 {msg.error_message && (
                                   <div className="mt-2 text-xs text-[#d63638]">{msg.error_message}</div>
                                 )}
                              </td>
                              <td className="px-4 py-4 align-top">
                                 <span className={`px-2 py-0.5 text-[9px] font-bold uppercase tracking-tighter border ${
                                   msg.status === 'SUCCESS'
                                     ? 'bg-[#edfaef] text-[#00a32a] border-[#00a32a]'
                                     : 'bg-[#fcf0f1] text-[#d63638] border-[#d63638]'
                                 }`}>
                                   {msg.status}
                                 </span>
                              </td>
                              <td className="px-4 py-4 text-[10px] font-semibold text-[#a7aaad] text-right">
                                 {new Date(msg.sent_at).toLocaleString()}
                              </td>
                           </tr>
                         ))}
                       </tbody>
                     </table>
                   ) : (
                     <div className="flex flex-col items-center justify-center py-20 opacity-40">
                        <History className="w-12 h-12 mb-4" />
                        <p className="text-sm font-medium">No messages have been transmitted through this user session yet.</p>
                     </div>
                   )}
                 </div>
               </div>
            </div>
          )}

          {activeTab === 'session-logs' && (
             <div className="max-w-5xl space-y-4">
               <div className="wp-card min-h-[500px] flex flex-col">
                  <div className="px-4 py-3 border-b border-[#dcdcde] bg-[#f6f7f7] flex items-center justify-between">
                     <h3 className="text-sm font-semibold">WhatsApp Session Log</h3>
                     <span className="text-[10px] font-bold text-[#a7aaad] uppercase tracking-widest">{sessionLogs.length} Events</span>
                  </div>
                  <div className="flex-1 p-0 overflow-y-auto custom-scrollbar">
                   {sessionLogs.length > 0 ? (
                      <table className="wp-list-table w-full text-left border-collapse">
                        <thead>
                           <tr className="bg-[#f6f7f7] border-b border-[#dcdcde]">
                             <th className="px-4 py-2 text-xs font-bold text-[#1d2327] uppercase">Event</th>
                             <th className="px-4 py-2 text-xs font-bold text-[#1d2327] uppercase">State</th>
                             <th className="px-4 py-2 text-xs font-bold text-[#1d2327] uppercase">Details</th>
                             <th className="px-4 py-2 text-xs font-bold text-[#1d2327] uppercase text-right">Timestamp</th>
                          </tr>
                       </thead>
                       <tbody>
                         {sessionLogs.map((log) => (
                           <tr key={log.id} className="border-b border-[#f0f0f1] hover:bg-[#f6f7f7] transition-colors">
                              <td className="px-4 py-4 align-top">
                                 <span className="text-xs font-semibold text-[#2271b1]">{String(log.event_type || '').replaceAll('_', ' ')}</span>
                               </td>
                              <td className="px-4 py-4 align-top">
                                 <span className={`px-2 py-0.5 text-[9px] font-bold uppercase tracking-tighter border ${
                                   log.status === 'CONNECTED' ? 'bg-[#edfaef] text-[#00a32a] border-[#00a32a]' :
                                   log.status === 'FAILED' ? 'bg-[#fcf0f1] text-[#d63638] border-[#d63638]' :
                                   log.status === 'INITIALIZING' || log.status === 'QUEUED' || log.status === 'AUTHENTICATED' || log.status === 'AWAITING_SCAN'
                                     ? 'bg-[#fcf9e8] text-[#dba617] border-[#dba617]'
                                     : 'bg-[#f6f7f7] text-[#646970] border-[#dcdcde]'
                                 }`}>
                                   {log.status}
                                 </span>
                              </td>
                              <td className="px-4 py-4 text-sm text-[#3c434a] leading-relaxed max-w-xl">
                                 {log.details || 'No additional details recorded.'}
                               </td>
                               <td className="px-4 py-4 text-[10px] font-semibold text-[#a7aaad] text-right">
                                 {new Date(log.created_at).toLocaleString()}
                               </td>
                            </tr>
                         ))}
                       </tbody>
                     </table>
                   ) : (
                     <div className="flex flex-col items-center justify-center py-20 opacity-40">
                        <Activity className="w-12 h-12 mb-4" />
                        <p className="text-sm font-medium">No WhatsApp session events recorded for this user.</p>
                     </div>
                   )}
                 </div>
               </div>
             </div>
          )}
          {activeTab === 'forms' && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-medium text-[#1d2327]">Contact Forms</h3>
                <button
                  onClick={() => {
                    setNewForm({
                      title: '',
                      description: '',
                      target_phone: userData?.phone_number || '',
                      fields: [
                        { label: 'Name', name: 'name', type: 'text', required: true },
                        { label: 'Email', name: 'email', type: 'email', required: true },
                        { label: 'Message', name: 'message', type: 'textarea', required: true }
                      ]
                    });
                    setShowCreateFormModal(true);
                  }}
                  className="wp-button-primary flex items-center gap-1"
                >
                  <Plus className="w-4 h-4" /> Create Contact Form
                </button>
              </div>

              {forms.length > 0 ? (
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {forms.map(form => {
                    const fields = Array.isArray(form.fields) ? form.fields : [];
                    return (
                      <div key={form.id} className="wp-card flex flex-col h-full hover:border-[#2271b1] transition-all group">
                        <div className="p-4 border-b border-[#f0f0f1] bg-[#f6f7f7]/50 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <FileText className="w-4 h-4 text-[#2271b1]" />
                            <span className="text-[10px] font-bold text-[#a7aaad] uppercase tracking-wider">
                              {fields.length} Fields
                            </span>
                          </div>
                          <div className="flex gap-1.5 items-center">
                            {form.otp_enabled && (
                              <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 bg-blue-50 text-blue-600 border border-blue-200 rounded-sm">
                                OTP
                              </span>
                            )}
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 border rounded-sm ${form.is_active ? 'bg-[#edfaef] text-[#00a32a] border-[#00a32a]' : 'bg-[#fcf0f1] text-[#d63638] border-[#d63638]'}`}>
                              {form.is_active ? 'Active' : 'Inactive'}
                            </span>
                          </div>
                        </div>
                        <div className="p-5 flex-1 flex flex-col justify-between">
                          <div>
                            <h4 className="text-base font-semibold text-[#1d2327] mb-2 group-hover:text-[#2271b1] transition-colors">
                              {form.title}
                            </h4>
                            {form.description && (
                              <p className="text-xs text-[#646970] line-clamp-3 mb-4 italic">
                                {form.description}
                              </p>
                            )}
                            <div className="space-y-1 mb-4">
                              <div className="text-[10px] font-bold text-[#a7aaad] uppercase tracking-wider">Target Phone:</div>
                              <div className="text-xs font-semibold text-gray-700">{form.target_phone}</div>
                            </div>
                            
                            <div className="space-y-1 mb-4">
                              <div className="text-[10px] font-bold text-[#a7aaad] uppercase tracking-wider">Fields:</div>
                              <div className="flex flex-wrap gap-1 mt-1">
                                {fields.map((f, i) => (
                                  <span key={i} className="text-[10px] bg-[#f6f7f7] border border-[#dcdcde] px-1.5 py-0.5 rounded-sm text-[#3c434a] font-medium">
                                    {f.label || f.name}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div className="pt-4 border-t border-[#f0f0f1] space-y-2">
                            <button
                              onClick={() => viewSubmissions(form)}
                              className="w-full wp-button-primary flex items-center justify-center gap-1.5"
                            >
                              <ClipboardList className="w-4 h-4" />
                              View Submissions ({form.submission_count || 0})
                            </button>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                onClick={() => {
                                  setSelectedForm(form);
                                  setShowEmbedModal(true);
                                }}
                                className="wp-button-secondary text-[11px] py-1.5 flex items-center justify-center gap-1"
                              >
                                <Link className="w-3.5 h-3.5" /> Embed Code
                              </button>
                              <button
                                onClick={() => deleteForm(form.id)}
                                className="wp-button-secondary text-[11px] py-1.5 border-[#d63638] text-[#d63638] hover:bg-[#fcf0f1] flex items-center justify-center gap-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Delete
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="wp-card p-20 flex flex-col items-center justify-center text-center opacity-40">
                  <FileText className="w-12 h-12 mb-4 text-[#a7aaad]" />
                  <h4 className="text-sm font-bold uppercase">No Contact Forms</h4>
                  <p className="text-xs max-w-xs mt-2">Create your first website embeddable contact form and receive submissions on WhatsApp.</p>
                </div>
              )}
            </div>
          )}

          {activeTab === 'polls' && (
            <div className="space-y-6">
               <div className="flex items-center justify-between">
                  <h3 className="text-xl font-medium text-[#1d2327]">Community Polls</h3>
                  {canCreateCommunityPolls && (
                    <button onClick={() => setShowCreatePoll(true)} className="wp-button-primary flex items-center gap-1">
                      <Plus className="w-4 h-4" /> Create New Poll
                    </button>
                  )}
               </div>

               {polls.length > 0 ? (
                 <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {polls.map(poll => (
                      <div key={poll.id} className="wp-card flex flex-col h-full hover:border-[#2271b1] transition-all group">
                         <div className="p-4 border-b border-[#f0f0f1] bg-[#f6f7f7]/50 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                               <BarChart2 className={`w-4 h-4 ${poll.type === 'ELECTION' ? 'text-[#8b5cf6]' : 'text-[#2271b1]'}`} />
                               <span className="text-[10px] font-bold text-[#a7aaad] uppercase tracking-wider">{poll.type}</span>
                            </div>
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 border rounded-sm ${poll.status === 'OPEN' ? 'bg-[#edfaef] text-[#00a32a] border-[#00a32a]' : 'bg-[#fcf0f1] text-[#d63638] border-[#d63638]'}`}>
                               {poll.status}
                            </span>
                         </div>
                         <div className="p-5 flex-1 flex flex-col">
                            <h4 className="text-base font-semibold text-[#1d2327] mb-2 group-hover:text-[#2271b1] transition-colors">{poll.title}</h4>
                            <p className="text-xs text-[#646970] line-clamp-3 mb-4 flex-1 italic">{poll.description}</p>
                            
                            <div className="space-y-1 mb-4">
                               <div className="flex items-center gap-2 text-[10px] text-[#a7aaad] font-bold">
                                  <Clock className="w-3 h-3" /> START: {poll.starts_at ? new Date(poll.starts_at).toLocaleString() : 'LIVE'}
                               </div>
                               {poll.ends_at && (
                                 <div className="flex items-center gap-2 text-[10px] text-[#a7aaad] font-bold">
                                    <Clock className="w-3 h-3" /> END: {new Date(poll.ends_at).toLocaleString()}
                                 </div>
                               )}
                            </div>

                            <div className="pt-4 border-t border-[#f0f0f1] space-y-2">
                               <button 
                                 onClick={() => { setSelectedPoll(poll); setVotingData(prev => ({ ...prev, pollId: poll.id, phone_number: '' })); }}
                                 className="w-full wp-button-primary"
                               >
                                 Participate
                               </button>
                               <div className="grid grid-cols-2 gap-2">
                                  <button onClick={() => handleViewAdvancedResults(poll.id)} className="wp-button-secondary text-[10px] py-1">Results</button>
                                  {(userData?.id === poll.creator_id || userData?.roles?.includes('Admin') || userData?.roles?.includes('SuperAdmin')) && (
                                    <div className="flex gap-1">
                                      <button onClick={() => copyPollLink(poll.id)} className="wp-button-secondary text-[10px] py-1 flex-1" title="Copy Link"><Link className="w-3 h-3 mx-auto" /></button>
                                      <button onClick={() => handleEditPoll(poll)} className="wp-button-secondary text-[10px] py-1 flex-1" title="Edit"><Edit2 className="w-3 h-3 mx-auto" /></button>
                                      <button onClick={() => handleDeletePoll(poll.id)} className="wp-button-secondary text-[10px] py-1 flex-1 border-[#d63638] text-[#d63638] hover:bg-[#fcf0f1]" title="Delete"><Trash2 className="w-3 h-3 mx-auto" /></button>
                                    </div>
                                  )}
                               </div>
                            </div>
                         </div>
                      </div>
                    ))}
                 </div>
               ) : (
                 <div className="wp-card p-20 flex flex-col items-center justify-center text-center opacity-40">
                    <BarChart2 className="w-12 h-12 mb-4" />
                    <h4 className="text-sm font-bold uppercase">No Active Polls</h4>
                    <p className="text-xs max-w-xs mt-2">Check back later or initialize a new unit if authorized.</p>
                 </div>
               )}
            </div>
          )}

          {/* POLL RESULTS DETAIL MODAL */}
          <Modal
            isOpen={!!viewingResultsId}
            onClose={() => { setViewingResultsId(null); setAdvancedResults(null); }}
            title="Poll Results"
            subtitle={advancedResults?.poll?.title}
            maxWidth="max-w-3xl"
          >
            {advancedResults && (
              <div className="space-y-6">
                <div className="bg-[#f6f7f7] p-6 border border-[#dcdcde] flex flex-col md:flex-row gap-6 items-center">
                   <div className="flex-1 text-center md:text-left">
                      <p className="text-[10px] font-bold text-[#a7aaad] uppercase tracking-[0.2em] mb-1">Total Votes</p>
                      <h4 className="text-4xl font-bold text-[#1d2327]">{advancedResults.totalVotes}</h4>
                      <p className="text-xs text-[#646970] mt-4 italic">{advancedResults.poll?.description}</p>
                   </div>
                   <div className="w-[200px] h-[200px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={advancedResults.results.map(r => ({ name: r.name || r.option_selected, value: parseInt(r.votes) }))}
                            cx="50%"
                            cy="50%"
                            innerRadius={50}
                            outerRadius={70}
                            paddingAngle={2}
                            dataKey="value"
                          >
                            {advancedResults.results.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={['#2271b1', '#d63638', '#00a32a', '#dba617', '#72aee6'][index % 5]} />
                            ))}
                          </Pie>
                          <Tooltip contentStyle={{ fontSize: '12px', border: '1px solid #dcdcde' }} />
                        </PieChart>
                      </ResponsiveContainer>
                   </div>
                </div>

                <div className="space-y-2">
                   <h4 className="text-xs font-bold text-[#1d2327] uppercase mb-4">Node Breakdown</h4>
                   <div className="border border-[#dcdcde]">
                      {advancedResults.results.map((r, i) => (
                        <div key={i} className={`p-3 flex items-center justify-between text-sm ${i % 2 === 0 ? 'bg-white' : 'bg-[#f6f7f7]'} border-b border-[#dcdcde] last:border-0`}>
                           <div className="flex items-center gap-3">
                              <span className="w-5 h-5 bg-[#dcdcde] text-[#1d2327] rounded-sm flex items-center justify-center text-[10px] font-bold">{i+1}</span>
                              <span className="font-semibold">{r.name || r.option_selected}</span>
                           </div>
                           <div className="flex items-center gap-4">
                              <span className="font-bold text-[#2271b1]">{r.votes} Votes</span>
                              <span className="text-[10px] text-[#a7aaad] font-bold">({advancedResults.totalVotes > 0 ? ((r.votes/advancedResults.totalVotes)*100).toFixed(1) : 0}%)</span>
                           </div>
                        </div>
                      ))}
                   </div>
                </div>
              </div>
            )}
          </Modal>

          {/* CREATE POLL MODAL */}
          <Modal
            isOpen={showCreatePoll}
            onClose={() => setShowCreatePoll(false)}
            title="Create New Poll"
            error={error}
            successMessage={successMessage}
          >
            <form onSubmit={handleCreatePoll} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#1d2327]">Poll Title</label>
                  <input type="text" required className="w-full wp-input" value={newPoll.title} onChange={(e) => setNewPoll({...newPoll, title: e.target.value})} placeholder="e.g., Executive Election 2026" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#1d2327]">Target Group</label>
                  <select 
                    className="w-full wp-input" 
                    value={newPoll.group_id} 
                    onChange={(e) => setNewPoll({...newPoll, group_id: e.target.value})}
                    required={!isAdminUser}
                  >
                    <option value="">Global (No Link)</option>
                    {myGroups.filter(g => g.my_role === 'ADMIN' || isAdminUser).map(g => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#1d2327]">Context / Instructions</label>
                <textarea required className="w-full wp-input min-h-[80px] resize-none" placeholder="Provide background information..." value={newPoll.description} onChange={(e) => setNewPoll({...newPoll, description: e.target.value})} />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#1d2327]">Operational Mode</label>
                  <select className="w-full wp-input" value={newPoll.type} onChange={(e) => setNewPoll({...newPoll, type: e.target.value})}>
                    <option value="GENERAL">General Decision</option>
                    <option value="ELECTION">Election / Candidate Mode</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#1d2327]">Access Protocol</label>
                  <select 
                    className="w-full wp-input" 
                    value={
                      newPoll.access_type === 'PUBLIC' ? 'PUBLIC' : 
                      newPoll.group_id ? `INTERNAL:${newPoll.group_id}` : 
                      newPoll.wa_jid ? `WHATSAPP:${newPoll.wa_jid}` : 'PUBLIC'
                    } 
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'PUBLIC') {
                        setNewPoll({...newPoll, access_type: 'PUBLIC', group_id: '', wa_jid: ''});
                      } else if (val.startsWith('INTERNAL:')) {
                        setNewPoll({...newPoll, access_type: 'CLOSED', group_id: val.split(':')[1], wa_jid: ''});
                      } else if (val.startsWith('WHATSAPP:')) {
                        setNewPoll({...newPoll, access_type: 'CLOSED', group_id: '', wa_jid: val.split(':')[1]});
                      }
                    }}
                  >
                    <option value="PUBLIC">🌍 PUBLIC (Open Access)</option>
                    <optgroup label="Internal Groups">
                      {myGroups.map(g => (
                        <option key={g.id} value={`INTERNAL:${g.id}`}>🏠 {g.name}</option>
                      ))}
                    </optgroup>
                    <optgroup label="WhatsApp Groups">
                      {waGroups.map(g => (
                        <option key={g.id?._serialized} value={`WHATSAPP:${g.id?._serialized}`}>💬 {g.name}</option>
                      ))}
                    </optgroup>
                  </select>
                </div>
              </div>

              {newPoll.type === 'GENERAL' ? (
                <div className="space-y-2 pt-2">
                  <label className="text-xs font-semibold text-[#1d2327]">Decision Options</label>
                  {newPoll.options.map((opt, i) => (
                    <div key={i} className="flex gap-1">
                      <input type="text" className="flex-1 wp-input" placeholder={`Option ${i+1}`} value={opt} onChange={(e) => {
                        const opts = [...newPoll.options];
                        opts[i] = e.target.value;
                        setNewPoll({...newPoll, options: opts});
                      }} />
                      {newPoll.options.length > 2 && (
                        <button type="button" onClick={() => setNewPoll({...newPoll, options: newPoll.options.filter((_, idx) => idx !== i)})} className="p-1 text-[#d63638] hover:bg-[#fcf0f1] border border-transparent"><X className="w-4 h-4" /></button>
                      )}
                    </div>
                  ))}
                  <button type="button" onClick={() => setNewPoll({...newPoll, options: [...newPoll.options, '']})} className="text-[10px] font-bold text-[#2271b1] hover:underline uppercase">+ Add Selection Node</button>
                </div>
              ) : (
                <div className="space-y-4 pt-2 max-h-[250px] overflow-y-auto pr-2 custom-scrollbar">
                  <label className="text-xs font-semibold text-[#1d2327]">Candidate Profiles</label>
                  {newPoll.candidates.map((cand, i) => (
                    <div key={i} className="p-3 bg-[#f6f7f7] border border-[#dcdcde] space-y-2 relative">
                      <button type="button" onClick={() => setNewPoll({...newPoll, candidates: newPoll.candidates.filter((_, idx) => idx !== i)})} className="absolute top-1 right-1 p-0.5 text-[#d63638] hover:bg-white rounded"><X className="w-3 h-3" /></button>
                      <div className="grid grid-cols-2 gap-2">
                        <input type="text" placeholder="Name" className="wp-input" value={cand.name} onChange={(e) => {
                          const cands = [...newPoll.candidates];
                          cands[i].name = e.target.value;
                          setNewPoll({...newPoll, candidates: cands});
                        }} />
                        <input type="url" placeholder="Photo Link" className="wp-input" value={cand.photo_url} onChange={(e) => {
                          const cands = [...newPoll.candidates];
                          cands[i].photo_url = e.target.value;
                          setNewPoll({...newPoll, candidates: cands});
                        }} />
                      </div>
                      <textarea placeholder="Manifesto..." rows="2" className="w-full wp-input resize-none" value={cand.manifesto} onChange={(e) => {
                        const cands = [...newPoll.candidates];
                        cands[i].manifesto = e.target.value;
                        setNewPoll({...newPoll, candidates: cands});
                      }} />
                    </div>
                  ))}
                  <button type="button" onClick={() => setNewPoll({...newPoll, candidates: [...newPoll.candidates, { name: '', photo_url: '', manifesto: '', biography: '' }]})} className="text-[10px] font-bold text-[#2271b1] hover:underline uppercase">+ Add Candidate Node</button>
                </div>
              )}

              <div className="pt-4 flex justify-end">
                <button type="submit" disabled={actionLoading} className="wp-button-primary px-8">Create Poll</button>
              </div>
            </form>
          </Modal>

          {/* VOTE MODAL */}
          <Modal
            isOpen={!!selectedPoll}
            onClose={() => { setSelectedPoll(null); setVoteOtpSent(false); }}
            title={selectedPoll?.title}
            subtitle={`Access: ${selectedPoll?.access_type}`}
            error={error}
            successMessage={successMessage}
          >
            <div className="space-y-6">
              <div className="p-4 bg-[#f6f7f7] border border-[#dcdcde] text-sm italic">
                {selectedPoll?.description}
              </div>

              {!voteOtpSent ? (
                <div className="py-4 space-y-4">
                  <h3 className="text-sm font-semibold text-center">OTP Verification</h3>
                  <div className="flex flex-col gap-3 max-w-sm mx-auto">
                    <div className="flex gap-1">
                      <input type="tel" disabled={voteNeedsConfirmation} className="flex-1 wp-input text-center font-bold" placeholder="Mobile Number" value={votingData.phone_number} onChange={(e) => setVotingData({...votingData, phone_number: e.target.value})} />
                      {!voteNeedsConfirmation && (
                        <button onClick={() => handleRequestVoteOtp(false)} disabled={actionLoading || !votingData.phone_number} className="wp-button-primary">Get OTP</button>
                      )}
                    </div>
                    {voteNeedsConfirmation && (
                      <div className="flex gap-2 animate-in slide-in-from-top-1">
                        <button onClick={() => handleRequestVoteOtp(true)} disabled={actionLoading} className="flex-1 wp-button-primary">View My Vote</button>
                        <button onClick={() => { setVoteNeedsConfirmation(false); setSuccessMessage(''); }} disabled={actionLoading} className="wp-button-secondary">Cancel</button>
                      </div>
                    )}
                  </div>
                  <div className="p-3 bg-[#fcf9e8] border border-[#dba617] text-[#1d2327] text-[10px] font-medium leading-relaxed">
                    Identity validation via WhatsApp Identity Protocol required for decision submission.
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                   {!isViewingVote && (
                    <div className="grid gap-2 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                      {selectedPoll.type === 'GENERAL' ? (
                        selectedPoll.options?.map(opt => (
                          <button key={opt} onClick={() => setVotingData({...votingData, option_selected: opt, candidate_id: null})} className={`p-3 border text-left flex items-center justify-between transition-all ${votingData.option_selected === opt ? 'bg-[#f6f7f7] border-[#2271b1] ring-1 ring-[#2271b1]' : 'bg-white border-[#dcdcde] hover:bg-[#f6f7f7]'}`}>
                            <span className="text-sm font-semibold">{opt}</span>
                            <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${votingData.option_selected === opt ? 'border-[#2271b1]' : 'border-[#dcdcde]'}`}>
                              {votingData.option_selected === opt && <div className="w-2 h-2 bg-[#2271b1] rounded-full"></div>}
                            </div>
                          </button>
                        ))
                      ) : (
                        selectedPoll.candidates?.map(cand => (
                          <button key={cand.id} onClick={() => setVotingData({...votingData, candidate_id: cand.id, option_selected: null})} className={`p-3 border text-left flex gap-4 transition-all ${votingData.candidate_id === cand.id ? 'bg-[#f6f7f7] border-[#2271b1] ring-1 ring-[#2271b1]' : 'bg-white border-[#dcdcde] hover:bg-[#f6f7f7]'}`}>
                            <div className="w-12 h-12 bg-[#f0f0f1] border border-[#dcdcde] flex-shrink-0">
                               {cand.photo_url ? <img src={cand.photo_url} alt="" className="w-full h-full object-cover" /> : <User className="w-full h-full p-3 text-[#a7aaad]" />}
                            </div>
                            <div className="flex-1 min-w-0">
                               <h5 className="text-xs font-bold text-[#1d2327] truncate mb-1 uppercase">{cand.name}</h5>
                               <p className="text-[10px] text-[#646970] line-clamp-2 leading-tight italic">{cand.manifesto}</p>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  )}

                  <div className="pt-4 border-t border-[#dcdcde] space-y-4">
                    <div className="flex flex-col gap-2 max-w-xs mx-auto">
                      <label className="text-[10px] font-bold text-[#a7aaad] uppercase tracking-widest text-center">Enter OTP</label>
                      <div className="flex gap-1">
                        <input type="text" maxLength="6" className="flex-1 wp-input text-center font-bold tracking-widest" placeholder="000000" value={votingData.otp} onChange={(e) => setVotingData({...votingData, otp: e.target.value})} />
                        <button onClick={handleVerifyAndVote} disabled={actionLoading || votingData.otp.length !== 6} className="wp-button-primary">Finalize</button>
                      </div>
                    </div>
                    <button onClick={() => { setVoteOtpSent(false); setVotingData({...votingData, otp: ''}); }} className="w-full text-[10px] text-[#2271b1] font-bold hover:underline">WRONG NUMBER? GO BACK</button>
                  </div>
                </div>
              )}
            </div>
          </Modal>

          <APIEndpointModal
            isOpen={!!activeEndpoint}
            endpoint={activeEndpoint}
            onClose={() => {
              setActiveEndpoint(null);
              setApiTestResult(null);
            }}
            onTest={handleTestEndpoint}
            loading={apiTestLoading}
            result={apiTestResult}
            settings={[{ key: 'vite_api_base_url', value: publicConfig?.VITE_API_BASE_URL || '' }]}
            messagingApiKeys={ownApiKeys}
          />

          {/* EDIT PROFILE MODAL */}
          <Modal
            isOpen={isEditingProfile}
            onClose={() => setIsEditingProfile(false)}
            title="Edit Profile"
            error={error}
            successMessage={successMessage}
          >
            <form onSubmit={handleUpdateProfile} className="space-y-4">
               <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#1d2327]">Full Legal Name</label>
                    <input type="text" required className="w-full wp-input" value={editForm.name} onChange={(e) => setEditForm({...editForm, name: e.target.value})} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#1d2327]">Postal Pincode</label>
                    <input type="text" className="w-full wp-input" value={editForm.pincode} onChange={(e) => setEditForm({...editForm, pincode: e.target.value})} />
                  </div>
               </div>
               <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#1d2327]">Residential Address</label>
                  <textarea rows="2" className="w-full wp-input resize-none" value={editForm.address} onChange={(e) => setEditForm({...editForm, address: e.target.value})} />
               </div>
               <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#1d2327]">Country</label>
                    <input type="text" className="w-full wp-input" value={editForm.country} onChange={(e) => setEditForm({...editForm, country: e.target.value})} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#1d2327]">State</label>
                    <input type="text" className="w-full wp-input" value={editForm.state} onChange={(e) => setEditForm({...editForm, state: e.target.value})} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#1d2327]">District</label>
                    <input type="text" className="w-full wp-input" value={editForm.district} onChange={(e) => setEditForm({...editForm, district: e.target.value})} />
                  </div>
               </div>
               <div className="pt-4 flex justify-end gap-2">
                  <button type="button" onClick={() => setIsEditingProfile(false)} className="wp-button-secondary">Cancel</button>
                  <button type="submit" disabled={actionLoading} className="wp-button-primary px-8">Update Profile</button>
               </div>
            </form>
          </Modal>

          {/* EDIT PHONE MODAL */}
          <Modal
            isOpen={isEditingPhone}
            onClose={() => setIsEditingPhone(false)}
            title="Update Phone"
            error={error}
            successMessage={successMessage}
          >
            <div className="space-y-6">
               {!phoneOtpSent ? (
                 <div className="space-y-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#1d2327]">New WhatsApp Number</label>
                      <input type="tel" className="w-full wp-input" placeholder="91XXXXXXXXXX" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
                    </div>
                    <button onClick={handleRequestPhoneOtp} disabled={actionLoading || !newPhone} className="w-full wp-button-primary py-2">Get Verification Code</button>
                 </div>
               ) : (
                 <div className="space-y-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#1d2327] text-center block">Enter Code sent to WhatsApp</label>
                      <input type="text" maxLength="6" className="w-full wp-input text-center font-bold tracking-widest text-xl" placeholder="000000" value={phoneOtp} onChange={(e) => setPhoneOtp(e.target.value)} />
                    </div>
                    <button onClick={handleVerifyPhone} disabled={actionLoading || phoneOtp.length !== 6} className="w-full wp-button-primary py-2">Verify & Commit</button>
                 </div>
               )}
            </div>
          </Modal>

          {/* CHANGE PASSWORD MODAL */}
          <Modal
            isOpen={isChangingPassword}
            onClose={() => setIsChangingPassword(false)}
            title="Change Password"
            error={error}
            successMessage={successMessage}
          >
             <div className="space-y-6">
                {!passOtpSent ? (
                  <div className="space-y-4">
                     <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#1d2327]">New Password</label>
                        <input type="password" underline="false" className="w-full wp-input" value={passwords.new} onChange={(e) => setPasswords({...passwords, new: e.target.value})} />
                     </div>
                     <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#1d2327]">Confirm New Password</label>
                        <input type="password" underline="false" className="w-full wp-input" value={passwords.confirm} onChange={(e) => setPasswords({...passwords, confirm: e.target.value})} />
                     </div>
                     <button onClick={handleRequestPasswordOtp} disabled={actionLoading || !passwords.new} className="w-full wp-button-primary py-2">Initialize Update</button>
                  </div>
                ) : (
                  <div className="space-y-4">
                     <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#1d2327] text-center block">Enter OTP</label>
                        <input type="text" maxLength="6" className="w-full wp-input text-center font-bold tracking-widest text-xl" placeholder="000000" value={passOtp} onChange={(e) => setPassOtp(e.target.value)} />
                     </div>
                     <button onClick={handleVerifyPassword} disabled={actionLoading || passOtp.length !== 6} className="w-full wp-button-primary py-2">Confirm & Reset</button>
                  </div>
                )}
             </div>
          </Modal>

          {/* WHATSAPP DELETE CONFIRMATION MODAL */}
          <Modal
            isOpen={showDeleteModal}
            onClose={() => setShowDeleteModal(false)}
            title={`Delete WhatsApp ${deleteContext.entityType === 'group' ? 'Group' : 'Channel'}`}
            subtitle={`Action targets: ${deleteContext.name}`}
          >
            <div className="space-y-6">
              {!deleteContext.otpSent ? (
                <div className="space-y-4">
                  <p className="text-sm text-[#646970]">Deleting this entity is permanent. You must verify this action via OTP sent to your WhatsApp.</p>
                  <button onClick={handleRequestWaDeleteOtp} disabled={waActionLoading} className="w-full wp-button-primary py-2">
                    {waActionLoading ? <RefreshCw className="w-4 h-4 animate-spin mx-auto" /> : 'Request Verification OTP'}
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#1d2327] text-center block">Enter Deletion OTP</label>
                    <input type="text" maxLength="6" className="w-full wp-input text-center font-bold tracking-widest text-xl" placeholder="000000" value={deleteContext.otp} onChange={(e) => setDeleteContext({...deleteContext, otp: e.target.value})} />
                  </div>
                  <button onClick={handleConfirmWaDelete} disabled={waActionLoading || deleteContext.otp.length !== 6} className="w-full wp-button-primary py-2 bg-[#d63638] border-[#d63638] hover:bg-[#b32d2e]">
                    Confirm Permanent Deletion
                  </button>
                </div>
              )}
            </div>
          </Modal>

          {/* WHATSAPP GROUP ADMINISTRATION MODAL */}
          <Modal
            isOpen={showGroupManage}
            onClose={() => setShowGroupManage(false)}
            title="WhatsApp Group Administration"
            subtitle={`Managing: ${managingGroup?.name}`}
            maxWidth="max-w-4xl"
          >
            <div className="space-y-8">
              {/* Join Requests */}
              {joinRequests.length > 0 && (
                <div className="space-y-4">
                  <h3 className="text-xs font-bold text-[#dba617] uppercase tracking-widest border-l-2 border-[#dba617] pl-2">Pending Join Requests</h3>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {joinRequests.map(req => (
                      <div key={req.id._serialized} className="p-3 bg-[#fcf9e8] border border-[#dba617] flex items-center justify-between">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1d2327] truncate">{req.name || req.id.user}</p>
                          <p className="text-[9px] font-mono text-[#646970]">+{req.id.user}</p>
                        </div>
                        <div className="flex gap-1">
                          <button onClick={() => handleApproveJoin(req.id._serialized)} className="p-1 bg-[#00a32a] text-white rounded-sm hover:bg-[#008a20]"><CheckCircle className="w-3.5 h-3.5" /></button>
                          <button onClick={() => handleRejectJoin(req.id._serialized)} className="p-1 bg-[#d63638] text-white rounded-sm hover:bg-[#b32d2e]"><X className="w-3.5 h-3.5" /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Participant Registry */}
              <div className="space-y-4">
                <h3 className="text-xs font-bold text-[#2271b1] uppercase tracking-widest border-l-2 border-[#2271b1] pl-2">Participant Registry</h3>
                <div className="border border-[#dcdcde] bg-[#f6f7f7] max-h-[400px] overflow-y-auto custom-scrollbar">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#f0f0f1] border-b border-[#dcdcde] sticky top-0 z-10">
                        <th className="px-4 py-2 text-[10px] font-bold text-[#1d2327] uppercase tracking-tighter">Identity</th>
                        <th className="px-4 py-2 text-[10px] font-bold text-[#1d2327] uppercase tracking-tighter text-right">Operational Control</th>
                      </tr>
                    </thead>
                    <tbody>
                      {managingGroup?.metadata?.participants?.map(p => (
                        <tr key={p.id._serialized} className="bg-white border-b border-[#f0f0f1] hover:bg-[#fcfcfc] group">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 bg-[#f6f7f7] border border-[#dcdcde] flex items-center justify-center font-bold text-xs">
                                {p.profilePic ? <img src={p.profilePic} className="w-full h-full object-cover" /> : (p.name?.[0] || 'U')}
                              </div>
                              <div>
                                <p className="text-xs font-bold text-[#1d2327]">
                                  {p.name}
                                  {p.pushname && p.pushname !== p.name && (
                                    <span className="ml-2 text-[9px] font-normal text-[#646970]">(@{p.pushname})</span>
                                  )}
                                </p>
                                <div className="flex items-center gap-2">
                                  <span className={`text-[8px] font-bold uppercase px-1 py-0.5 border ${p.isAdmin ? 'bg-[#fcf9e8] text-[#dba617] border-[#dba617]' : 'bg-[#f6f7f7] text-[#646970] border-[#dcdcde]'}`}>{p.isAdmin ? 'Admin' : 'Participant'}</span>
                                  <span className="text-[9px] font-mono text-[#a7aaad]">+{p.phoneNumber || p.id.user}</span>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                              {p.isAdmin ? (
                                <button onClick={() => handleDemoteAdmin(p.id._serialized)} className="px-2 py-1 bg-[#f0f0f1] text-[#1d2327] border border-[#dcdcde] text-[9px] font-bold uppercase hover:bg-[#dcdcde]" title="Demote">Demote</button>
                              ) : (
                                <button onClick={() => handlePromoteAdmin(p.id._serialized)} className="px-2 py-1 bg-[#2271b1] text-white border border-[#135e96] text-[9px] font-bold uppercase hover:bg-[#135e96]" title="Promote">Promote</button>
                              )}
                              <button onClick={() => handleRemoveParticipant(p.id._serialized)} className="px-2 py-1 bg-white text-[#d63638] border border-[#d63638] text-[9px] font-bold uppercase hover:bg-[#fcf0f1]" title="Remove">Expel</button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </Modal>

          {/* DIRECT MESSAGE MODAL */}
          <Modal
            isOpen={showDirectMessage}
            onClose={() => setShowDirectMessage(false)}
            title={`Direct Transmission to ${directMessageTarget?.name}`}
            subtitle={`Target type: ${directMessageTarget?.type}`}
          >
            <form onSubmit={handleSendDirectMessage} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#1d2327]">Message Text</label>
                <textarea rows="4" className="w-full wp-input resize-none" placeholder="Enter message text..." value={directMessageText} onChange={(e) => setDirectMessageText(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#1d2327]">Media Attachment URL (Optional)</label>
                <input type="text" className="w-full wp-input font-mono text-xs" placeholder="https://..." value={directMessageMedia.url} onChange={(e) => setDirectMessageMedia({ ...directMessageMedia, url: e.target.value })} />
              </div>
              <button type="submit" disabled={waActionLoading} className="w-full wp-button-primary py-2.5">
                {waActionLoading ? <RefreshCw className="w-4 h-4 animate-spin mx-auto" /> : 'Send Message'}
              </button>
            </form>
          </Modal>

          {/* POLL MODAL */}
          <Modal
            isOpen={showPollModal}
            onClose={() => setShowPollModal(false)}
            title="Create WhatsApp Poll"
            subtitle={`Poll will be transmitted to: ${directMessageTarget?.name}`}
          >
            <form onSubmit={handleSendPoll} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#1d2327]">Question</label>
                <input type="text" name="question" required className="w-full wp-input font-medium" placeholder="E.g., What is your preference?" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#1d2327]">Option 1</label>
                  <input type="text" name="opt1" required className="w-full wp-input" placeholder="Option 1" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#1d2327]">Option 2</label>
                  <input type="text" name="opt2" required className="w-full wp-input" placeholder="Option 2" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#1d2327]">Option 3 (Optional)</label>
                  <input type="text" name="opt3" className="w-full wp-input" placeholder="Option 3" />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#1d2327]">Option 4 (Optional)</label>
                  <input type="text" name="opt4" className="w-full wp-input" placeholder="Option 4" />
                </div>
              </div>
              <button type="submit" disabled={waActionLoading} className="w-full wp-button-primary py-2.5">
                {waActionLoading ? <RefreshCw className="w-4 h-4 animate-spin mx-auto" /> : 'Launch Poll'}
              </button>
            </form>
          </Modal>

          {/* CREATE FORM MODAL */}
          <Modal
            isOpen={showCreateFormModal}
            onClose={() => setShowCreateFormModal(false)}
            title="Create Contact Form"
            subtitle="Design a custom contact form that can be embedded on websites. Submissions will notify you via WhatsApp."
            maxWidth="max-w-xl"
          >
            <form onSubmit={handleCreateForm} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#1d2327]">Form Title</label>
                <input
                  type="text"
                  required
                  className="w-full wp-input text-gray-900"
                  placeholder="e.g. Website Contact Form"
                  value={newForm.title}
                  onChange={(e) => setNewForm({ ...newForm, title: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#1d2327]">Description (Optional)</label>
                <textarea
                  rows="2"
                  className="w-full wp-input text-gray-900 resize-none"
                  placeholder="e.g. Drop us a message and we'll get back to you shortly."
                  value={newForm.description}
                  onChange={(e) => setNewForm({ ...newForm, description: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#1d2327]">Target Notification Phone Number</label>
                <input
                  type="text"
                  required
                  className="w-full wp-input text-gray-900"
                  placeholder="e.g. 1234567890"
                  value={newForm.target_phone}
                  onChange={(e) => setNewForm({ ...newForm, target_phone: e.target.value })}
                />
                <p className="text-[10px] text-[#646970] italic">Submissions will trigger a WhatsApp notification to this number.</p>
              </div>

              <div className="flex items-center gap-2 pt-1 pb-2">
                <input
                  type="checkbox"
                  id="form-otp-enabled"
                  className="rounded border-gray-300 text-[#2271b1] focus:ring-[#2271b1]"
                  checked={newForm.otp_enabled}
                  onChange={(e) => setNewForm({ ...newForm, otp_enabled: e.target.checked })}
                />
                <label htmlFor="form-otp-enabled" className="text-xs font-semibold text-[#1d2327] cursor-pointer select-none">
                  Require OTP Verification on Submission
                </label>
              </div>

              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between border-b border-[#f0f0f1] pb-1.5">
                  <span className="text-xs font-bold text-[#1d2327] uppercase">Form Fields</span>
                  <button
                    type="button"
                    onClick={() => {
                      setNewForm({
                        ...newForm,
                        fields: [...newForm.fields, { label: '', name: '', type: 'text', required: false }]
                      });
                    }}
                    className="wp-button-secondary text-[11px] py-1 flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Field
                  </button>
                </div>

                <div className="space-y-2 max-h-[200px] overflow-y-auto pr-1">
                  {newForm.fields.map((field, idx) => (
                    <div key={idx} className="flex gap-2 items-end border border-gray-100 p-2.5 bg-gray-50/50 rounded-sm">
                      <div className="flex-1 flex flex-col gap-0.5">
                        <label className="text-[9px] font-bold text-[#646970] uppercase">Label</label>
                        <input
                          type="text"
                          required
                          value={field.label}
                          onChange={(e) => {
                            const label = e.target.value;
                            const name = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
                            const updated = [...newForm.fields];
                            updated[idx] = { ...updated[idx], label, name };
                            setNewForm({ ...newForm, fields: updated });
                          }}
                          className="wp-input text-gray-900 text-xs"
                          placeholder="Field Label"
                        />
                      </div>
                      <div className="w-24 flex flex-col gap-0.5">
                        <label className="text-[9px] font-bold text-[#646970] uppercase">Type</label>
                        <select
                          value={field.type}
                          onChange={(e) => {
                            const updated = [...newForm.fields];
                            updated[idx] = { ...updated[idx], type: e.target.value };
                            setNewForm({ ...newForm, fields: updated });
                          }}
                          className="wp-input h-[30px] bg-white border border-[#8c8f94] py-0 text-xs text-gray-900"
                        >
                          <option value="text">Text</option>
                          <option value="email">Email</option>
                          <option value="textarea">Paragraph</option>
                          <option value="tel">Phone</option>
                          <option value="number">Number</option>
                        </select>
                      </div>
                      <div className="flex items-center gap-1.5 mb-1.5">
                        <input
                          type="checkbox"
                          id={`req-${idx}`}
                          checked={field.required}
                          onChange={(e) => {
                            const updated = [...newForm.fields];
                            updated[idx] = { ...updated[idx], required: e.target.checked };
                            setNewForm({ ...newForm, fields: updated });
                          }}
                          className="rounded border-[#8c8f94] text-[#2271b1] focus:ring-[#2271b1]"
                        />
                        <label htmlFor={`req-${idx}`} className="text-[11px] font-semibold text-[#3c434a] select-none">Req</label>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const updated = newForm.fields.filter((_, fIdx) => fIdx !== idx);
                          setNewForm({ ...newForm, fields: updated });
                        }}
                        className="p-1 mb-1 text-rose-500 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded transition-all"
                        title="Remove Field"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <button type="submit" className="w-full wp-button-primary py-2.5 mt-2">
                Generate Contact Form
              </button>
            </form>
          </Modal>

          {/* VIEW SUBMISSIONS MODAL */}
          <Modal
            isOpen={showSubmissionsModal}
            onClose={() => setShowSubmissionsModal(false)}
            title="Form Submissions"
            subtitle={selectedForm?.title}
            maxWidth="max-w-2xl"
          >
            <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
              {submissions.length > 0 ? (
                submissions.map(sub => (
                  <div key={sub.id} className="border border-[#dcdcde] bg-[#f6f7f7]/30 p-4 rounded-sm animate-in fade-in duration-200">
                    <div className="flex items-center justify-between border-b border-[#f0f0f1] pb-2 mb-3">
                      <span className="text-[10px] font-bold text-[#a7aaad] uppercase">
                        Submitted: {new Date(sub.submitted_at).toLocaleString()}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                      {Object.entries(sub.data || {}).map(([key, val]) => {
                        const fieldDef = selectedForm?.fields?.find(f => f.name === key);
                        return (
                          <div key={key} className="flex flex-col gap-0.5">
                            <span className="text-[10px] font-bold text-[#646970] uppercase">
                              {fieldDef?.label || key}
                            </span>
                            <span className="text-gray-800 break-words whitespace-pre-wrap font-medium">
                              {val !== null && val !== undefined ? String(val) : '_'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-12 text-center text-gray-400 italic">No submissions received yet.</div>
              )}
            </div>
          </Modal>

          {/* EMBED CODE MODAL */}
          <Modal
            isOpen={showEmbedModal}
            onClose={() => setShowEmbedModal(false)}
            title="Embed Contact Form"
            subtitle={selectedForm?.title}
            maxWidth="max-w-2xl"
          >
            {selectedForm && (() => {
              const baseEmbedUrl = `${window.location.origin}/#/forms/embed/${selectedForm.uuid}`;
              const lightEmbedCode = `<iframe src="${baseEmbedUrl}" width="100%" height="450px" frameborder="0"></iframe>`;
              const darkEmbedCode = `<iframe src="${baseEmbedUrl}?theme=dark" width="100%" height="450px" frameborder="0"></iframe>`;

              const copyToClipboard = (text, msg) => {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                  navigator.clipboard.writeText(text)
                    .then(() => showFlash(msg))
                    .catch(() => fallbackCopyTextToClipboard(text));
                } else {
                  fallbackCopyTextToClipboard(text);
                }
              };

              return (
                <div className="space-y-6 text-gray-800">
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-[#1d2327] uppercase">Light Theme Embed (Default)</h4>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        readOnly
                        value={lightEmbedCode}
                        className="flex-1 wp-input font-mono text-xs bg-gray-50 border border-gray-300 text-gray-900"
                        onClick={(e) => e.target.select()}
                      />
                      <button
                        onClick={() => copyToClipboard(lightEmbedCode, 'Light embed code copied!')}
                        className="wp-button-primary text-xs py-1"
                      >
                        Copy
                      </button>
                    </div>
                    <div className="text-[10px] text-[#646970]">
                      Copy the HTML code above and paste it directly into your website's editor.
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#f0f0f1]">
                    <h4 className="text-xs font-bold text-[#1d2327] uppercase">Dark Theme Embed</h4>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        readOnly
                        value={darkEmbedCode}
                        className="flex-1 wp-input font-mono text-xs bg-gray-50 border border-gray-300 text-gray-900"
                        onClick={(e) => e.target.select()}
                      />
                      <button
                        onClick={() => copyToClipboard(darkEmbedCode, 'Dark embed code copied!')}
                        className="wp-button-primary text-xs py-1"
                      >
                        Copy
                      </button>
                    </div>
                    <div className="text-[10px] text-[#646970]">
                      Ideal for website pages with dark background themes.
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#f0f0f1]">
                    <h4 className="text-xs font-bold text-[#1d2327] uppercase">Direct Hosted Link</h4>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        readOnly
                        value={baseEmbedUrl}
                        className="flex-1 wp-input font-mono text-xs bg-gray-50 border border-gray-300 text-gray-900"
                        onClick={(e) => e.target.select()}
                      />
                      <button
                        onClick={() => copyToClipboard(baseEmbedUrl, 'Direct link copied!')}
                        className="wp-button-primary text-xs py-1"
                      >
                        Copy
                      </button>
                    </div>
                    <div className="text-[10px] text-[#646970]">
                      Send users directly to this hosted form page.
                    </div>
                  </div>
                </div>
              );
            })()}
          </Modal>
        </div>
      </main>
    </div>
  );
};

export default UserDashboard;
