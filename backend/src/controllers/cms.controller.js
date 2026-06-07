const db = require('../config/db');
const sanitizeHtml = require('sanitize-html');

const DEFAULT_HERO_IMAGE_URL = '/hero.png';
const LEGACY_DEFAULT_HERO_IMAGES = new Set([
  'https://images.unsplash.com/photo-1639762681485-074b7f938ba0?auto=format&fit=crop&q=80&w=1200',
  'https://images.unsplash.com/photo-1639762681485-074b7f938ba0?auto=format&fit=crop&q=80&w=2832'
]);

/**
 * Controller for Landing Page CMS operations.
 */
class CmsController {
  /**
   * Fetches the landing page configuration.
   * Publicly accessible.
   */
  async getLandingPage(req, res) {
    try {
      const result = await db.query('SELECT hero_text, cta_text, image_url, html_content, contact_form_uuid FROM landing_page_config ORDER BY updated_at DESC LIMIT 1');
      
      if (result.rows.length === 0) {
        // Return default content if DB is empty to prevent blank page
        return res.json({
          hero_text: 'Isolated WhatsApp Operations for Every Team',
          cta_text: 'Open Portal',
          image_url: DEFAULT_HERO_IMAGE_URL,
          html_content: '',
          contact_form_uuid: null,
          contact_form: null
        });
      }

      const landingConfig = result.rows[0];
      
      let contactForm = null;
      if (landingConfig.contact_form_uuid) {
        const formResult = await db.query(
          'SELECT uuid, title, description, fields, otp_enabled FROM contact_forms WHERE uuid = $1 AND is_active = true',
          [landingConfig.contact_form_uuid]
        );
        if (formResult.rows.length > 0) {
          contactForm = formResult.rows[0];
        }
      }

      res.json({
        ...landingConfig,
        image_url: !landingConfig.image_url || LEGACY_DEFAULT_HERO_IMAGES.has(landingConfig.image_url)
          ? DEFAULT_HERO_IMAGE_URL
          : landingConfig.image_url,
        contact_form: contactForm
      });
    } catch (error) {
      console.error('Error fetching landing page:', error.message);
      res.status(500).json({ error: 'Internal Server Error' });
    }
  }

  /**
   * Updates the landing page configuration.
   * Restricted to Admins.
   */
  async updateLandingPage(req, res) {
    const { hero_text, cta_text, image_url, html_content, contact_form_uuid } = req.body;
    
    // Sanitize HTML Content
    const sanitizedHtml = html_content ? sanitizeHtml(html_content, {
      allowedTags: sanitizeHtml.defaults.allowedTags.concat([ 'img', 'section', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6' ]),
      allowedAttributes: {
        '*': ['class', 'style', 'id'],
        'a': ['href', 'name', 'target'],
        'img': ['src', 'alt', 'width', 'height', 'loading']
      },
      allowedStyles: {
        '*': {
          'color': [/^#(0x)?[0-9a-f]+$/i, /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/],
          'text-align': [/^left$/, /^right$/, /^center$/],
          'font-size': [/^\d+(?:px|em|rem)$/]
        }
      }
    }) : '';

    console.log('[CMS] Updating landing page with sanitized content');

    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');
      
      // Update existing or insert if empty
      const result = await client.query(
        `UPDATE landing_page_config 
         SET hero_text = $1, cta_text = $2, image_url = $3, html_content = $4, contact_form_uuid = $5, updated_at = CURRENT_TIMESTAMP
         WHERE id = 1
         RETURNING *`,
        [hero_text, cta_text, image_url, sanitizedHtml, contact_form_uuid || null]
      );

      if (result.rowCount === 0) {
        await client.query(
          'INSERT INTO landing_page_config (id, hero_text, cta_text, image_url, html_content, contact_form_uuid) VALUES (1, $1, $2, $3, $4, $5)',
          [hero_text, cta_text, image_url, sanitizedHtml, contact_form_uuid || null]
        );
      }

      await client.query('COMMIT');
      console.log('[CMS] Landing page updated successfully.');
      res.json({ message: 'Landing page updated successfully.' });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('[CMS] Error updating landing page:', error.message);
      res.status(500).json({ error: 'Internal Server Error', details: error.message });
    } finally {
      client.release();
    }
  }
}

module.exports = new CmsController();
