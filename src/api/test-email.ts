import { sendEmail } from '../lib/smtp';
import { ADMIN_EMAIL } from '../config';
import type { NextApiRequest, NextApiResponse } from 'next';

export const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  try {
    const info = await sendEmail(
      ADMIN_EMAIL,
      'Test Email',
      '<h1>This is a test email</h1>',
      'This is a test email'
    );
    res.status(200).json({ message: 'Test email sent successfully', info });
  } catch {
    res.status(500).json({ error: 'Failed to send test email' });
  }
};
