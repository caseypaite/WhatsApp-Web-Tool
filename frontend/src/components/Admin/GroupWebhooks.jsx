import React, { useState, useEffect } from 'react';
import api from '../../services/api';
import authService from '../../services/auth.service';

const errorText = (err) => err.response?.data?.error || err.response?.data?.message || err.message;

const inputClass = 'w-full px-3 py-2 text-xs border border-[#dcdcde] bg-white';
const buttonClass = 'px-2 py-1 text-[10px] font-bold uppercase border border-[#dcdcde] bg-white hover:bg-[#f6f7f7] disabled:opacity-50';
const emptyForm = { userId: '', groupId: '', url: '', authorization: '' };

// Root admin panel: forward new messages of a group (root account or a user-linked session) to a remote API.
const GroupWebhooks = () => {
  const [webhooks, setWebhooks] = useState([]);
  const [groups, setGroups] = useState([]);
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [notice, setNotice] = useState(null);
  const [secret, setSecret] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadWebhooks = async () => {
    const { data } = await api.get('/v1/group-webhooks');
    setWebhooks(data.webhooks);
  };

  const loadGroups = async (userId = '') => {
    const { data } = await api.get('/whatsapp/chats', { params: userId ? { userId } : {} });
    setGroups(data
      .filter((c) => c?.isGroup)
      .map((c) => ({ id: c.id?._serialized || c.id, name: c.name }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name))));
  };

  const userLabel = (id) => {
    const user = users.find((u) => u.id === id);
    return user ? (user.name || user.email) : `user ${id}`;
  };

  // Switching account changes which groups can be picked.
  const selectAccount = (userId) => {
    setForm({ ...form, userId, groupId: '' });
    setGroups([]);
    run(() => loadGroups(userId));
  };

  const run = async (action) => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
    } catch (err) {
      setNotice({ error: true, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const refresh = () => run(async () => {
    await loadWebhooks();
    await loadGroups(form.userId);
  });

  useEffect(() => {
    refresh();
    authService.getAllUsers().then((list) => setUsers(list || [])).catch(() => {});
  }, []);

  const handleCreate = (e) => {
    e.preventDefault();
    run(async () => {
      const { data } = await api.post('/v1/group-webhooks', form);
      setSecret(data.webhook.secret);
      setForm(emptyForm);
      await loadWebhooks();
    });
  };

  const update = (id, changes) => run(async () => {
    const { data } = await api.put(`/v1/group-webhooks/${id}`, changes);
    if (data.webhook.secret) setSecret(data.webhook.secret);
    await loadWebhooks();
  });

  const sendTest = (id) => run(async () => {
    const { data } = await api.post(`/v1/group-webhooks/${id}/test`);
    setNotice({ error: !data.success, text: data.success ? `Test delivered (HTTP ${data.status})` : `Test failed: ${data.error}` });
  });

  // The server discards queued messages when a webhook is disabled or skipped.
  const discard = (webhook, changes) => {
    if (webhook.queuedCount && !window.confirm(`This discards ${webhook.queuedCount} undelivered message(s). Continue?`)) return;
    update(webhook.id, changes);
  };

  const remove = (webhook) => {
    if (!window.confirm(`Delete the webhook for ${webhook.groupName || webhook.groupId}?`)) return;
    run(async () => {
      await api.delete(`/v1/group-webhooks/${webhook.id}`);
      await loadWebhooks();
    });
  };

  return (
    <div className="wp-card">
      <div className="px-4 py-3 border-b border-[#dcdcde] bg-[#f6f7f7] flex items-center justify-between">
        <h3 className="text-sm font-semibold">Group Webhooks</h3>
        <button type="button" className={buttonClass} onClick={refresh} disabled={busy}>Refresh</button>
      </div>
      <div className="p-4 space-y-4">
        <p className="text-xs text-[#646970]">
          Sends each new message of a selected group, including the sender's name and number, to your API as a signed JSON POST. Choose the root account or a user's linked WhatsApp session. Messages that arrive while the session is offline may be missed.
        </p>

        {notice && (
          <div className={`p-3 text-xs border-l-4 ${notice.error ? 'bg-[#fcf0f1] border-[#d63638] text-[#d63638]' : 'bg-[#edfaef] border-[#00a32a] text-[#00a32a]'}`}>
            {notice.text}
          </div>
        )}

        {secret && (
          <div className="p-3 text-xs border-l-4 bg-[#fcf9e8] border-[#dba617] space-y-2">
            <p className="font-bold">Signing secret. Copy it now, it is not shown again.</p>
            <p className="font-mono break-all select-all">{secret}</p>
            <button type="button" className={buttonClass} onClick={() => setSecret(null)}>Done</button>
          </div>
        )}

        <form onSubmit={handleCreate} className="grid md:grid-cols-5 gap-2">
          <select className={inputClass} value={form.userId} onChange={(e) => selectAccount(e.target.value)}>
            <option value="">Root account</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
          </select>
          <select required className={inputClass} value={form.groupId} onChange={(e) => setForm({ ...form, groupId: e.target.value })}>
            <option value="">Select group</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <input required type="url" className={inputClass} placeholder="https://api.example.com/hook" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
          <input type="password" autoComplete="new-password" className={inputClass} placeholder="Authorization header (optional)" value={form.authorization} onChange={(e) => setForm({ ...form, authorization: e.target.value })} />
          <button type="submit" disabled={busy} className="px-3 py-2 text-xs font-bold bg-[#2271b1] text-white border border-[#135e96] disabled:opacity-50">Add Webhook</button>
        </form>

        {webhooks.length === 0 && <p className="text-xs text-[#a7aaad] italic">No group webhooks configured.</p>}

        {webhooks.map((w) => (
          <div key={w.id} className="p-3 border border-[#dcdcde] flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-[#1d2327] truncate">
                {w.groupName || w.groupId}
                <span className="ml-2 text-[10px] font-normal text-[#646970]">{w.sessionUserId ? userLabel(w.sessionUserId) : 'Root account'}</span>
                <span className={`ml-2 text-[10px] ${w.enabled ? 'text-[#00a32a]' : 'text-[#a7aaad]'}`}>{w.enabled ? 'ENABLED' : 'DISABLED'}</span>
              </p>
              <p className="text-[10px] font-mono text-[#646970] truncate">{w.url}</p>
              <p className="text-[10px] text-[#646970]">
                Delivered: {w.deliveredCount} · Queued: {w.queuedCount}
                {w.lastDeliveredAt && ` · last ${new Date(w.lastDeliveredAt).toLocaleString()}`}
              </p>
              {w.lastError && <p className="text-[10px] text-[#d63638]">Failed {w.consecutiveFailures}x: {w.lastError}</p>}
            </div>
            <div className="flex flex-wrap gap-1">
              <button type="button" className={buttonClass} disabled={busy} onClick={() => (w.enabled ? discard(w, { enabled: false }) : update(w.id, { enabled: true }))}>{w.enabled ? 'Disable' : 'Enable'}</button>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => sendTest(w.id)}>Test</button>
              {w.lastError && <button type="button" className={buttonClass} disabled={busy} onClick={() => discard(w, { skipBacklog: true })}>Skip backlog</button>}
              <button type="button" className={buttonClass} disabled={busy} onClick={() => update(w.id, { rotateSecret: true })}>New secret</button>
              <button type="button" className={`${buttonClass} text-[#d63638]`} disabled={busy} onClick={() => remove(w)}>Delete</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default GroupWebhooks;
