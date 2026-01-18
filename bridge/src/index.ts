import { Telegraf } from 'telegraf';
import { message } from 'telegraf/filters';
import { spawn } from 'child_process';
import { config } from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Load environment variables from project root
const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, '../../.env') });

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ALLOWED_USER_ID = process.env.TELEGRAM_ALLOWED_USER_ID;
const PERSONAL_OS_PATH = process.env.PERSONAL_OS_PATH;
const CLAUDE_PATH = process.env.CLAUDE_PATH || 'claude';

if (!BOT_TOKEN) {
  console.error('Error: TELEGRAM_BOT_TOKEN not set in .env');
  process.exit(1);
}

if (!ALLOWED_USER_ID) {
  console.error('Error: TELEGRAM_ALLOWED_USER_ID not set in .env');
  process.exit(1);
}

if (!PERSONAL_OS_PATH) {
  console.error('Error: PERSONAL_OS_PATH not set in .env');
  process.exit(1);
}

// Create bot instance
const bot = new Telegraf(BOT_TOKEN);

// Authorization middleware - only allow configured user
bot.use(async (ctx, next) => {
  const userId = ctx.from?.id;

  if (!userId || userId.toString() !== ALLOWED_USER_ID) {
    console.log(`Unauthorized access attempt from user: ${userId}`);
    await ctx.reply("Sorry, this bot is private.");
    return;
  }

  return next();
});

// Helper: Run Claude Code with a prompt
async function runClaude(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    console.log(`Running: ${CLAUDE_PATH} --continue --model opus -p "${prompt.substring(0, 50)}..."`);

    // Use --continue to maintain conversation history across messages
    // Use --model opus to use Claude Opus 4.5
    const child = spawn(CLAUDE_PATH, ['--continue', '--model', 'opus', '-p', prompt, '--output-format', 'text'], {
      cwd: PERSONAL_OS_PATH,
      stdio: ['ignore', 'pipe', 'pipe'], // Ignore stdin, pipe stdout/stderr
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    // Timeout after 2 minutes
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error('Claude timed out after 2 minutes'));
    }, 120000);

    child.on('close', (code) => {
      clearTimeout(timeout);

      if (stderr) {
        console.error('Claude stderr:', stderr);
      }

      if (code === 0) {
        // Clean up the output - remove any ANSI codes and extra whitespace
        const cleaned = stdout
          .replace(/\x1B\[[0-9;]*[mGKH]/g, '') // Remove ANSI codes
          .trim();
        resolve(cleaned || 'Done.');
      } else {
        reject(new Error(`Claude exited with code ${code}: ${stderr}`));
      }
    });

    child.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

// Handle /start command
bot.command('start', async (ctx) => {
  await ctx.reply(
    "Hey! I'm your Personal OS assistant.\n\n" +
    "Just send me messages about:\n" +
    "• Tasks you need to do\n" +
    "• Ask \"what should I focus on?\"\n" +
    "• Check your current load\n" +
    "• Complete or drop tasks\n\n" +
    "I'm here to help you stay on top of things without the overwhelm."
  );
});

// Handle /status command - quick stats
bot.command('status', async (ctx) => {
  await ctx.sendChatAction('typing');

  try {
    const response = await runClaude('Give me a quick status: how many active tasks do I have, any overdue, any due today?');
    await ctx.reply(response);
  } catch (error) {
    console.error('Error:', error);
    await ctx.reply('Sorry, something went wrong. Try again?');
  }
});

// Handle /now command - get priority task
bot.command('now', async (ctx) => {
  await ctx.sendChatAction('typing');

  try {
    const response = await runClaude('What should I focus on right now? Give me the ONE thing.');
    await ctx.reply(response);
  } catch (error) {
    console.error('Error:', error);
    await ctx.reply('Sorry, something went wrong. Try again?');
  }
});

// Handle text messages
bot.on(message('text'), async (ctx) => {
  const userMessage = ctx.message.text;

  // Show typing indicator
  await ctx.sendChatAction('typing');

  // Keep sending typing indicator for long operations
  const typingInterval = setInterval(() => {
    ctx.sendChatAction('typing').catch(() => {});
  }, 4000);

  try {
    const response = await runClaude(userMessage);

    // Split long messages (Telegram has 4096 char limit)
    if (response.length > 4000) {
      const chunks = response.match(/.{1,4000}/gs) || [response];
      for (const chunk of chunks) {
        await ctx.reply(chunk);
      }
    } else {
      await ctx.reply(response);
    }
  } catch (error) {
    console.error('Error processing message:', error);
    await ctx.reply('Sorry, something went wrong. Try again?');
  } finally {
    clearInterval(typingInterval);
  }
});

// Handle voice messages (placeholder for future)
bot.on(message('voice'), async (ctx) => {
  await ctx.reply(
    "Voice messages coming soon! For now, please type your message."
  );
});

// Error handling
bot.catch((err, ctx) => {
  console.error('Bot error:', err);
  ctx.reply('Something went wrong. Try again?').catch(() => {});
});

// Start bot
console.log('Starting Personal OS Telegram bot...');
console.log(`Authorized user: ${ALLOWED_USER_ID}`);
console.log(`Working directory: ${PERSONAL_OS_PATH}`);

bot.launch()
  .then(() => {
    console.log('Bot is running! Send a message to your bot on Telegram.');
  })
  .catch((err) => {
    console.error('Failed to start bot:', err);
    process.exit(1);
  });

// Graceful shutdown
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
