import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import api from '../services/api';
import { Send, CheckCircle, AlertCircle, Loader } from 'lucide-react';

const EmbedFormPage = () => {
  const { uuid } = useParams();
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [values, setValues] = useState({});

  // Detect theme from query param: ?theme=dark
  const [isDark, setIsDark] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [requestingOtp, setRequestingOtp] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('theme') === 'dark') {
      setIsDark(true);
    }
  }, []);

  useEffect(() => {
    const fetchForm = async () => {
      try {
        const response = await api.get(`/forms/public/${uuid}`);
        setForm(response.data);
        
        // Initialize values
        const initialValues = {};
        const fields = Array.isArray(response.data.fields) ? response.data.fields : [];
        fields.forEach(f => {
          initialValues[f.name] = '';
        });
        setValues(initialValues);
      } catch (err) {
        setError(err.response?.data?.error || 'Form not found or unavailable.');
      } finally {
        setLoading(false);
      }
    };

    if (uuid) {
      fetchForm();
    }
  }, [uuid]);

  const handleChange = (name, value) => {
    setValues(prev => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  const handleRequestOtp = async () => {
    setRequestingOtp(true);
    setError('');
    try {
      await api.post(`/forms/submit/${uuid}/request-otp`, values);
      setOtpSent(true);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to send verification OTP via WhatsApp.');
    } finally {
      setRequestingOtp(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setFieldErrors({});

    // If form has OTP enabled and we haven't sent it yet
    if (form?.otp_enabled && !otpSent) {
      await handleRequestOtp();
      return;
    }

    setSubmitting(true);
    try {
      const submitPayload = { ...values };
      if (form?.otp_enabled) {
        submitPayload.otp = otpCode;
      }

      await api.post(`/forms/submit/${uuid}`, submitPayload);
      setSubmitted(true);
    } catch (err) {
      if (err.response?.status === 400 && err.response.data?.fields) {
        setFieldErrors(err.response.data.fields);
        setError('Please fix the errors below.');
      } else {
        setError(err.response?.data?.error || 'Failed to submit the form. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className={`flex flex-col items-center justify-center min-h-screen p-4 ${isDark ? 'bg-[#18181b] text-white' : 'bg-transparent text-gray-800'}`}>
        <Loader className="w-8 h-8 text-indigo-500 animate-spin mb-2" />
        <span className="text-xs font-medium tracking-wider uppercase opacity-75">Loading Form Schema...</span>
      </div>
    );
  }

  if (error && !form) {
    return (
      <div className={`flex flex-col items-center justify-center min-h-screen p-4 text-center ${isDark ? 'bg-[#18181b] text-white' : 'bg-transparent text-gray-800'}`}>
        <AlertCircle className="w-12 h-12 text-rose-500 mb-2 animate-bounce" />
        <h3 className="text-base font-bold">Error Loading Form</h3>
        <p className="text-xs opacity-75 mt-1 max-w-sm">{error}</p>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className={`flex flex-col items-center justify-center min-h-screen p-6 text-center animate-in fade-in zoom-in-95 duration-300 ${isDark ? 'bg-[#18181b] text-white' : 'bg-transparent text-gray-800'}`}>
        <div className="w-16 h-16 bg-emerald-500/10 border border-emerald-500/30 rounded-full flex items-center justify-center mb-4 text-emerald-500">
          <CheckCircle className="w-8 h-8" />
        </div>
        <h3 className="text-lg font-bold">Thank You!</h3>
        <p className="text-sm opacity-75 mt-2 max-w-sm">
          Your message has been submitted successfully and the host has been notified.
        </p>
        <button
          onClick={() => {
            setSubmitted(false);
            setOtpSent(false);
            setOtpCode('');
            const initialValues = {};
            form.fields.forEach(f => { initialValues[f.name] = ''; });
            setValues(initialValues);
          }}
          className="mt-6 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-95 transition-all text-white text-xs font-bold uppercase tracking-wider rounded-sm shadow-md"
        >
          Submit Another Response
        </button>
      </div>
    );
  }

  const fields = Array.isArray(form.fields) ? form.fields : [];

  return (
    <div className={`min-h-screen p-4 sm:p-6 flex flex-col justify-center transition-colors duration-200 ${isDark ? 'bg-[#18181b] text-white' : 'bg-transparent text-gray-800'}`}>
      <div className="max-w-md w-full mx-auto">
        <div className="mb-6">
          <h2 className="text-xl font-bold tracking-tight">{form.title}</h2>
          {form.description && (
            <p className="text-xs mt-1 opacity-70 italic whitespace-pre-wrap">{form.description}</p>
          )}
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-sm bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {fields.map(field => {
            const isTextarea = field.type === 'textarea';
            const inputProps = {
              id: field.name,
              name: field.name,
              required: field.required,
              value: values[field.name] || '',
              onChange: (e) => handleChange(field.name, e.target.value),
              className: `w-full px-3 py-2 text-sm rounded border shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 ${
                isDark 
                  ? 'bg-zinc-800/80 border-zinc-700 text-white placeholder-zinc-500' 
                  : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400'
              } ${fieldErrors[field.name] ? 'border-rose-500 focus:ring-rose-500/30 focus:border-rose-500' : ''}`
            };

            return (
              <div key={field.name} className="flex flex-col gap-1.5">
                <label 
                  htmlFor={field.name} 
                  className="text-xs font-semibold tracking-wide flex items-center gap-1 opacity-90"
                >
                  {field.label || field.name}
                  {field.required && <span className="text-rose-500">*</span>}
                </label>

                {isTextarea ? (
                  <textarea {...inputProps} rows={4} placeholder={`Enter ${field.label?.toLowerCase() || field.name}...`} />
                ) : (
                  <input 
                    {...inputProps} 
                    type={field.type || 'text'} 
                    placeholder={`Enter ${field.label?.toLowerCase() || field.name}...`}
                  />
                )}

                {fieldErrors[field.name] && (
                  <span className="text-[10px] font-semibold text-rose-500 mt-0.5">
                    {fieldErrors[field.name]}
                  </span>
                )}
              </div>
            );
          })}

          {otpSent && (
            <div className="flex flex-col gap-1.5 mt-2 animate-in slide-in-from-top-2 duration-300">
              <label 
                htmlFor="otp-code" 
                className="text-xs font-bold tracking-wide uppercase opacity-90 text-indigo-500"
              >
                Verification OTP (sent via WhatsApp)
              </label>
              <input
                id="otp-code"
                type="text"
                maxLength={6}
                placeholder="Enter 6-digit OTP..."
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                className={`w-full px-3 py-2 text-sm text-center font-bold tracking-widest rounded border shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 ${
                  isDark 
                    ? 'bg-zinc-800/80 border-zinc-700 text-white placeholder-zinc-500' 
                    : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400'
                }`}
              />
              <button 
                type="button" 
                onClick={handleRequestOtp} 
                disabled={requestingOtp}
                className="text-[10px] font-bold text-indigo-500 hover:underline self-end mt-1 uppercase"
              >
                {requestingOtp ? 'Sending...' : 'Resend OTP'}
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || requestingOtp || (otpSent && otpCode.length !== 6)}
            className="w-full mt-4 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs uppercase tracking-widest rounded-sm shadow-md transition-all active:scale-[0.98] flex items-center justify-center gap-2"
          >
            {requestingOtp ? (
              <>
                <Loader className="w-4 h-4 animate-spin" />
                <span>Requesting OTP...</span>
              </>
            ) : submitting ? (
              <>
                <Loader className="w-4 h-4 animate-spin" />
                <span>Submitting...</span>
              </>
            ) : form?.otp_enabled && !otpSent ? (
              <>
                <Send className="w-3.5 h-3.5" />
                <span>Request OTP via WhatsApp</span>
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span>{form?.otp_enabled ? 'Verify & Submit Response' : 'Submit Response'}</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};

export default EmbedFormPage;
