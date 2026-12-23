'use client'

import React, { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { TOTPInput } from '@/components/ui/totp-input';
import { safeCallbackPath } from '@/lib/auth-core';
import { AuthFallback, AuthShell } from '@/components/brand/auth-shell';

export default function MFAVerifyPage() {
  return <React.Suspense fallback={<AuthFallback />}><MFAVerifyForm /></React.Suspense>;
}

function MFAVerifyForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The server already knows which account is signing in (it issued a challenge after the
  // password was accepted). Nothing identifying travels through the URL: only the code is sent.
  const [totpCode, setTotpCode] = useState('');

  const onSubmit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (totpCode.length !== 6) return;

    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ path: 'verify', code: totpCode }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        const message = result.error || 'Invalid verification code';
        setError(message);
        // An expired or already-used challenge cannot be retried: start over from the password.
        if (/expired|start again/i.test(String(message))) {
          router.push(`/login?callbackUrl=${encodeURIComponent(searchParams.get('callbackUrl') || '/dashboard')}`);
          return;
        }
        setTotpCode('');
        return;
      }

      toast({
        title: 'Verification Successful',
        description: 'You have been successfully authenticated.',
      });

      // Only continue to a local path that is not the login page itself.
      const callbackUrl = safeCallbackPath(searchParams.get('callbackUrl'));
      router.push(callbackUrl);
      router.refresh();
    } catch {
      setError('An error occurred while verifying the code. Try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      title="Two-factor authentication"
      description="Enter the 6-digit code from your authenticator app to finish signing in."
    >
      <form onSubmit={onSubmit} className="space-y-6">
        {error && (
          <Alert variant="destructive" className="text-sm">
            <AlertTitle>Error</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="code">Enter verification code</Label>
          <TOTPInput
            onChange={(value) => setTotpCode(value)}
            value={totpCode}
          />
        </div>

        <Button type="submit" className="w-full" size="lg" disabled={isLoading}>
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              Verifying...
            </>
          ) : (
            "Verify and Continue"
          )}
        </Button>
      </form>

      <p className="mt-8 text-center text-sm text-muted-foreground">
        If you don&apos;t have access to your authenticator app, contact your administrator.
      </p>
    </AuthShell>
  );
}