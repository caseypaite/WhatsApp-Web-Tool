import api from './api';

const formService = {
  createForm: async (formData) => {
    const response = await api.post('/forms', formData);
    return response.data;
  },

  getForms: async () => {
    const response = await api.get('/forms');
    return response.data;
  },

  deleteForm: async (id) => {
    const response = await api.delete(`/forms/${id}`);
    return response.data;
  },

  getFormSubmissions: async (id) => {
    const response = await api.get(`/forms/${id}/submissions`);
    return response.data;
  }
};

export default formService;
