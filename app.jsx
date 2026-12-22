import React, { useRef, useState } from 'react';
import { Box, Static, Text, useApp } from 'ink';
import TextInput from 'ink-text-input';
import { detectDecision, friendlyError } from './assistant.js';
import { extractEmail, sendRefundEmail } from './email.js';

const GREETING = 'How can I help you?';

/**
 * Returns a short, clear line about email delivery for display in the chat.
 */
function formatEmailStatus(status) {
  if (!status) return null;

  if (status.skipped && status.reason === 'duplicate') {
    return 'Email: Not sent again because an email was already sent for this decision.';
  }
  if (status.sent && status.simulated) {
    return `Email: Simulation complete for ${status.recipient} (no real email sent; no email service is configured).`;
  }
  if (status.sent) {
    const via =
      status.provider === 'resend'
        ? ' (via Resend)'
        : status.provider === 'smtp'
          ? ' (via SMTP)'
          : '';
    return `Email: Delivery succeeded to ${status.recipient}${via}.`;
  }
  return `Email: Delivery failed - ${status.error || status.reason || 'unknown error'}`;
}

/**
 * One chat message. It is rendered once and stays in the terminal history.
 */
function Message({ message }) {
  const isUser = message.sender === 'user';
  const emailLine = formatEmailStatus(message.emailStatus);

  // A rejected case is printed as a highlighted red block on screen.
  if (message.decision === 'REJECT') {
    return (
      <Box
        marginBottom={1}
        flexDirection="column"
        borderStyle="round"
        borderColor="red"
        paddingX={1}
      >
        <Text bold color="red">
          REJECTED
        </Text>
        <Text color="red">{message.text}</Text>
        {emailLine && <Text dimColor>{emailLine}</Text>}
      </Box>
    );
  }

  return (
    <Box marginBottom={1} flexDirection="column">
      <Box>
        <Text bold color={isUser ? 'cyan' : 'green'}>
          {isUser ? 'You: ' : 'Assistant: '}
        </Text>
        <Text>{message.text}</Text>
      </Box>
      {emailLine && <Text dimColor>{emailLine}</Text>}
    </Box>
  );
}

export default function App({ assistant }) {
  const { exit } = useApp();

  // Messages shown on screen. The first one is the required greeting.
  const [messages, setMessages] = useState([
    { id: 0, sender: 'assistant', text: GREETING, decision: null, emailStatus: null },
  ]);
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);

  // Session state that survives re-renders.
  const nextId = useRef(1);
  const isBusy = useRef(false);
  const customerEmailRef = useRef(null);
  const sentDecisionsRef = useRef(new Set());
  const customerQueriesRef = useRef([]);
  const pendingEmailRef = useRef(null);
  const emailNeedsSyncRef = useRef(false);

  function addMessage(sender, text, decision = null, emailStatus = null) {
    setMessages((previous) => [
      ...previous,
      { id: nextId.current++, sender, text, decision, emailStatus },
    ]);
  }

  async function handleSubmit(value) {
    const text = value.trim();

    // Ignore empty messages and anything typed while Gemini is replying.
    if (!text || isBusy.current) return;

    // Quit when the user types "exit".
    if (text.toLowerCase() === 'exit') {
      exit();
      return;
    }

    isBusy.current = true;
    setInput('');
    addMessage('user', text);
    setIsThinking(true);

    try {
      const foundEmail = extractEmail(text);
      if (foundEmail) {
        customerEmailRef.current = foundEmail;
      }

      // We already have a final decision and are only waiting for the email address.
      if (pendingEmailRef.current) {
        if (!foundEmail) {
          addMessage(
            'assistant',
            'Please share a valid email address (for example, name@example.com) so I can send the refund update.'
          );
          return;
        }

        const pending = pendingEmailRef.current;
        pendingEmailRef.current = null;
        emailNeedsSyncRef.current = true;

        const emailStatus = await sendRefundEmail({
          decision: pending.decision,
          customerEmail: foundEmail,
          assistantReply: pending.assistantReply,
          customerQuery: pending.customerQuery,
          sessionState: { sentDecisions: sentDecisionsRef.current },
        });

        addMessage('assistant', formatEmailStatus(emailStatus));
        return;
      }

      // Normal conversation turn.
      customerQueriesRef.current = [...customerQueriesRef.current, text];

      // Tell Gemini about the email if it was collected in an earlier step.
      let messageForAssistant = text;
      if (emailNeedsSyncRef.current && customerEmailRef.current) {
        messageForAssistant = `(Customer email address: ${customerEmailRef.current})\n${text}`;
        emailNeedsSyncRef.current = false;
      }

      // assistant.sendMessage remembers the whole conversation for this session.
      const reply = await assistant.sendMessage(messageForAssistant);
      const decision = detectDecision(reply);

      // No final decision yet (for example, the assistant asked for missing details).
      if (!decision) {
        addMessage('assistant', reply);
        return;
      }

      // A final decision needs an email address before any email can be sent.
      if (!customerEmailRef.current) {
        addMessage('assistant', reply, decision);
        addMessage(
          'assistant',
          'Please share your email address so I can send the refund update.'
        );
        pendingEmailRef.current = {
          decision,
          assistantReply: reply,
          customerQuery: customerQueriesRef.current.join('\n'),
        };
        return;
      }

      const emailStatus = await sendRefundEmail({
        decision,
        customerEmail: customerEmailRef.current,
        assistantReply: reply,
        customerQuery: customerQueriesRef.current.join('\n'),
        sessionState: { sentDecisions: sentDecisionsRef.current },
      });

      addMessage('assistant', reply, decision, emailStatus);
    } catch (error) {
      addMessage('assistant', friendlyError(error));
    } finally {
      isBusy.current = false;
      setIsThinking(false);
    }
  }

  return (
    <>
      {/* Finished messages are printed permanently above the input area. */}
      <Static items={messages}>
        {(message) => <Message key={message.id} message={message} />}
      </Static>

      {/* This part stays at the bottom and updates while you chat. */}
      <Box flexDirection="column">
        {isThinking && (
          <Box marginBottom={1}>
            <Text color="yellow">Assistant is thinking...</Text>
          </Box>
        )}

        <Box>
          <Text bold color="cyan">
            You:{' '}
          </Text>
          <TextInput
            value={input}
            onChange={setInput}
            onSubmit={handleSubmit}
            focus={!isThinking}
            placeholder={isThinking ? '' : 'Describe your refund request...'}
          />
        </Box>

        <Box marginTop={1}>
          <Text dimColor>
            Model: {assistant.model} | Email: {customerEmailRef.current || 'not provided yet'} | Type exit and press Enter to quit.
          </Text>
        </Box>
      </Box>
    </>
  );
}
