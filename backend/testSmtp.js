// Check the SMTP settings in .env and send one test email.
// Usage: node testSmtp.js you@example.com
import { verifyEmailConnection, sendEmail } from './src/services/emailService.js';

const to = process.argv[2];

if (!to) {
  console.error('Usage: node testSmtp.js <recipient-email>');
  process.exit(1);
}

try {
  await verifyEmailConnection();
  console.log('✅ SMTP login OK');

  await sendEmail(
    to,
    'Lineup test email',
    'If you can read this, Lineup email notifications are working.',
    '<p>If you can read this, <strong>Lineup email notifications are working.</strong></p>'
  );
  console.log(`Check the inbox (and spam folder) of ${to}`);
  process.exit(0);
} catch (err) {
  console.error('❌ SMTP check failed:', err.message);
  process.exit(1);
}
