export function notFoundHandler(req, res) {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: `Route ${req.method} ${req.originalUrl} not found`
  });
}

export function errorHandler(err, req, res, _next) {
  const status = err.statusCode || 500;
  const code = err.code || (status === 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');

  if (status >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl}:`, err);
  }

  const body = {
    error: code,
    message: status >= 500 ? 'An unexpected server error occurred.' : err.message
  };

  if (err.details) {
    body.details = err.details;
  }
  if (err.existingEnquiryCode) {
    body.existingEnquiryCode = err.existingEnquiryCode;
  }

  res.status(status).json(body);
}
