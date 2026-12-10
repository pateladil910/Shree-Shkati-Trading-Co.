import { sendChatMessage } from './api.js';
import { t } from './i18n.js';

export function initChatbot({ getLang, onPrefillEnquiry }) {
  const panel = document.getElementById('chatbotPanel');
  const toggleBtn = document.getElementById('chatbotToggleBtn');
  const heroAiBtn = document.getElementById('heroAiBtn');
  const closeBtn = document.getElementById('chatCloseBtn');
  const resetBtn = document.getElementById('chatResetBtn');
  const messagesEl = document.getElementById('chatMessages');
  const suggestionsEl = document.getElementById('chatSuggestions');
  const chatForm = document.getElementById('chatForm');
  const chatInput = document.getElementById('chatInput');

  let sessionId = `rr-${Math.random().toString(36).slice(2, 10)}`;
  let isBusy = false;

  const DEFAULT_CHIPS = {
    en: [
      'Show wholesale rice varieties',
      'Convert 5 tons into 26 kg bags',
      'What bag sizes are available?',
      'Who are the partners?'
    ],
    gu: [
      'જથ્થાબંધ ચોખાની જાતો બતાવો',
      '5 ટનમાં 26 કિલોની કેટલી બેગ થાય?',
      'કઈ બેગ સાઇઝ ઉપલબ્ધ છે?',
      'ભાગીદારો કોણ છે?'
    ]
  };

  function openPanel() {
    panel.hidden = false;
    toggleBtn.setAttribute('aria-expanded', 'true');
    chatInput.focus();
  }

  function closePanel() {
    panel.hidden = true;
    toggleBtn.setAttribute('aria-expanded', 'false');
  }

  function appendBubble(role, text, action = null) {
    const bubble = document.createElement('div');
    bubble.className = `chat-bubble ${role}`;
    bubble.textContent = text;

    if (role === 'bot' && action && (action.type === 'open_enquiry' || action.type === 'prefill_enquiry')) {
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'btn btn-accent btn-sm chat-action-btn';
      actionBtn.textContent = t(getLang(), 'chatFillEnquiryBtn');
      actionBtn.addEventListener('click', () => {
        onPrefillEnquiry(action.prefill || {});
        closePanel();
      });
      bubble.appendChild(actionBtn);
    }

    messagesEl.appendChild(bubble);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return bubble;
  }

  function renderSuggestions(items) {
    const list = items && items.length ? items : DEFAULT_CHIPS[getLang()] || DEFAULT_CHIPS.en;
    suggestionsEl.innerHTML = '';
    list.forEach((label) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'suggestion-chip';
      chip.textContent = label;
      chip.addEventListener('click', () => handleSend(label));
      suggestionsEl.appendChild(chip);
    });
  }

  function resetChat() {
    sessionId = `rr-${Math.random().toString(36).slice(2, 10)}`;
    messagesEl.innerHTML = '';
    appendBubble('bot', t(getLang(), 'chatWelcome'));
    renderSuggestions();
  }

  async function handleSend(rawText) {
    const message = rawText.trim();
    if (!message || isBusy) return;

    isBusy = true;
    chatInput.value = '';
    appendBubble('user', message);
    const loadingBubble = appendBubble('bot', '...');

    try {
      const data = await sendChatMessage({
        message,
        sessionId,
        language: getLang()
      });
      loadingBubble.remove();
      appendBubble('bot', data.reply, data.action || null);
      renderSuggestions(data.suggestions);
    } catch (err) {
      loadingBubble.textContent =
        err.message ||
        'AI assistant is currently unavailable. Please use the Bulk Enquiry form or WhatsApp button.';
    } finally {
      isBusy = false;
    }
  }

  toggleBtn.addEventListener('click', () => {
    if (panel.hidden) {
      openPanel();
    } else {
      closePanel();
    }
  });

  heroAiBtn?.addEventListener('click', openPanel);
  closeBtn.addEventListener('click', closePanel);
  resetBtn.addEventListener('click', resetChat);

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleSend(chatInput.value);
  });

  resetChat();

  return {
    refreshLanguage: () => {
      renderSuggestions();
      if (messagesEl.children.length <= 1) {
        resetChat();
      }
    }
  };
}
