const db = require('../config/db');
const crypto = require('crypto');
const settingsService = require('../services/settings.service');
const userWhatsappService = require('../services/user-whatsapp.service');
const whatsappService = require('../services/whatsapp.service');

class FormController {
  async create(req, res) {
    const { title, description, target_phone, fields } = req.body;
    if (!title || !target_phone) {
      return res.status(400).json({ error: 'Title and target phone are required' });
    }

    try {
      const uuid = crypto.randomUUID();
      let userId = req.user.id;
      if (userId === 0) {
        const userRes = await db.query('SELECT id FROM users ORDER BY id LIMIT 1');
        if (userRes.rows.length > 0) {
          userId = userRes.rows[0].id;
        }
      }

      const result = await db.query(
        `INSERT INTO contact_forms (uuid, user_id, title, description, target_phone, fields, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, true) RETURNING *`,
        [uuid, userId, title, description || '', target_phone, JSON.stringify(fields || [])]
      );

      res.status(201).json(result.rows[0]);
    } catch (error) {
      console.error('[FORM CONTROLLER] Create error:', error);
      res.status(500).json({ error: error.message });
    }
  }

  async getAll(req, res) {
    try {
      let userId = req.user.id;
      if (userId === 0) {
        const userRes = await db.query('SELECT id FROM users ORDER BY id LIMIT 1');
        if (userRes.rows.length > 0) {
          userId = userRes.rows[0].id;
        }
      }

      const result = req.user.roles?.includes('Admin')
        ? await db.query(
            `SELECT f.*, u.email as user_email, 
             (SELECT COUNT(*) FROM contact_form_submissions s WHERE s.form_id = f.id) as submission_count 
             FROM contact_forms f 
             LEFT JOIN users u ON f.user_id = u.id 
             ORDER BY f.created_at DESC`
          )
        : await db.query(
            `SELECT f.*, 
             (SELECT COUNT(*) FROM contact_form_submissions s WHERE s.form_id = f.id) as submission_count 
             FROM contact_forms f 
             WHERE f.user_id = $1 
             ORDER BY f.created_at DESC`,
            [userId]
          );

      res.json(result.rows);
    } catch (error) {
      console.error('[FORM CONTROLLER] GetAll error:', error);
      res.status(500).json({ error: error.message });
    }
  }

  async getById(req, res) {
    const { id } = req.params;
    try {
      const result = await db.query('SELECT * FROM contact_forms WHERE id = $1', [id]);
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Form not found' });
      }

      const form = result.rows[0];
      let userId = req.user.id;
      if (userId === 0) {
        const userRes = await db.query('SELECT id FROM users ORDER BY id LIMIT 1');
        if (userRes.rows.length > 0) {
          userId = userRes.rows[0].id;
        }
      }

      if (form.user_id !== userId && !req.user.roles?.includes('Admin')) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      res.json(form);
    } catch (error) {
      console.error('[FORM CONTROLLER] GetById error:', error);
      res.status(500).json({ error: error.message });
    }
  }

  async delete(req, res) {
    const { id } = req.params;
    try {
      const checkRes = await db.query('SELECT user_id FROM contact_forms WHERE id = $1', [id]);
      if (checkRes.rows.length === 0) {
        return res.status(404).json({ error: 'Form not found' });
      }

      let userId = req.user.id;
      if (userId === 0) {
        const userRes = await db.query('SELECT id FROM users ORDER BY id LIMIT 1');
        if (userRes.rows.length > 0) {
          userId = userRes.rows[0].id;
        }
      }

      if (checkRes.rows[0].user_id !== userId && !req.user.roles?.includes('Admin')) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      await db.query('DELETE FROM contact_forms WHERE id = $1', [id]);
      res.json({ success: true });
    } catch (error) {
      console.error('[FORM CONTROLLER] Delete error:', error);
      res.status(500).json({ error: error.message });
    }
  }

  async getSubmissions(req, res) {
    const { id } = req.params;
    try {
      const checkRes = await db.query('SELECT user_id FROM contact_forms WHERE id = $1', [id]);
      if (checkRes.rows.length === 0) {
        return res.status(404).json({ error: 'Form not found' });
      }

      let userId = req.user.id;
      if (userId === 0) {
        const userRes = await db.query('SELECT id FROM users ORDER BY id LIMIT 1');
        if (userRes.rows.length > 0) {
          userId = userRes.rows[0].id;
        }
      }

      if (checkRes.rows[0].user_id !== userId && !req.user.roles?.includes('Admin')) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      const result = await db.query(
        'SELECT * FROM contact_form_submissions WHERE form_id = $1 ORDER BY submitted_at DESC',
        [id]
      );
      res.json(result.rows);
    } catch (error) {
      console.error('[FORM CONTROLLER] GetSubmissions error:', error);
      res.status(500).json({ error: error.message });
    }
  }

  async submit(req, res) {
    const { uuid } = req.params;
    try {
      const formRes = await db.query('SELECT * FROM contact_forms WHERE uuid = $1', [uuid]);
      if (formRes.rows.length === 0) {
        return res.status(404).json({ error: 'Form not found' });
      }

      const form = formRes.rows[0];
      if (!form.is_active) {
        return res.status(400).json({ error: 'Form is inactive' });
      }

      const fields = Array.isArray(form.fields) ? form.fields : [];
      const submissionData = {};
      const errors = {};

      for (const field of fields) {
        const val = req.body[field.name];
        if (field.required && (val === undefined || val === null || String(val).trim() === '')) {
          errors[field.name] = `${field.label || field.name} is required`;
        }
        submissionData[field.name] = val !== undefined ? val : null;
      }

      if (Object.keys(errors).length > 0) {
        return res.status(400).json({ error: 'Validation failed', fields: errors });
      }

      // 1. Save submission to database
      await db.query(
        'INSERT INTO contact_form_submissions (form_id, data) VALUES ($1, $2)',
        [form.id, JSON.stringify(submissionData)]
      );

      // 2. Format WhatsApp notification
      const siteName = (await settingsService.get('site_name')) || 'WhatsApp Web Tool';
      let msgText = `📋 *New Form Submission*\n`;
      msgText += `*Form:* ${form.title}\n\n`;
      msgText += `*Details submitted:*\n`;
      for (const field of fields) {
        const val = submissionData[field.name];
        msgText += `• *${field.label || field.name}:* ${val !== null && val !== undefined ? val : '_'}\n`;
      }
      msgText += `\n_Sent via ${siteName}_`;

      // 3. Resolve target session & send message
      const formOwnerId = form.user_id;
      const userSession = userWhatsappService.sessions.get(formOwnerId);
      let sentSuccessfully = false;

      if (userSession && userSession.isReady) {
        try {
          await userWhatsappService.sendMessage(formOwnerId, form.target_phone, msgText, null, { raw: true });
          sentSuccessfully = true;
          console.log(`[FORM] Sent submission notification to ${form.target_phone} using owner user-scoped session (${formOwnerId})`);
        } catch (err) {
          console.error(`[FORM] Failed to send submission notification via user session:`, err.message);
        }
      }

      if (!sentSuccessfully) {
        try {
          await whatsappService.sendMessage(form.target_phone, msgText, null, { raw: true });
          sentSuccessfully = true;
          console.log(`[FORM] Sent submission notification to ${form.target_phone} using global/root session`);
        } catch (err) {
          console.error(`[FORM] Failed to send submission notification via global session fallback:`, err.message);
        }
      }

      res.json({ success: true, message: 'Form submitted successfully' });
    } catch (error) {
      console.error('[FORM CONTROLLER] Public submit error:', error);
      res.status(500).json({ error: error.message });
    }
  }

  async getPublicForm(req, res) {
    const { uuid } = req.params;
    try {
      const result = await db.query('SELECT uuid, title, description, fields FROM contact_forms WHERE uuid = $1', [uuid]);
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Form not found' });
      }
      res.json(result.rows[0]);
    } catch (error) {
      console.error('[FORM CONTROLLER] getPublicForm error:', error);
      res.status(500).json({ error: error.message });
    }
  }
}

module.exports = new FormController();
