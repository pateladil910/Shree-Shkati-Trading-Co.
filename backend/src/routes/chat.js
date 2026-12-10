import { Router } from 'express';
import { z } from 'zod';
import { chatLimiter } from '../middleware/rateLimiter.js';
import { ValidationError } from '../db/repository.js';

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty').max(600),
  sessionId: z.string().trim().min(4).max(80).optional().default('web-guest'),
  language: z.enum(['en', 'gu']).optional().default('en')
});

export function createChatRouter({ repository, aiServiceUrl, fetchImpl = fetch }) {
  const router = Router();

  router.post('/', chatLimiter, async (req, res, next) => {
    try {
      const parsed = chatSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(
          parsed.error.issues[0]?.message || 'Invalid chat payload.',
          parsed.error.issues
        );
      }

      const { message, sessionId, language } = parsed.data;
      const [publicInfo, products] = await Promise.all([
        repository.getPublicInfo(),
        repository.listProducts({ category: 'all' })
      ]);

      const aiResponse = await fetchImpl(`${aiServiceUrl}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          session_id: sessionId,
          language,
          context: {
            business: publicInfo.business,
            owners: publicInfo.owners,
            products
          }
        }),
        signal: AbortSignal.timeout(8000)
      });

      if (!aiResponse.ok) {
        const text = await aiResponse.text().catch(() => '');
        const err = new Error(`AI service error (${aiResponse.status}): ${text}`);
        err.statusCode = 502;
        err.code = 'AI_SERVICE_ERROR';
        throw err;
      }

      const aiData = await aiResponse.json();
      await repository.logChatInteraction({
        sessionId,
        language: aiData.language || language,
        userMessage: message,
        botReply: aiData.reply,
        intent: aiData.intent
      });

      res.json(aiData);
    } catch (err) {
      if (err.name === 'TimeoutError' || err.cause?.code === 'ECONNREFUSED') {
        const serviceErr = new Error(
          'The AI assistant is temporarily unavailable. Please use the Bulk Enquiry form or WhatsApp button.'
        );
        serviceErr.statusCode = 503;
        serviceErr.code = 'AI_UNAVAILABLE';
        return next(serviceErr);
      }
      return next(err);
    }
  });

  return router;
}
