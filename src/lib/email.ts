interface SendOptions {
  to: string;
  subject: string;
  html: string;
}

export async function sendEmail(
  apiKey: string,
  fromEmail: string,
  { to, subject, html }: SendOptions
): Promise<void> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: `Remote Designers <${fromEmail}>`, to, subject, html }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error('Resend error:', res.status, body);
  }
}

// ─── Templates ────────────────────────────────────────────────────────────────

export function applicationReceivedEmail(name: string): string {
  return `
<div style="font-family:sans-serif;max-width:520px;margin:0 auto;color:#242424">
  <h2 style="font-size:22px;font-weight:600;margin-bottom:8px">Application received ✓</h2>
  <p style="color:#898989;margin-bottom:16px">Hi ${name},</p>
  <p>We've received your portfolio application. A senior designer will review your submission and you'll hear back within <strong>5 business days</strong> with the outcome and written feedback.</p>
  <p style="margin-top:16px;color:#898989;font-size:13px">— The Remote Designers team</p>
</div>`;
}

export function reviewApprovedEmail(name: string, feedback: string, frontendUrl: string): string {
  return `
<div style="font-family:sans-serif;max-width:520px;margin:0 auto;color:#242424">
  <h2 style="font-size:22px;font-weight:600;margin-bottom:8px;color:#16a34a">You've been approved 🎉</h2>
  <p style="color:#898989;margin-bottom:16px">Hi ${name},</p>
  <p>Congratulations — your portfolio has been reviewed and approved. Your profile is now <strong>live</strong> and discoverable by employers on Remote Designers.</p>
  ${feedback ? `<blockquote style="border-left:3px solid #16a34a;padding-left:12px;color:#615d59;margin:16px 0">${feedback}</blockquote>` : ''}
  <a href="${frontendUrl}/designer/dashboard" style="display:inline-block;margin-top:16px;padding:10px 20px;background:#242424;color:#fff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:500">Go to dashboard →</a>
  <p style="margin-top:24px;color:#898989;font-size:13px">— The Remote Designers team</p>
</div>`;
}

export function reviewRejectedEmail(name: string, feedback: string): string {
  return `
<div style="font-family:sans-serif;max-width:520px;margin:0 auto;color:#242424">
  <h2 style="font-size:22px;font-weight:600;margin-bottom:8px">Application update</h2>
  <p style="color:#898989;margin-bottom:16px">Hi ${name},</p>
  <p>After reviewing your portfolio, we're unable to approve your application at this time.</p>
  ${feedback ? `<blockquote style="border-left:3px solid #dc2626;padding-left:12px;color:#615d59;margin:16px 0"><strong>Reviewer feedback:</strong><br>${feedback}</blockquote>` : ''}
  <p>You're welcome to re-apply after addressing the feedback above.</p>
  <p style="margin-top:24px;color:#898989;font-size:13px">— The Remote Designers team</p>
</div>`;
}

export function reviewRevisionEmail(name: string, feedback: string, frontendUrl: string): string {
  return `
<div style="font-family:sans-serif;max-width:520px;margin:0 auto;color:#242424">
  <h2 style="font-size:22px;font-weight:600;margin-bottom:8px">Revision requested</h2>
  <p style="color:#898989;margin-bottom:16px">Hi ${name},</p>
  <p>Your application needs a few improvements before we can approve it.</p>
  ${feedback ? `<blockquote style="border-left:3px solid #d97706;padding-left:12px;color:#615d59;margin:16px 0"><strong>Reviewer feedback:</strong><br>${feedback}</blockquote>` : ''}
  <a href="${frontendUrl}/designer/profile/edit" style="display:inline-block;margin-top:16px;padding:10px 20px;background:#242424;color:#fff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:500">Update profile →</a>
  <p style="margin-top:24px;color:#898989;font-size:13px">— The Remote Designers team</p>
</div>`;
}

export function hirerInviteEmail(
  contactName: string,
  inviteLink: string
): string {
  return `
<div style="font-family:sans-serif;max-width:520px;margin:0 auto;color:#242424">
  <h2 style="font-size:22px;font-weight:600;margin-bottom:8px">You've been invited to Remote Designers</h2>
  <p style="color:#898989;margin-bottom:16px">Hi ${contactName},</p>
  <p>You've been granted access to our curated pool of expert-reviewed remote designers. Use the link below to activate your employer account.</p>
  <a href="${inviteLink}" style="display:inline-block;margin-top:16px;padding:10px 20px;background:#242424;color:#fff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:500">Activate account →</a>
  <p style="margin-top:12px;color:#898989;font-size:12px">This link expires in 7 days.</p>
  <p style="margin-top:24px;color:#898989;font-size:13px">— The Remote Designers team</p>
</div>`;
}

export function interviewInviteEmail(
  designerName: string,
  companyName: string,
  message: string,
  frontendUrl: string
): string {
  return `
<div style="font-family:sans-serif;max-width:520px;margin:0 auto;color:#242424">
  <h2 style="font-size:22px;font-weight:600;margin-bottom:8px">Interview invite from ${companyName}</h2>
  <p style="color:#898989;margin-bottom:16px">Hi ${designerName},</p>
  <p><strong>${companyName}</strong> has sent you an interview invite${message ? ':' : '.'}</p>
  ${message ? `<blockquote style="border-left:3px solid #242424;padding-left:12px;color:#615d59;margin:16px 0">${message}</blockquote>` : ''}
  <a href="${frontendUrl}/designer/invites" style="display:inline-block;margin-top:16px;padding:10px 20px;background:#242424;color:#fff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:500">View invite →</a>
  <p style="margin-top:24px;color:#898989;font-size:13px">— The Remote Designers team</p>
</div>`;
}
