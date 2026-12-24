import React, { useEffect, useRef, useState } from 'react';
import { Box, Static, Text, useApp, useWindowSize } from 'ink';
import TextInput from 'ink-text-input';
import { detectDecision, friendlyError } from './assistant.js';
import { extractEmail, sendRefundEmail } from './email.js';
import { logDecision } from './logger.js';

const GREETING = 'How can I help you?';

// Coffee brown, cream and orange café palette.
const COLORS = {
  espresso: '#3E2723',
  coffee: '#8B5E3C',
  latte: '#C08552',
  cream: '#F5E6CA',
  orange: '#FF8C42',
  amber: '#F2B05E',
  green: '#5FD38D',
  red: '#FF6B6B',
  muted: '#9C8A78',
};

const SPINNER_FRAMES = ['◐', '◓', '◑', '◒'];
const STEAM_FRAMES = ['·  ·  ·', ' · · · ', '·  ·  ·'];

// Frames for the persistent animated jellyfish icon shown near the input.
const JELLYFISH_SPARKLE_FRAMES = ['  *', '  +', '   ', '  +'];
const JELLYFISH_ROW_WEIGHTS = [2, 1, 1, 1, 0, 0, 1, 2];

function shiftLine(line, offset) {
  if (offset > 0) {
    return `${' '.repeat(offset)}${line}`;
  }
  if (offset < 0) {
    let removed = 0;
    let index = 0;
    while (index < line.length && line[index] === ' ' && removed < -offset) {
      index += 1;
      removed += 1;
    }
    return line.slice(index);
  }
  return line;
}

const HELP_TEXT = [
  '/new    Start a fresh chat (clears conversation memory)',
  '/help   Show this help',
  '/exit   Quit BrewAssist',
  '',
  'Type your refund request in English or Hinglish. BrewAssist checks the',
  "café's refund SOP, asks for any missing details (including your email),",
  'then shows the decision and the real email delivery result.',
].join('\n');

/**
 * Works out safe widths for any terminal size.
 */
function getLayout(columns) {
  const safeColumns = Number.isFinite(columns) && columns >= 20 ? columns : 80;
  return {
    compact: safeColumns < 72,
    contentWidth: Math.max(24, Math.min(safeColumns - 2, 100)),
    bubbleWidth: Math.max(22, Math.min(safeColumns - 6, 86)),
  };
}

/**
 * Friendly jellyfish mascot made with plain ASCII characters.
 */
function JellyfishMascot() {
  return (
    <Box flexDirection="column">
      <Text color={COLORS.amber}>    .-~~~~~~-.</Text>
      <Text color={COLORS.orange}>{"  .'            '."}</Text>
      <Text color={COLORS.orange}>
        {' /   '}
        <Text bold color={COLORS.cream}>o</Text>
        {'       '}
        <Text bold color={COLORS.cream}>o</Text>
        {'   \\'}
      </Text>
      <Text color={COLORS.orange}>
        {' |     '}
        <Text bold color={COLORS.cream}>{'\\___/'}</Text>
        {'     |'}
      </Text>
      <Text color={COLORS.amber}>{"  '.____________.'"}</Text>
      <Text color={COLORS.orange}>{'    / /  |  \\ \\'}</Text>
      <Text color={COLORS.orange}>{'   / /   |   \\ \\'}</Text>
      <Text color={COLORS.amber}>  ~  ~   ~   ~  ~</Text>
    </Box>
  );
}

/**
 * Welcome banner shown once at the top of the chat.
 */
function WelcomeBanner({ width, compact }) {
  return (
    <Box
      width={width}
      marginBottom={1}
      borderStyle="round"
      borderColor={COLORS.orange}
      paddingX={2}
      paddingY={1}
      flexDirection={compact ? 'column' : 'row'}
      alignItems={compact ? 'flex-start' : 'center'}
    >
      <Box marginRight={compact ? 0 : 4} marginBottom={compact ? 1 : 0}>
        <JellyfishMascot />
      </Box>
      <Box flexDirection="column">
        <Text bold color={COLORS.cream}>BrewAssist</Text>
        <Text bold color={COLORS.orange}>Chai Corner Café  •  Refund Concierge</Text>
        <Text color={COLORS.latte}>Freshly brewed refund guidance, powered by Gemini.</Text>
        <Text color={COLORS.muted}>/help commands  •  /new fresh chat  •  /exit quit</Text>
      </Box>
    </Box>
  );
}

/**
 * Shows the real result of trying to send an email.
 */
function EmailResult({ status }) {
  if (!status) return null;

  if (status.skipped && status.reason === 'duplicate') {
    return (
      <Text color={COLORS.muted}>
        ↻ Email: skipped (already sent for this decision).
      </Text>
    );
  }

  if (status.sent && status.simulated) {
    return (
      <Text color={COLORS.amber}>
        ◌ Email: simulated to {status.recipient} (no real email sent — email service not configured).
      </Text>
    );
  }

  if (status.sent) {
    const via =
      status.provider === 'resend'
        ? ' via Resend'
        : status.provider === 'smtp'
          ? ' via SMTP'
          : '';
    return (
      <Text color={COLORS.green}>
        ✓ Email delivered to {status.recipient}{via}.
      </Text>
    );
  }

  return (
    <Text color={COLORS.red}>
      ✗ Email delivery failed: {status.error || status.reason || 'unknown error'}
    </Text>
  );
}

const DECISION_EMAIL_LABELS = {
  APPROVE: 'refund approval',
  REJECT: 'refund rejection',
  ASK_MANAGER: 'manager review',
};

/**
 * Turns the real email result into a short phrase for the decision log.
 */
function describeEmailAction(decision, status) {
  const emailLabel = DECISION_EMAIL_LABELS[decision] || 'refund';

  if (!status) return 'No email sent.';

  if (status.skipped && status.reason === 'duplicate') {
    return `Email skipped (${emailLabel} notification was already sent for this decision in this session).`;
  }

  if (status.sent && status.simulated) {
    return `Simulated ${emailLabel} email to ${status.recipient} (no real email sent — email service not configured).`;
  }

  if (status.sent) {
    const via =
      status.provider === 'resend'
        ? 'Resend'
        : status.provider === 'smtp'
          ? 'SMTP'
          : '';
    const target = status.isManagerNotification ? 'manager' : 'customer';
    return `Sent ${emailLabel} email to ${target} ${status.recipient}${via ? ` via ${via}` : ''}.`;
  }

  return `Email delivery failed${status.recipient ? ` for ${status.recipient}` : ''}: ${status.error || status.reason || 'unknown error'}`;
}

/**
 * Appends one line for a decision to logs/YYYY-MM-DD.txt.
 * A logging problem never interrupts the chat or email flow.
 */
async function recordDecision({ customerSaid, decision, action, logsDir }) {
  try {
    await logDecision({ customerSaid, decision, action, logsDir });
  } catch {
    // Ignore log write errors so the customer still gets their answer.
  }
}

function decisionStyle(decision) {
  if (decision === 'APPROVE') {
    return {
      icon: '✓',
      label: 'APPROVED',
      color: COLORS.green,
      note: 'Refund approved — not completed yet.',
    };
  }
  if (decision === 'REJECT') {
    return {
      icon: '✗',
      label: 'REJECTED',
      color: COLORS.red,
      note: 'Not eligible under the refund SOP.',
    };
  }
  if (decision === 'ASK_MANAGER') {
    return {
      icon: '◆',
      label: 'MANAGER REVIEW',
      color: COLORS.orange,
      note: 'Needs manager approval.',
    };
  }
  return null;
}

/**
 * One item in the permanent chat history: banner, message, or status card.
 */
function Message({ message, width, compact }) {
  if (message.kind === 'banner') {
    return <WelcomeBanner width={width} compact={compact} />;
  }

  if (message.kind === 'info') {
    return (
      <Box width={width} marginBottom={1} flexDirection="column" alignItems="flex-start">
        <Box
          borderStyle="round"
          borderColor={COLORS.latte}
          paddingX={1}
          maxWidth={width - 6}
          flexDirection="column"
        >
          {message.title && (
            <Text bold color={COLORS.orange}>{message.title}</Text>
          )}
          <Text>{message.text}</Text>
        </Box>
      </Box>
    );
  }

  if (message.kind === 'email') {
    const status = message.emailStatus;
    const color = !status
      ? COLORS.latte
      : status.sent
        ? status.simulated
          ? COLORS.amber
          : COLORS.green
        : status.skipped
          ? COLORS.muted
          : COLORS.red;

    return (
      <Box width={width} marginBottom={1} flexDirection="column" alignItems="flex-start">
        <Box
          borderStyle="round"
          borderColor={color}
          paddingX={1}
          maxWidth={width - 6}
          flexDirection="column"
        >
          <Text bold color={color}>EMAIL UPDATE</Text>
          {message.text && <Text>{message.text}</Text>}
          <EmailResult status={status} />
        </Box>
      </Box>
    );
  }

  // Customer message: orange rounded bubble aligned to the right.
  if (message.sender === 'user') {
    return (
      <Box width={width} marginBottom={1} flexDirection="column" alignItems="flex-end">
        <Box
          borderStyle="round"
          borderColor={COLORS.orange}
          paddingX={1}
          maxWidth={width - 6}
          flexDirection="column"
        >
          <Text bold color={COLORS.orange}>YOU</Text>
          <Text>{message.text}</Text>
        </Box>
      </Box>
    );
  }

  // BrewAssist message: rounded bubble aligned to the left.
  const style = decisionStyle(message.decision);
  const borderColor = style ? style.color : COLORS.latte;

  return (
    <Box width={width} marginBottom={1} flexDirection="column" alignItems="flex-start">
      <Box
        borderStyle="round"
        borderColor={borderColor}
        paddingX={1}
        maxWidth={width - 6}
        flexDirection="column"
      >
        <Box>
          <Text bold color={COLORS.cream}>☕ BrewAssist</Text>
          {style && (
            <Text bold color={style.color}>
              {'  '}{style.icon} {style.label}
            </Text>
          )}
        </Box>
        {style && <Text color={style.color}>{style.note}</Text>}
        <Text>{message.text}</Text>
        {message.emailStatus && (
          <Box marginTop={1}>
            <EmailResult status={message.emailStatus} />
          </Box>
        )}
      </Box>
    </Box>
  );
}

/**
 * Persistent animated jellyfish icon. Its bell gently wobbles, the tentacles
 * sway, the eyes blink (and widen while thinking), the mouth opens while
 * BrewAssist is typing, a small sparkle twinkles, and everything speeds up
 * while BrewAssist is brewing a reply.
 */
function AnimatedJellyfishMascot({ compact = false, active = false }) {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const timer = setInterval(
      () => setFrame((value) => value + 1),
      active ? 110 : 170
    );
    return () => clearInterval(timer);
  }, [active]);

  const blinking = frame % 8 === 0;
  const eyeChar = blinking ? '-' : active ? 'O' : 'o';
  const mouth = active ? '\\ o /' : '\\___/';
  const sparkle =
    JELLYFISH_SPARKLE_FRAMES[frame % JELLYFISH_SPARKLE_FRAMES.length];
  const speed = active ? 0.9 : 0.55;
  const offsets = JELLYFISH_ROW_WEIGHTS.map((weight, row) =>
    weight === 0
      ? 0
      : Math.round(Math.sin(frame * speed + row * 0.55) * weight)
  );

  if (compact) {
    const tentacles = frame % 2 === 0 ? '   ~ ~ ~' : '    ~ ~ ~';
    return (
      <Box flexDirection="column">
        <Box>
          <Text color={COLORS.amber}>  .-~~-.</Text>
          <Text bold color={COLORS.orange}>   BrewAssist</Text>
        </Box>
        <Box>
          <Text color={COLORS.orange}>  ( </Text>
          <Text bold color={COLORS.cream}>{eyeChar}</Text>
          <Text color={COLORS.orange}> </Text>
          <Text bold color={COLORS.cream}>{eyeChar}</Text>
          <Text color={COLORS.orange}> )</Text>
        </Box>
        <Text color={COLORS.amber}>{tentacles}</Text>
      </Box>
    );
  }

  return (
    <Box flexDirection="column">
      <Text color={COLORS.amber}>
        {shiftLine('    .-~~~~~~-.', offsets[0])}
        <Text color={COLORS.amber}>{sparkle}</Text>
      </Text>
      <Text color={COLORS.orange}>
        {shiftLine("  .'            '.", offsets[1])}
      </Text>
      <Text color={COLORS.orange}>
        {`${' '.repeat(Math.max(0, 1 + offsets[2]))}/   `}
        <Text bold color={COLORS.cream}>{eyeChar}</Text>
        {'       '}
        <Text bold color={COLORS.cream}>{eyeChar}</Text>
        {'   \\'}
      </Text>
      <Text color={COLORS.orange}>
        {`${' '.repeat(Math.max(0, 1 + offsets[3]))}|     `}
        <Text bold color={COLORS.cream}>{mouth}</Text>
        {'     |'}
      </Text>
      <Text color={COLORS.amber}>{"  '.____________.'"}</Text>
      <Text color={COLORS.orange}>{'    / /  |  \\ \\'}</Text>
      <Text color={COLORS.orange}>
        {shiftLine('   / /   |   \\ \\', offsets[6])}
      </Text>
      <Text color={COLORS.amber}>
        {shiftLine('  ~  ~   ~   ~  ~', offsets[7])}
      </Text>
    </Box>
  );
}

/**
 * Animated coffee-themed typing indicator while Gemini is replying.
 */
function TypingIndicator({ width }) {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setFrame((value) => (value + 1) % 12);
    }, 100);
    return () => clearInterval(timer);
  }, []);

  return (
    <Box width={width} marginBottom={1}>
      <Text bold color={COLORS.orange}>☕ BrewAssist</Text>
      <Text color={COLORS.cream}> is brewing a reply </Text>
      <Text color={COLORS.orange}>{SPINNER_FRAMES[frame % SPINNER_FRAMES.length]}</Text>
      <Text color={COLORS.latte}>  {STEAM_FRAMES[frame % STEAM_FRAMES.length]}</Text>
    </Box>
  );
}

export default function App({ assistant, logsDir }) {
  const { exit } = useApp();
  const { columns } = useWindowSize();
  const layout = getLayout(columns);

  // Items shown on screen. The banner and greeting are printed first.
  const [messages, setMessages] = useState([
    { id: 0, kind: 'banner' },
    {
      id: 1,
      kind: 'message',
      sender: 'assistant',
      text: GREETING,
      decision: null,
      emailStatus: null,
    },
  ]);
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [customerEmailLabel, setCustomerEmailLabel] = useState(null);

  // Session state that survives re-renders.
  const nextId = useRef(2);
  const isBusy = useRef(false);
  const customerEmailRef = useRef(null);
  const sentDecisionsRef = useRef(new Set());
  const customerQueriesRef = useRef([]);
  const pendingEmailRef = useRef(null);
  const emailNeedsSyncRef = useRef(false);

  function pushMessage(message) {
    setMessages((previous) => [
      ...previous,
      { id: nextId.current++, ...message },
    ]);
  }

  async function handleSubmit(value) {
    const text = value.trim();

    // Ignore empty messages and anything typed while BrewAssist is replying.
    if (!text || isBusy.current) return;

    const command = text.toLowerCase();

    // Quit commands.
    if (command === '/exit' || command === '/quit' || command === 'exit') {
      exit();
      return;
    }

    // Help command.
    if (command === '/help') {
      setInput('');
      pushMessage({ kind: 'message', sender: 'user', text });
      pushMessage({ kind: 'info', title: 'BREWASSIST HELP', text: HELP_TEXT });
      return;
    }

    // Start a fresh chat: clear history and customer state.
    if (command === '/new') {
      setInput('');
      if (typeof assistant.reset === 'function') {
        assistant.reset();
      }
      customerEmailRef.current = null;
      setCustomerEmailLabel(null);
      sentDecisionsRef.current = new Set();
      customerQueriesRef.current = [];
      pendingEmailRef.current = null;
      emailNeedsSyncRef.current = false;

      pushMessage({ kind: 'message', sender: 'user', text });
      pushMessage({
        kind: 'info',
        title: 'FRESH CUP STARTED',
        text: 'New chat started. Conversation memory and email state were cleared.',
      });
      pushMessage({
        kind: 'message',
        sender: 'assistant',
        text: GREETING,
        decision: null,
        emailStatus: null,
      });
      return;
    }

    // Any other slash command is unknown.
    if (text.startsWith('/')) {
      setInput('');
      pushMessage({ kind: 'message', sender: 'user', text });
      pushMessage({
        kind: 'info',
        title: 'UNKNOWN COMMAND',
        text: 'Unknown command. Type /help to see: /new, /help, /exit.',
      });
      return;
    }

    isBusy.current = true;
    setInput('');
    pushMessage({ kind: 'message', sender: 'user', text });
    setIsThinking(true);

    try {
      const foundEmail = extractEmail(text);
      if (foundEmail) {
        customerEmailRef.current = foundEmail;
        setCustomerEmailLabel(foundEmail);
      }

      // We already have a final decision and are only waiting for the email address.
      if (pendingEmailRef.current) {
        if (!foundEmail) {
          pushMessage({
            kind: 'message',
            sender: 'assistant',
            text: 'Please share a valid email address (for example, name@example.com) so I can send the refund update.',
          });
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

        // The decision line was already logged when the decision was made.
        // This follow-up only shows/sends the email for that same decision.
        pushMessage({
          kind: 'email',
          text: 'Thanks! Here is the result of the refund email:',
          emailStatus,
        });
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

      // No final decision yet (for example, BrewAssist asked for missing details).
      if (!decision) {
        pushMessage({ kind: 'message', sender: 'assistant', text: reply });
        return;
      }

      const customerSaid = customerQueriesRef.current.join(' | ');

      // A final decision needs an email address before any email can be sent.
      if (!customerEmailRef.current) {
        await recordDecision({
          customerSaid,
          decision,
          action: `Showed decision (${DECISION_EMAIL_LABELS[decision] || 'refund'}); asked customer for email address; email not sent yet.`,
          logsDir,
        });

        pushMessage({
          kind: 'message',
          sender: 'assistant',
          text: reply,
          decision,
          emailStatus: null,
        });
        pushMessage({
          kind: 'message',
          sender: 'assistant',
          text: 'Please share your email address so I can send the refund update.',
          decision: null,
          emailStatus: null,
        });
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

      await recordDecision({
        customerSaid,
        decision,
        action: describeEmailAction(decision, emailStatus),
        logsDir,
      });

      pushMessage({
        kind: 'message',
        sender: 'assistant',
        text: reply,
        decision,
        emailStatus,
      });
    } catch (error) {
      pushMessage({
        kind: 'message',
        sender: 'assistant',
        text: friendlyError(error),
        decision: null,
        emailStatus: null,
      });
    } finally {
      isBusy.current = false;
      setIsThinking(false);
    }
  }

  const emailLabel = customerEmailLabel || 'not set';

  // Leave room for the animated jellyfish icon beside the input on wide terminals.
  const inputWidth = layout.compact
    ? layout.contentWidth
    : Math.max(30, layout.contentWidth - 24);

  const inputBox = (
    <Box
      width={inputWidth}
      borderStyle="round"
      borderColor={isThinking ? COLORS.latte : COLORS.orange}
      paddingX={1}
      flexDirection="row"
    >
      <Text bold color={COLORS.orange}>☕ You › </Text>
      <TextInput
        value={input}
        onChange={setInput}
        onSubmit={handleSubmit}
        focus={!isThinking}
        placeholder={isThinking ? '' : 'Ask about your refund... (/help)'}
      />
    </Box>
  );

  return (
    <>
      {/* Finished messages are printed permanently above the input area. */}
      <Static items={messages}>
        {(message) => (
          <Message
            key={message.id}
            message={message}
            width={layout.contentWidth}
            compact={layout.compact}
          />
        )}
      </Static>

      {/* This part stays at the bottom and updates while you chat. */}
      <Box flexDirection="column" width={layout.contentWidth}>
        {layout.compact ? (
          <>
            <Box marginBottom={1}>
              <AnimatedJellyfishMascot compact active={isThinking} />
            </Box>
            {isThinking && <TypingIndicator width={inputWidth} />}
            {inputBox}
          </>
        ) : (
          <Box flexDirection="row" alignItems="flex-end">
            <Box marginRight={2}>
              <AnimatedJellyfishMascot active={isThinking} />
            </Box>
            <Box flexDirection="column" width={inputWidth}>
              {isThinking && <TypingIndicator width={inputWidth} />}
              {inputBox}
            </Box>
          </Box>
        )}

        <Box width={layout.contentWidth} marginTop={1}>
          {layout.compact ? (
            <Text color={COLORS.muted}>
              Model: {assistant.model} • Email: {emailLabel}
            </Text>
          ) : (
            <Text color={COLORS.muted}>
              Model: {assistant.model} • Email: {emailLabel} • /help • /new • /exit
            </Text>
          )}
        </Box>
      </Box>
    </>
  );
}
