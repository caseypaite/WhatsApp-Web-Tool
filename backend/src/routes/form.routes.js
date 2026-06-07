const express = require('express');
const router = express.Router();
const formController = require('../controllers/form.controller');
const { authenticate } = require('../middleware/auth.middleware');

// Public route for contact form submission
router.post('/submit/:uuid', formController.submit);
router.post('/submit/:uuid/request-otp', formController.requestOtp);
router.get('/public/:uuid', formController.getPublicForm);

// Authenticated user routes for managing forms
router.post('/', authenticate, formController.create);
router.get('/', authenticate, formController.getAll);
router.get('/:id', authenticate, formController.getById);
router.delete('/:id', authenticate, formController.delete);
router.get('/:id/submissions', authenticate, formController.getSubmissions);

module.exports = router;
